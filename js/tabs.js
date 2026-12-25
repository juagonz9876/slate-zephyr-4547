// The rules for tabs: who owes money, lending, payments, write-offs and gifts. No screen or storage code.
//
// state.people      [{ id, name, terms? }]
//   terms           { text, date, dueDate }, what was agreed. A note for statements only: no amount depends on it. dueDate can be null.
// state.tabEntries  one record per charge, payment, writeoff or gift. Amounts are always above zero.
//   charge, gift    envelopeId is where the money came from. A charge can have null: "just record it".
//   payment         parts: [{ chargeId, cents, envelopeId }], which charge it covers and where the money went
//   writeoff        parts: [{ chargeId, cents }], and reason: 'forgiven' or 'gift'
//
// The tab entry is the original. Its envelope side is in state.history with groupId = the tab entry's id, and only
// syncHistory() writes it, so both sides always change together. Nothing about what is owed is stored: it is added up here.
//
// engine.js and this file use each other's functions. That is safe because neither calls the other while loading.

import { BudgetError, addEntry, change, deposit, getEnvelope, newId } from './engine.js';
import { isDate, showDate } from './dates.js';
import { MAX_CENTS, formatMoney } from './money.js';
import { t } from './text.js';

const fail = (message, links) => { throw Object.assign(new BudgetError(message), links ? { links } : {}); };
const say = t.errors;

export const NEAR_LIMIT = 8_000_00;
export const LIMIT = 10_000_00;
export const REASONS = ['forgiven', 'gift'];
/** The kind of history entry each kind of tab entry makes. Write-offs never touch an envelope. */
const HISTORY_TYPE = { charge: 'lend', payment: 'repaid', gift: 'gift' };

// ---------- Looking things up ----------

export const getPerson = (state, id) => state.people.find((p) => p.id === id) ?? fail(say.noPerson);
export const getTabEntry = (state, id) => state.tabEntries.find((x) => x.id === id) ?? fail(say.noEntry);
/** The tab entry behind a history entry, or undefined for ordinary ones. */
export const tabEntryOf = (state, entry) => (Object.values(HISTORY_TYPE).includes(entry.type)
  ? state.tabEntries.find((x) => x.id === entry.groupId) : undefined);

/** Every charge that isn't deleted, oldest first, with what was paid, written off and is still open. */
export function openCharges(state, { personId = null, ignoreId = null } = {}) {
  const sums = new Map();
  for (const x of state.tabEntries) {
    if (x.voided || x.id === ignoreId || !x.parts) continue;
    for (const { chargeId, cents } of x.parts) {
      const sum = sums.get(chargeId) ?? { payment: 0, writeoff: 0 };
      sum[x.kind] += cents;
      sums.set(chargeId, sum);
    }
  }
  return state.tabEntries
    .filter((x) => x.kind === 'charge' && !x.voided && (!personId || x.personId === personId))
    .map((charge) => {
      const { payment: paid, writeoff: written } = sums.get(charge.id) ?? { payment: 0, writeoff: 0 };
      return { charge, paid, written, open: charge.amountCents - paid - written };
    })
    .sort((a, b) => (a.charge.date < b.charge.date ? -1 : a.charge.date > b.charge.date ? 1 : 0)); // same day: in the order added
}

const add = (list, key) => list.reduce((sum, x) => sum + x[key], 0);

export const owedBy = (state, personId) => add(openCharges(state, { personId }), 'open');
export const totalOwed = (state) => add(openCharges(state), 'open');
export const lentOut = (state, envelopeId) => add(openCharges(state).filter((c) => c.charge.envelopeId === envelopeId), 'open');

export const statusOf = ({ paid, written, open }) => (open === 0 ? (written ? 'written' : 'paid') : paid ? 'partly' : 'open');

/** Everyone who owes something, with how much. Can look at one envelope's loans only. */
export function whoOwes(state, envelopeId = null) {
  const sums = new Map();
  for (const { charge, open } of openCharges(state)) {
    if (open && (!envelopeId || charge.envelopeId === envelopeId)) sums.set(charge.personId, (sums.get(charge.personId) ?? 0) + open);
  }
  return [...sums].map(([id, cents]) => ({ person: getPerson(state, id), cents })).sort((a, b) => b.cents - a.cents);
}

/** What the person owed right after each entry, by entry id. On one day, charges count before payments. */
export function runningBalances(state, personId) {
  const list = state.tabEntries.map((x, i) => ({ x, i })).filter(({ x }) => x.personId === personId && !x.voided && x.kind !== 'gift')
    .sort((a, b) => (a.x.date !== b.x.date ? (a.x.date < b.x.date ? -1 : 1) : (b.x.kind === 'charge') - (a.x.kind === 'charge') || a.i - b.i));
  let sum = 0;
  return new Map(list.map(({ x }) => [x.id, sum += x.kind === 'charge' ? x.amountCents : -x.amountCents]));
}

/** 0 for fine, 1 for close to $10,000, 2 for more than $10,000. */
export const limitLevel = (cents) => (cents > LIMIT ? 2 : cents >= NEAR_LIMIT ? 1 : 0);

const sentence = (list) => list.map(({ person, cents }) => t.stillOwes(person.name, formatMoney(cents))).join(t.and);
const linksTo = (list) => list.map(({ person }) => ({ to: `person/${person.id}`, label: t.openTab(person.name) }));

/** An envelope with open loans can't be archived. The message says who owes what, with a link to each tab. */
export function refuseIfLent(state, envelope) {
  const list = whoOwes(state, envelope.id);
  if (list.length) fail(t.fromEnvelope(sentence(list), envelope.name), linksTo(list));
}

/** Tabs can't be switched off while they hold open loans, so no money disappears from view. */
export function refuseIfOwed(state) {
  const list = whoOwes(state);
  if (list.length) fail(t.cantTurnOff(sentence(list)), linksTo(list));
}

// ---------- Changing tabs ----------

/** What each envelope should have received (or given, below zero) because of this entry. */
function envelopeSide(x) {
  const sides = new Map();
  if (x.voided) return sides;
  if (x.kind === 'payment') for (const p of x.parts) sides.set(p.envelopeId, (sides.get(p.envelopeId) ?? 0) + p.cents);
  else if (x.kind !== 'writeoff' && x.envelopeId) sides.set(x.envelopeId, -x.amountCents);
  return sides;
}

const isActive = (state, id) => state.envelopes.some((e) => e.id === id && !e.archived);
const linkedTo = (state, x) => state.history.filter((h) => h.groupId === x.id);

/** Makes the envelope side match the tab entry: changes the linked history entries, and adds or deletes some if needed. */
function syncHistory(state, x, at) {
  const wanted = envelopeSide(x);
  const spare = [];
  const set = (h, envelopeId) => {
    change(state, h, { amountCents: wanted.get(envelopeId), date: x.date, note: x.note, envelopeId, voided: undefined }, at);
    delete h.voided;
    wanted.delete(envelopeId);
  };
  for (const h of linkedTo(state, x)) {
    if (wanted.has(h.envelopeId)) set(h, h.envelopeId); else spare.push(h);
  }
  spare.sort((a, b) => !!a.voided - !!b.voided); // a live entry moves to its new envelope before a deleted one is reused
  for (const h of spare) {
    const [next] = wanted.keys();
    if (next) set(h, next);
    else if (!h.voided) change(state, h, { amountCents: 0, voided: true }, at);
  }
  for (const [envelopeId, amountCents] of wanted) {
    addEntry(state, { envelopeId, amountCents, date: x.date, type: HISTORY_TYPE[x.kind], note: x.note, source: 'tab', groupId: x.id });
  }
}

/** Refuses anything that would leave a tab wrong or a loan out of sight, and says what to do about it. `x` is what just changed. */
function checkTabs(state, x) {
  for (const { charge, open } of openCharges(state)) {
    if (open < 0) {
      if (x.id === charge.id) refuseCovered(state, charge);
      fail(say.tooMuchOnCharge(charge.note, formatMoney(open + (x.parts?.find((p) => p.chargeId === charge.id)?.cents ?? 0))));
    }
    if (open > 0 && charge.envelopeId && !isActive(state, charge.envelopeId)) {
      fail(say.archived(getEnvelope(state, charge.envelopeId).name, getPerson(state, charge.personId).name));
    }
    if (open > 0 && !state.settings.features.lending) fail(say.off);
  }
  for (const cover of state.tabEntries.filter((c) => c.parts && !c.voided)) {
    for (const { chargeId } of cover.parts) {
      const charge = getTabEntry(state, chargeId);
      if (charge.voided) {
        if (x.id === charge.id) refuseCovered(state, charge);
        fail(say.chargeDeleted(charge.note));
      }
      if (cover.date < charge.date) fail(x.id === charge.id ? say.beforeCharge(charge.note) : say.later);
    }
  }
}

function refuseCovered(state, charge) {
  const cover = state.tabEntries.findLast((c) => !c.voided && c.parts?.some((p) => p.chargeId === charge.id));
  fail(say.covered(charge.note, formatMoney(cover.amountCents), showDate(cover.date)));
}

function checkBasics({ amountCents, date, today }) {
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0 || amountCents > MAX_CENTS) fail(say.positive);
  if (!isDate(date)) fail(say.date);
  if (date > today) fail(say.future);
}

function addTabEntry(state, fields) {
  if (!state.settings.features.lending) fail(say.off);
  const x = { id: newId('tab'), ...fields, note: fields.note.trim(), edited: false, createdAt: new Date().toISOString() };
  state.tabEntries.push(x);
  syncHistory(state, x, x.createdAt);
  checkTabs(state, x);
  return x;
}

const CHANGEABLE = ['amountCents', 'date', 'note', 'envelopeId', 'parts', 'reason', 'voided'];
const snapshot = (x) => structuredClone(Object.fromEntries(CHANGEABLE.filter((k) => x[k] !== undefined).map((k) => [k, x[k]])));

/** Changes one tab entry and its envelope side, and keeps what it said before in `edits`. */
function changeTabEntry(state, x, next) {
  const before = snapshot(x);
  const after = { ...before, ...next };
  if (CHANGEABLE.every((k) => JSON.stringify(before[k]) === JSON.stringify(after[k]))) return x;
  const at = new Date().toISOString();
  x.edits = [...(x.edits ?? []), { at, ...before }];
  Object.assign(x, structuredClone(after), { edited: true });
  if (!x.voided) delete x.voided;
  syncHistory(state, x, at);
  checkTabs(state, x);
  return x;
}

/** Deletes an entry. It stays on the tab, and its envelope side stays in history at $0.00. */
export const voidTabEntry = (state, id) => changeTabEntry(state, getTabEntry(state, id), { voided: true });

/** Takes back the last change: a deleted entry comes back, an edited one returns to what it said before. */
export function undoTabEntry(state, id) {
  const x = getTabEntry(state, id);
  const { at, ...was } = x.edits?.at(-1) ?? fail(say.noEarlier);
  return changeTabEntry(state, x, { voided: undefined, ...was });
}

// ---------- People ----------

const sameName = (a, b) => a.trim().toLowerCase().normalize('NFC') === b.trim().toLowerCase().normalize('NFC');

function checkName(state, name, id = null) {
  if (!name?.trim()) fail(say.name);
  const taken = state.people.find((p) => p.id !== id && sameName(p.name, name));
  if (taken) fail(say.sameName(taken.name));
}

export function renamePerson(state, id, name) {
  const person = getPerson(state, id);
  checkName(state, name, id);
  person.name = name.trim();
  return person;
}

// ---------- Agreed terms, for statements ----------
// One note per person. Like entries, it keeps its earlier versions in `edits`, and a deleted one can be brought back.

const TERMS = ['text', 'date', 'dueDate', 'voided'];

export function getTerms(state, personId) {
  return getPerson(state, personId).terms ?? fail(say.noEntry);
}

function changeTerms(state, terms, next) {
  if (!state.settings.features.statements) fail(t.statement.errors.off);
  const before = Object.fromEntries(TERMS.filter((k) => terms[k] !== undefined).map((k) => [k, terms[k]]));
  const after = { ...before, ...next };
  if (TERMS.every((k) => before[k] === after[k])) return terms;
  terms.edits = [...(terms.edits ?? []), { at: new Date().toISOString(), ...before }];
  Object.assign(terms, after, { edited: true });
  if (!terms.voided) delete terms.voided;
  return terms;
}

function readTerms({ text, date, dueDate = null, today }) {
  const errors = t.statement.errors;
  if (!text?.trim()) fail(errors.text);
  if (!isDate(date)) fail(errors.date);
  if (date > today) fail(say.future);
  if (dueDate !== null && !isDate(dueDate)) fail(errors.due);
  if (dueDate !== null && dueDate < date) fail(errors.dueEarly);
  return { text: text.trim().replace(/\r\n?/g, '\n'), date, dueDate, voided: undefined };
}

export function addTerms(state, personId, input) {
  if (!state.settings.features.statements) fail(t.statement.errors.off);
  const person = getPerson(state, personId);
  if (person.terms) fail(t.statement.errors.exists);
  const { voided, ...fields } = readTerms(input);
  person.terms = { ...fields, edited: false, createdAt: new Date().toISOString() };
  return person.terms;
}

export function editTerms(state, personId, input) {
  const terms = getTerms(state, personId);
  if (terms.voided) fail(say.editDeleted);
  return changeTerms(state, terms, readTerms(input));
}

export function voidTerms(state, personId) {
  return changeTerms(state, getTerms(state, personId), { voided: true });
}

/** Takes back the last change: deleted terms come back, edited ones return to what they said before. */
export function undoTerms(state, personId) {
  const terms = getTerms(state, personId);
  const { at, ...was } = terms.edits?.at(-1) ?? fail(say.noEarlier);
  return changeTerms(state, terms, { voided: undefined, ...was });
}

// ---------- Loans and gifts ----------

function checkSource(state, { kind, envelopeId, note }) {
  if (!note.trim()) fail(say.describe);
  if (kind === 'gift' && !envelopeId) fail(say.source);
  if (envelopeId && !isActive(state, envelopeId)) fail(say.source);
}

/**
 * Lends or gives money. With envelopeId null, a charge is only recorded and no envelope changes.
 * Give personId, or newName for someone without a tab.
 */
export function lend(state, { kind = 'charge', personId = null, newName = '', envelopeId = null, amountCents, date, note, today }) {
  checkBasics({ amountCents, date, today });
  checkSource(state, { kind, envelopeId, note });
  let person;
  if (personId) person = getPerson(state, personId);
  else {
    checkName(state, newName);
    person = { id: newId('person'), name: newName.trim() };
    state.people.push(person);
  }
  return addTabEntry(state, { kind, personId: person.id, envelopeId, amountCents, date, note });
}

export function editLend(state, id, { envelopeId = null, amountCents, date, note, today }) {
  const x = editable(state, id);
  checkBasics({ amountCents, date, today });
  if (envelopeId !== x.envelopeId) checkSource(state, { kind: x.kind, envelopeId, note });
  else if (!note.trim()) fail(say.describe);
  return changeTabEntry(state, x, { envelopeId, amountCents, date, note: note.trim() });
}

function editable(state, id) {
  const x = getTabEntry(state, id);
  if (x.voided) fail(say.editDeleted);
  return x;
}

// ---------- Payments and write-offs ----------

/**
 * Works out which charges an amount covers, without saving anything.
 * which: 'oldest', 'split' (with split: { chargeId: cents }) or one charge's id
 * amountCents null means everything left. extraCents is what goes past everything owed.
 */
export function planCover(state, personId, { which = 'oldest', split = {}, amountCents = null, date }, ignoreId = null) {
  const person = getPerson(state, personId);
  const all = openCharges(state, { personId, ignoreId }).filter((c) => c.open > 0);
  if (!all.length) fail(say.nothingOwed(person.name));
  const onTime = all.filter((c) => c.charge.date <= date);
  if (which === 'split') {
    const parts = Object.entries(split).filter(([, cents]) => cents).map(([chargeId, cents]) => ({ chargeId, cents }));
    if (!parts.length) fail(say.positive);
    for (const { chargeId, cents } of parts) checkRoom(all.find((c) => c.charge.id === chargeId), cents, date);
    return { parts, extraCents: 0 };
  }
  if (which !== 'oldest') {
    const one = all.find((c) => c.charge.id === which);
    const cents = amountCents ?? one?.open ?? 0;
    checkRoom(one, cents, date);
    return { parts: [{ chargeId: which, cents }], extraCents: 0 };
  }
  let rest = amountCents ?? add(all, 'open');
  const parts = [];
  for (const { charge, open } of onTime) {
    const cents = Math.min(rest, open);
    if (cents > 0) parts.push({ chargeId: charge.id, cents });
    rest -= cents;
  }
  if (rest > 0 && onTime.length < all.length) fail(say.later);
  return { parts, extraCents: rest };
}

function checkRoom(found, cents, date) {
  if (!found) fail(say.noEntry);
  if (!Number.isSafeInteger(cents) || cents <= 0) fail(say.positive);
  if (cents > found.open) fail(say.tooMuchOnCharge(found.charge.note, formatMoney(found.open)));
  if (found.charge.date > date) fail(say.later);
}

/**
 * Adds where the money goes to each part.
 * toId: 'source' (back to each charge's envelope), 'keep' (as the payment has it now) or an envelope's id.
 * fallbackId is for charges that never came from an envelope.
 */
export function planPayment(state, personId, { toId = 'source', fallbackId = null, ...input }, before = null) {
  const { parts, extraCents } = planCover(state, personId, input, before?.id);
  const place = (chargeId) => {
    const kept = toId === 'keep' && before?.parts.find((p) => p.chargeId === chargeId)?.envelopeId;
    if (kept) return kept;
    return ['source', 'keep'].includes(toId) ? getTabEntry(state, chargeId).envelopeId ?? fallbackId : toId;
  };
  return { parts: parts.map((p) => ({ ...p, envelopeId: place(p.chargeId) })), extraCents };
}

function checkPlaces(state, parts, before = null) {
  const had = new Set(before?.parts.map((p) => p.envelopeId));
  if (parts.some((p) => !isActive(state, p.envelopeId) && !had.has(p.envelopeId))) fail(say.destination);
}

const refuseExtra = (state, personId, { extraCents }, ignoreId = null) => extraCents
  && fail(say.tooMuch(getPerson(state, personId).name, formatMoney(add(openCharges(state, { personId, ignoreId }), 'open'))));

export function addPayment(state, { personId, date, note = '', today, ...input }) {
  if (input.which !== 'split') checkBasics({ amountCents: input.amountCents, date, today });
  const plan = planPayment(state, personId, { ...input, date });
  refuseExtra(state, personId, plan);
  checkPlaces(state, plan.parts);
  const amountCents = add(plan.parts, 'cents');
  checkBasics({ amountCents, date, today });
  return addTabEntry(state, { kind: 'payment', personId, amountCents, date, note, parts: plan.parts });
}

/** Saves a payment that covers everything owed, and the rest as ordinary money in. Both are undone together. */
export function addPaymentWithExtra(state, { extraToId, ...input }) {
  const { extraCents } = planPayment(state, input.personId, input);
  const payment = addPayment(state, { ...input, amountCents: input.amountCents - extraCents });
  const extra = deposit(state, { envelopeId: extraToId, amountCents: extraCents, date: input.date, note: t.extraNote(getPerson(state, input.personId).name), today: input.today });
  return { payment, extra };
}

export function editPayment(state, id, { date, note = '', today, ...input }) {
  const x = editable(state, id);
  if (input.which !== 'split') checkBasics({ amountCents: input.amountCents, date, today });
  const plan = planPayment(state, x.personId, { ...input, date }, x);
  refuseExtra(state, x.personId, plan, id);
  checkPlaces(state, plan.parts, x);
  const amountCents = add(plan.parts, 'cents');
  checkBasics({ amountCents, date, today });
  return changeTabEntry(state, x, { amountCents, date, note: note.trim(), parts: plan.parts });
}

function planWriteOff(state, personId, { date, today, ...input }, ignoreId = null) {
  if (input.amountCents !== null) checkBasics({ amountCents: input.amountCents, date, today });
  const plan = planCover(state, personId, { ...input, date }, ignoreId);
  refuseExtra(state, personId, plan, ignoreId);
  const amountCents = add(plan.parts, 'cents');
  checkBasics({ amountCents, date, today });
  return { parts: plan.parts, amountCents };
}

/** Stops counting an amount as owed. No envelope changes. amountCents null means everything left. */
export function writeOff(state, { personId, reason = 'forgiven', note = '', date, ...input }) {
  if (!REASONS.includes(reason)) fail(say.noEntry);
  return addTabEntry(state, { kind: 'writeoff', personId, reason, date, note, ...planWriteOff(state, personId, { date, ...input }) });
}

export function editWriteOff(state, id, { reason = 'forgiven', note = '', date, ...input }) {
  const x = editable(state, id);
  if (!REASONS.includes(reason)) fail(say.noEntry);
  return changeTabEntry(state, x, { reason, date, note: note.trim(), ...planWriteOff(state, x.personId, { date, ...input }, id) });
}

/** How a payment or write-off is split now, for filling in its form. */
export function describeCover(state, x) {
  const same = (a, b) => JSON.stringify(a.map(({ chargeId, cents }) => [chargeId, cents]).sort()) === JSON.stringify(b.map(({ chargeId, cents }) => [chargeId, cents]).sort());
  const oldest = planCover(state, x.personId, { amountCents: x.amountCents, date: x.date }, x.id).parts;
  const which = same(oldest, x.parts) ? 'oldest' : x.parts.length === 1 ? x.parts[0].chargeId : 'split';
  const places = [...new Set(x.parts.map((p) => p.envelopeId))];
  const home = x.parts.every((p) => p.envelopeId === getTabEntry(state, p.chargeId).envelopeId);
  return { which, toId: home ? 'source' : places.length === 1 ? places[0] : 'keep' };
}

// ---------- The check before every save ----------

/**
 * Throws unless every tab adds up. It works from the raw records and not from the functions above, so a mistake there shows here.
 * The rules: both sides of every entry exist and match, every charge = paid back + written off + still open, nothing is paid
 * past what is owed, and each envelope's lent-out money = what left it as loans - what was paid back - what was written off.
 */
export function verifyTabs(state) {
  const ok = (test, what) => { if (!test) throw new Error(`tabs: ${what}`); };
  const cents = (n) => Number.isSafeInteger(n) && n > 0 && n <= MAX_CENTS;
  const isId = (v) => typeof v === 'string' && /^[\w-]{1,80}$/.test(v);
  const goodTerms = (v) => typeof v?.text === 'string' && v.text.trim() && isDate(v.date) && [undefined, true].includes(v.voided)
    && (v.dueDate === null || (isDate(v.dueDate) && v.dueDate >= v.date));
  ok(Array.isArray(state.people) && Array.isArray(state.tabEntries), 'lists');
  ok(['lending', 'statements'].every((f) => typeof state.settings.features[f] === 'boolean'), 'switch');
  const envelopes = new Map(state.envelopes.map((e) => [e.id, e]));
  const people = new Set();
  for (const p of state.people) {
    ok(isId(p.id) && !people.has(p.id) && typeof p.name === 'string' && p.name.trim(), 'person');
    people.add(p.id);
    if (p.terms !== undefined) for (const v of [p.terms, ...(p.terms?.edits ?? [])]) ok(goodTerms(v), 'agreed terms');
  }

  const entries = new Map();
  for (const x of state.tabEntries) {
    ok(isId(x.id) && !entries.has(x.id) && people.has(x.personId), 'entry');
    ok(['charge', 'payment', 'writeoff', 'gift'].includes(x.kind) && cents(x.amountCents) && isDate(x.date) && typeof x.note === 'string', 'entry');
    ok(x.voided === undefined || x.voided === true, 'entry');
    entries.set(x.id, x);
  }
  const linked = new Map();
  for (const h of state.history) {
    const kind = { lend: 'charge', repaid: 'payment', gift: 'gift' }[h.type];
    if (!kind) { ok(!entries.has(h.groupId), 'a link to the wrong kind of entry'); continue; }
    ok(entries.get(h.groupId)?.kind === kind, 'history without its tab entry');
    linked.set(h.groupId, [...(linked.get(h.groupId) ?? []), h]);
  }

  const covered = new Map();  // charge id -> cents paid or written off
  const lent = new Map();     // envelope id -> cents, from the raw history and the parts
  const bump = (map, key, n) => map.set(key, (map.get(key) ?? 0) + n);
  for (const x of state.tabEntries) {
    const found = linked.get(x.id) ?? [];
    ok(found.every((h) => (h.voided ? h.amountCents === 0 : !x.voided && h.date === x.date && h.note === x.note)), 'the two sides differ');
    const live = found.filter((h) => !h.voided);
    const byEnvelope = new Map();
    live.forEach((h) => { ok(!byEnvelope.has(h.envelopeId), 'an envelope counted twice'); byEnvelope.set(h.envelopeId, h.amountCents); });
    if (x.kind === 'charge' || x.kind === 'gift') {
      ok(x.parts === undefined && (x.envelopeId === null ? x.kind === 'charge' : envelopes.has(x.envelopeId)), 'where a loan came from');
      const should = x.voided || x.envelopeId === null ? 0 : 1;
      ok(live.length === should && (!should || byEnvelope.get(x.envelopeId) === -x.amountCents), 'a loan doesn’t match its envelope');
      if (x.kind === 'charge') live.forEach((h) => bump(lent, h.envelopeId, -h.amountCents));
      continue;
    }
    ok(Array.isArray(x.parts) && x.parts.length > 0 && new Set(x.parts.map((p) => p.chargeId)).size === x.parts.length, 'parts');
    ok(x.kind === 'payment' || REASONS.includes(x.reason), 'reason');
    let sum = 0;
    const into = new Map();
    for (const p of x.parts) {
      const charge = entries.get(p.chargeId);
      ok(cents(p.cents) && charge?.kind === 'charge' && charge.personId === x.personId, 'a part without its charge');
      ok(x.kind === 'payment' ? envelopes.has(p.envelopeId) : p.envelopeId === undefined, 'where a payment went');
      sum += p.cents;
      if (x.voided) continue;
      ok(!charge.voided && charge.date <= x.date, 'a payment for a deleted or later charge');
      bump(covered, charge.id, p.cents);
      if (charge.envelopeId !== null) bump(lent, charge.envelopeId, -p.cents);
      if (x.kind === 'payment') bump(into, p.envelopeId, p.cents);
    }
    ok(sum === x.amountCents, 'the parts don’t add up');
    ok(into.size === live.length && [...into].every(([id, n]) => byEnvelope.get(id) === n), 'a payment doesn’t match its envelopes');
  }

  const open = new Map();
  for (const x of state.tabEntries.filter((c) => c.kind === 'charge' && !c.voided)) {
    const left = x.amountCents - (covered.get(x.id) ?? 0);
    ok(left >= 0, 'more paid than owed');
    if (left) ok(state.settings.features.lending, 'an open loan while tabs are off');
    if (x.envelopeId === null) continue;
    if (left) ok(!envelopes.get(x.envelopeId).archived, 'an open loan in an archived envelope');
    bump(open, x.envelopeId, left);
  }
  for (const id of envelopes.keys()) {
    ok((lent.get(id) ?? 0) === (open.get(id) ?? 0), 'lent-out money doesn’t match the open loans');
    ok(lentOut(state, id) === (open.get(id) ?? 0), 'the lent-out number on screen is wrong');
  }
}
