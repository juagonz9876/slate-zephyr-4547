// The rules for tabs: who owes money, lending, payments, write-offs and gifts. No screen or storage code.
//
// state.people      [{ id, name, terms?, interest? }]
//   terms           { text, date, dueDate }, what was agreed. A note for statements only: no amount depends on it. dueDate can be null.
//   interest        [{ id, from, kind, milli, per }], the rates for this tab. js/interest.js explains them. No list means no interest.
// state.tabEntries  one record per charge, payment, writeoff or gift. Amounts are always above zero.
//   charge, gift    envelopeId is where the money came from. A charge can have null: "just record it".
//   payment         parts: [{ chargeId, cents, envelopeId }], which charge it covers and where the money went
//   writeoff        parts: [{ chargeId, cents }], and reason: 'forgiven' or 'gift'
//   place           'hand' or 'bank', only on entries made while Cash and bank is on. cash.js explains it.
//   interest        on payments and write-offs that cover interest: a list like parts, for each charge's interest.
//                   amountCents is parts and interest together. Interest nobody has paid is never saved: it is worked out from the dates.
//
// The tab entry is the original. Its envelope side is in state.history with groupId = the tab entry's id, and only
// syncHistory() writes it, so both sides always change together. Nothing about what is owed is stored: it is added up here.
//
// engine.js and this file use each other's functions. That is safe because neither calls the other while loading.

import { BudgetError, addEntry, change, deposit, getEnvelope, newId } from './engine.js';
import { editPlace, placeFor, recordPlace } from './cash.js';
import { isDate, showDate } from './dates.js';
import {
  KINDS, PERIODS, RATE_CAP, earn, inOrder, interestDue, monthByMonth, overpaid, parseRate, withinCap, yearlyPercent,
} from './interest.js';
import { MAX_CENTS, formatMoney } from './money.js';
import { t } from './text.js';

const fail = (message, links) => { throw Object.assign(new BudgetError(message), links ? { links } : {}); };
const say = t.errors;

export const NEAR_LIMIT = 8_000_00;
export const LIMIT = 10_000_00;
export const REASONS = ['forgiven', 'gift'];
/** The kinds of history entries that belong to tabs, with the kind of tab entry behind each. Write-offs never touch an envelope. */
const LINKED = { lend: 'charge', repaid: 'payment', interest: 'payment', gift: 'gift' };

// ---------- Looking things up ----------

export const getPerson = (state, id) => state.people.find((p) => p.id === id) ?? fail(say.noPerson);
export const getTabEntry = (state, id) => state.tabEntries.find((x) => x.id === id) ?? fail(say.noEntry);
/** The tab entry behind a history entry, or undefined for ordinary ones. */
export const tabEntryOf = (state, entry) => (Object.hasOwn(LINKED, entry.type)
  ? state.tabEntries.find((x) => x.id === entry.groupId) : undefined);

/** What a payment or write-off covers: charges, and the interest on them. */
const allParts = (x) => [...(x.parts ?? []), ...(x.interest ?? [])];

/** The rates that count on someone's tab, in the order they start. */
export const ratesOf = (person) => inOrder((person.interest ?? []).filter((r) => !r.voided));
/** The rate that counts on a date, or null. */
export const rateOn = (person, date) => ratesOf(person).findLast((r) => r.from <= date) ?? null;

/** Each charge with what was paid or written off for it, as js/interest.js wants it, by charge id. */
function loansOf(entries, ignoreId = null) {
  const loans = new Map(entries.filter((x) => x.kind === 'charge' && !x.voided).map((x) => [x.id, { cents: x.amountCents, date: x.date, covers: [] }]));
  for (const x of entries) {
    if (x.voided || x.id === ignoreId || !x.parts) continue;
    for (const p of x.parts) loans.get(p.chargeId)?.covers.push({ date: x.date, cents: p.cents, interest: 0 });
    for (const p of x.interest ?? []) loans.get(p.chargeId)?.covers.push({ date: x.date, cents: 0, interest: p.cents });
  }
  return loans;
}

/**
 * Every charge that isn't deleted, oldest first, with what was paid, written off and is still open.
 * `open` is only what was lent. With `asOf`, a date, `interest` is what is owed on top of it that day. Without it, interest is left out.
 */
export function openCharges(state, { personId = null, ignoreId = null, asOf = null } = {}) {
  const sums = new Map();
  for (const x of state.tabEntries) {
    if (x.voided || x.id === ignoreId || !x.parts) continue;
    const sumOf = (id) => sums.get(id) ?? sums.set(id, { payment: 0, writeoff: 0, interestpayment: 0, interestwriteoff: 0 }).get(id);
    for (const { chargeId, cents } of x.parts) sumOf(chargeId)[x.kind] += cents;
    for (const { chargeId, cents } of x.interest ?? []) sumOf(chargeId)[`interest${x.kind}`] += cents;
  }
  const rates = new Map(asOf && isDate(asOf) ? state.people.map((p) => [p.id, ratesOf(p)]) : []);
  const loans = [...rates.values()].some((list) => list.length) ? loansOf(state.tabEntries, ignoreId) : null;
  return state.tabEntries
    .filter((x) => x.kind === 'charge' && !x.voided && (!personId || x.personId === personId))
    .map((charge) => {
      const { payment: paid = 0, writeoff: written = 0, interestpayment: interestPaid = 0, interestwriteoff: interestWritten = 0 } = sums.get(charge.id) ?? {};
      const interest = loans ? interestDue(loans.get(charge.id), rates.get(charge.personId) ?? [], asOf) : 0;
      return { charge, paid, written, open: charge.amountCents - paid - written, interest, interestPaid, interestWritten };
    })
    .sort((a, b) => (a.charge.date < b.charge.date ? -1 : a.charge.date > b.charge.date ? 1 : 0)); // same day: in the order added
}

const add = (list, key) => list.reduce((sum, x) => sum + x[key], 0);

/** What someone owes of the money lent, without interest. */
export const owedBy = (state, personId) => add(openCharges(state, { personId }), 'open');
/** What is owed on a date, by one person or by everyone: { lent, interest, all }. */
export function owedOn(state, asOf, personId = null) {
  const charges = openCharges(state, { personId, asOf });
  const [lent, interest] = [add(charges, 'open'), add(charges, 'interest')];
  return { lent, interest, all: lent + interest };
}
export const totalOwed = (state) => add(openCharges(state), 'open');
export const lentOut = (state, envelopeId) => add(openCharges(state).filter((c) => c.charge.envelopeId === envelopeId), 'open');

export const statusOf = ({ paid, written, open, interest = 0 }) => (open ? (paid ? 'partly' : 'open') : interest ? 'interest' : written ? 'written' : 'paid');

/** Everyone who owes something, with how much. Can look at one envelope's loans only. With `asOf`, interest counts too. */
export function whoOwes(state, envelopeId = null, asOf = null) {
  const sums = new Map();
  for (const { charge, open, interest } of openCharges(state, { asOf })) {
    if (open + interest && (!envelopeId || charge.envelopeId === envelopeId)) sums.set(charge.personId, (sums.get(charge.personId) ?? 0) + open + interest);
  }
  return [...sums].map(([id, cents]) => ({ person: getPerson(state, id), cents })).sort((a, b) => b.cents - a.cents);
}

/** What the person owed right after each entry, with interest up to that day, by entry id. On one day, charges count before payments. */
export function runningBalances(state, personId) {
  const list = state.tabEntries.map((x, i) => ({ x, i })).filter(({ x }) => x.personId === personId && !x.voided && x.kind !== 'gift')
    .sort((a, b) => (a.x.date !== b.x.date ? (a.x.date < b.x.date ? -1 : 1) : (b.x.kind === 'charge') - (a.x.kind === 'charge') || a.i - b.i));
  const rates = ratesOf(getPerson(state, personId));
  const days = [...new Set(list.map(({ x }) => x.date))];
  const earned = new Map(days.map((day) => [day, 0]));
  if (rates.length) {
    for (const loan of loansOf(list.map(({ x }) => x)).values()) earn(loan, rates, days).forEach((e, i) => earned.set(days[i], earned.get(days[i]) + e.earned));
  }
  let sum = 0;
  return new Map(list.map(({ x }) => [x.id, (sum += x.kind === 'charge' ? x.amountCents : -x.amountCents) + earned.get(x.date)]));
}

/** 0 for fine, 1 for close to $10,000, 2 for more than $10,000. */
export const limitLevel = (cents) => (cents > LIMIT ? 2 : cents >= NEAR_LIMIT ? 1 : 0);

const sentence = (list) => list.map(({ person, cents }) => t.stillOwes(person.name, formatMoney(cents))).join(t.and);
const linksTo = (list) => list.map(({ person }) => ({ to: `person/${person.id}`, label: t.openPerson(person.name) }));

/** An envelope with open loans can't be archived. The message says who owes what, with a link to each tab. */
export function refuseIfLent(state, envelope) {
  const list = whoOwes(state, envelope.id);
  if (list.length) fail(t.fromEnvelope(sentence(list), envelope.name), linksTo(list));
}

/** Tabs can't be switched off while they hold open loans, so no money disappears from view. */
export function refuseIfOwed(state, today) {
  const list = whoOwes(state, null, today);
  if (list.length) fail(t.cantTurnOff(sentence(list)), linksTo(list));
}

/** Interest can't be switched off while a rate still counts or interest is owed, for the same reason. */
export function refuseIfInterest(state, today) {
  const list = state.people.filter((p) => ratesOf(p).some((r, i, all) => r.kind !== 'none' && (!all[i + 1] || all[i + 1].from > today))
    || owedOn(state, today, p.id).interest);
  if (list.length) fail(t.interest.cantTurnOff(list.map((p) => p.name).join(t.and)), list.map((p) => ({ to: `interest/${p.id}`, label: t.interest.openFor(p.name) })));
}

// ---------- Changing tabs ----------

/** What each envelope should have received (or given, below zero) because of this entry. Interest stays apart from money paid back. */
function envelopeSide(x) {
  if (x.voided || x.kind === 'writeoff') return [];
  if (x.kind !== 'payment') return x.envelopeId ? [{ type: x.kind === 'charge' ? 'lend' : 'gift', envelopeId: x.envelopeId, cents: -x.amountCents }] : [];
  const sides = [];
  for (const [type, parts] of [['repaid', x.parts], ['interest', x.interest ?? []]]) {
    for (const { envelopeId, cents } of parts) {
      const same = sides.find((side) => side.type === type && side.envelopeId === envelopeId);
      if (same) same.cents += cents; else sides.push({ type, envelopeId, cents });
    }
  }
  return sides;
}

const isActive = (state, id) => state.envelopes.some((e) => e.id === id && !e.archived);
const linkedTo = (state, x) => state.history.filter((h) => h.groupId === x.id);

/** Makes the envelope side match the tab entry: changes the linked history entries, and adds or deletes some if needed. */
function syncHistory(state, x, at) {
  const wanted = envelopeSide(x);
  const spare = [];
  const set = (h, side) => {
    change(state, h, { amountCents: side.cents, date: x.date, note: x.note, envelopeId: side.envelopeId, voided: undefined, ...placeFor(state, h, x.place) }, at);
    delete h.voided;
    wanted.splice(wanted.indexOf(side), 1);
  };
  for (const h of linkedTo(state, x)) {
    const side = wanted.find((w) => w.type === h.type && w.envelopeId === h.envelopeId);
    if (side) set(h, side); else spare.push(h);
  }
  spare.sort((a, b) => !!a.voided - !!b.voided); // a live entry moves to its new envelope before a deleted one is reused
  for (const h of spare) {
    const next = wanted.find((w) => w.type === h.type);
    if (next) set(h, next);
    else if (!h.voided) change(state, h, { amountCents: 0, voided: true }, at);
  }
  for (const { type, envelopeId, cents } of wanted) {
    addEntry(state, { envelopeId, amountCents: cents, date: x.date, type, note: x.note, source: 'tab', groupId: x.id, place: x.place });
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
    for (const { chargeId } of allParts(cover)) {
      const charge = getTabEntry(state, chargeId);
      if (charge.voided) {
        if (x.id === charge.id) refuseCovered(state, charge);
        fail(say.chargeDeleted(charge.note));
      }
      if (cover.date < charge.date) fail(x.id === charge.id ? say.beforeCharge(charge.note) : say.later);
    }
  }
  checkInterest(state);
}

/** Interest can only be covered once it was earned. Changing a rate, a date or an earlier payment can break that, and is refused. */
function checkInterest(state) {
  const loans = loansOf(state.tabEntries);
  for (const person of state.people) {
    const rates = ratesOf(person);
    for (const charge of state.tabEntries.filter((c) => c.personId === person.id && loans.has(c.id))) {
      const loan = loans.get(charge.id);
      const over = overpaid(loan, rates);
      if (over) fail(t.interest.errors.covered(charge.note, formatMoney(over.covered), showDate(over.date), formatMoney(over.earned)));
      if (!state.settings.features.lending && leftUnpaid(loan, rates)) fail(say.off);
    }
  }
}

/** With nothing left of the loan itself, interest stops, so this doesn't depend on today. */
function leftUnpaid(loan, rates) {
  const last = loan.covers.map((c) => c.date).sort().at(-1);
  return !!last && interestDue(loan, rates, last) > 0;
}

function refuseCovered(state, charge) {
  const cover = state.tabEntries.findLast((c) => !c.voided && allParts(c).some((p) => p.chargeId === charge.id));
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

const CHANGEABLE = ['amountCents', 'date', 'note', 'envelopeId', 'parts', 'interest', 'reason', 'place', 'voided'];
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
  if (!x.interest) delete x.interest;
  if (!x.place) delete x.place;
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
  return changeTabEntry(state, x, { voided: undefined, interest: undefined, place: undefined, ...was });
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

// ---------- Interest rates ----------
// A list per person. Like entries, each rate keeps its earlier versions in `edits`, and a deleted one can be brought back.

const RATE = ['from', 'kind', 'milli', 'per', 'voided'];
const saysRate = t.interest.errors;

const goodRate = (r) => isDate(r?.from) && KINDS.includes(r.kind) && [undefined, true].includes(r.voided)
  && (r.kind === 'none' ? r.milli === null && r.per === null : Number.isSafeInteger(r.milli) && r.milli > 0 && r.milli <= 9_999_999 && PERIODS.includes(r.per));

/** Turns what was typed into a rate, or says what is wrong with it. Both the real rates and "What could I have earned?" go through here. */
export function readRate({ kind, percent, per, from }) {
  if (!isDate(from)) fail(say.date);
  if (kind === 'none') return { from, kind, milli: null, per: null };
  const rate = { from, kind, milli: parseRate(percent), per };
  if (!goodRate(rate)) fail(saysRate.rate);
  refuseAboveCap(rate);
  return rate;
}

/** Every rate that is typed, edited, brought back or restored from a backup is checked here. */
function refuseAboveCap(rate) {
  if (!withinCap(rate)) fail(saysRate.cap(t.interest.rate(rate), yearlyPercent(rate), RATE_CAP / 1000));
}

export function getRate(state, personId, id) {
  return getPerson(state, personId).interest?.find((r) => r.id === id) ?? fail(say.noEntry);
}

function checkRates(state, person) {
  if (!state.settings.features.interest) fail(saysRate.off);
  const rates = ratesOf(person);
  rates.forEach(refuseAboveCap);
  const twice = rates.find((r, i) => r.from === rates[i + 1]?.from);
  if (twice) fail(saysRate.sameDay(showDate(twice.from)));
  checkInterest(state);
}

/** A rate counts from its date until the next one starts, so earlier interest stays the same. */
export function addRate(state, personId, input) {
  const person = getPerson(state, personId);
  const rate = { id: newId('rate'), ...readRate(input), edited: false, createdAt: new Date().toISOString() };
  person.interest = [...(person.interest ?? []), rate];
  checkRates(state, person);
  return rate;
}

function changeRate(state, personId, rate, next) {
  const before = Object.fromEntries(RATE.filter((k) => rate[k] !== undefined).map((k) => [k, rate[k]]));
  const after = { ...before, ...next };
  if (RATE.every((k) => before[k] === after[k])) return rate;
  rate.edits = [...(rate.edits ?? []), { at: new Date().toISOString(), ...before }];
  Object.assign(rate, after, { edited: true });
  if (!rate.voided) delete rate.voided;
  checkRates(state, getPerson(state, personId));
  return rate;
}

export function editRate(state, personId, id, input) {
  const rate = getRate(state, personId, id);
  if (rate.voided) fail(say.editDeleted);
  return changeRate(state, personId, rate, readRate(input));
}

export const voidRate = (state, personId, id) => changeRate(state, personId, getRate(state, personId, id), { voided: true });

/** Takes back the last change: a deleted rate comes back, an edited one returns to what it said before. */
export function undoRate(state, personId, id) {
  const rate = getRate(state, personId, id);
  const { at, ...was } = rate.edits?.at(-1) ?? fail(say.noEarlier);
  return changeRate(state, personId, rate, { voided: undefined, ...was });
}

/** What a tab would have earned at a made-up rate, month by month. It only reads, and nothing here is owed. */
export function whatIf(state, personId, input, today) {
  const rate = readRate(input);
  if (rate.kind === 'none') fail(saysRate.rate);
  if (rate.from > today) fail(say.future);
  const loans = loansOf(state.tabEntries.filter((x) => x.personId === getPerson(state, personId).id));
  return { rate, ...monthByMonth([...loans.values()], rate, today) };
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
export function lend(state, { kind = 'charge', personId = null, newName = '', envelopeId = null, amountCents, date, note, today, place }) {
  checkBasics({ amountCents, date, today });
  checkSource(state, { kind, envelopeId, note });
  let person;
  if (personId) person = getPerson(state, personId);
  else {
    checkName(state, newName);
    person = { id: newId('person'), name: newName.trim() };
    state.people.push(person);
  }
  return addTabEntry(state, { kind, personId: person.id, envelopeId, amountCents, date, note, ...recordPlace(state, place) });
}

export function editLend(state, id, { envelopeId = null, amountCents, date, note, today, place }) {
  const x = editable(state, id);
  checkBasics({ amountCents, date, today });
  if (envelopeId !== x.envelopeId) checkSource(state, { kind: x.kind, envelopeId, note });
  else if (!note.trim()) fail(say.describe);
  return changeTabEntry(state, x, { envelopeId, amountCents, date, note: note.trim(), ...editPlace(state, place) });
}

function editable(state, id) {
  const x = getTabEntry(state, id);
  if (x.voided) fail(say.editDeleted);
  return x;
}

// ---------- Payments and write-offs ----------

/**
 * Works out which charges an amount covers, and how much of it is interest up to that date, without saving anything.
 * which: 'oldest' (interest first, then the oldest charge), 'lent' (the oldest charge first, then interest), one charge's id
 *        (its interest first), or 'split', with split: { chargeId: cents } and splitInterest: { chargeId: cents }
 * amountCents null means everything left. extraCents is what goes past everything owed.
 */
export function planCover(state, personId, { which = 'oldest', split = {}, splitInterest = {}, amountCents = null, date }, ignoreId = null) {
  const person = getPerson(state, personId);
  const all = openCharges(state, { personId, ignoreId, asOf: date }).filter((c) => c.open > 0 || c.interest > 0);
  if (!all.length) fail(say.nothingOwed(person.name));
  const onTime = all.filter((c) => c.charge.date <= date);
  if (which === 'split') {
    const read = (typed) => Object.entries(typed).filter(([, cents]) => cents).map(([chargeId, cents]) => ({ chargeId, cents }));
    const [parts, interest] = [read(split), read(splitInterest)];
    if (!parts.length && !interest.length) fail(say.positive);
    const find = (id) => all.find((c) => c.charge.id === id);
    for (const { chargeId, cents } of parts) checkRoom(find(chargeId), cents, date, 'open');
    for (const { chargeId, cents } of interest) checkRoom(find(chargeId), cents, date, 'interest');
    return { parts, interest, extraCents: 0 };
  }
  const one = which === 'oldest' || which === 'lent' ? null : all.find((c) => c.charge.id === which);
  if (which !== 'oldest' && which !== 'lent') checkRoom(one, amountCents ?? (one ? one.open + one.interest : 0), date);
  let rest = amountCents ?? (one ? one.open + one.interest : add(all, 'open') + add(all, 'interest'));
  const take = (key) => (one ? [one] : onTime).flatMap((c) => {
    const cents = Math.min(rest, c[key]);
    rest -= cents;
    return cents > 0 ? [{ chargeId: c.charge.id, cents }] : [];
  });
  let parts = which === 'lent' ? take('open') : null;
  const interest = take('interest');
  parts ??= take('open');
  if (rest > 0 && onTime.length < all.length) fail(say.later);
  return { parts, interest, extraCents: rest };
}

function checkRoom(found, cents, date, key = null) {
  if (!found) fail(say.noEntry);
  if (!Number.isSafeInteger(cents) || cents <= 0) fail(say.positive);
  if (found.charge.date > date) fail(say.later);
  const room = key ? found[key] : found.open + found.interest;
  if (cents > room) fail((key === 'interest' ? t.interest.errors.tooMuch : say.tooMuchOnCharge)(found.charge.note, formatMoney(room)));
}

/**
 * Adds where the money goes to each part.
 * toId: 'source' (back to each charge's envelope), 'keep' (as the payment has it now) or an envelope's id.
 * fallbackId is for charges that never came from an envelope.
 */
export function planPayment(state, personId, { toId = 'source', fallbackId = null, ...input }, before = null) {
  const { parts, interest, extraCents } = planCover(state, personId, input, before?.id);
  const place = (list, had) => list.map((p) => {
    const kept = toId === 'keep' && had?.find((b) => b.chargeId === p.chargeId)?.envelopeId;
    return { ...p, envelopeId: kept || (['source', 'keep'].includes(toId) ? getTabEntry(state, p.chargeId).envelopeId ?? fallbackId : toId) };
  });
  return { parts: place(parts, before?.parts), interest: place(interest, before?.interest), extraCents };
}

/** Entries without interest have no list for it, exactly as before 1.11.0. */
const withInterest = (interest) => ({ interest: interest.length ? interest : undefined });
const sumOf = (plan) => add(allParts(plan), 'cents');

function checkPlaces(state, plan, before = null) {
  const had = new Set(before && allParts(before).map((p) => p.envelopeId));
  if (allParts(plan).some((p) => !isActive(state, p.envelopeId) && !had.has(p.envelopeId))) fail(say.destination);
}

const refuseExtra = (state, personId, plan) => plan.extraCents
  && fail(say.tooMuch(getPerson(state, personId).name, formatMoney(sumOf(plan))));

export function addPayment(state, { personId, date, note = '', today, place, ...input }) {
  if (input.which !== 'split') checkBasics({ amountCents: input.amountCents, date, today });
  const plan = planPayment(state, personId, { ...input, date });
  refuseExtra(state, personId, plan);
  checkPlaces(state, plan);
  const amountCents = sumOf(plan);
  checkBasics({ amountCents, date, today });
  return addTabEntry(state, { kind: 'payment', personId, amountCents, date, note, parts: plan.parts, ...withInterest(plan.interest), ...recordPlace(state, place) });
}

/** Saves a payment that covers everything owed, and the rest as ordinary money in. Both are undone together. */
export function addPaymentWithExtra(state, { extraToId, ...input }) {
  const { extraCents } = planPayment(state, input.personId, input);
  const payment = addPayment(state, { ...input, amountCents: input.amountCents - extraCents });
  const extra = deposit(state, { envelopeId: extraToId, amountCents: extraCents, date: input.date, note: t.extraNote(getPerson(state, input.personId).name), today: input.today, place: input.place });
  return { payment, extra };
}

export function editPayment(state, id, { date, note = '', today, place, ...input }) {
  const x = editable(state, id);
  if (input.which !== 'split') checkBasics({ amountCents: input.amountCents, date, today });
  const plan = planPayment(state, x.personId, { ...input, date }, x);
  refuseExtra(state, x.personId, plan);
  checkPlaces(state, plan, x);
  const amountCents = sumOf(plan);
  checkBasics({ amountCents, date, today });
  return changeTabEntry(state, x, { amountCents, date, note: note.trim(), parts: plan.parts, ...withInterest(plan.interest), ...editPlace(state, place) });
}

function planWriteOff(state, personId, { date, today, ...input }, ignoreId = null) {
  if (input.amountCents !== null) checkBasics({ amountCents: input.amountCents, date, today });
  const plan = planCover(state, personId, { ...input, date }, ignoreId);
  refuseExtra(state, personId, plan);
  const amountCents = sumOf(plan);
  checkBasics({ amountCents, date, today });
  return { parts: plan.parts, ...withInterest(plan.interest), amountCents };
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
  const shape = (list) => (list ?? []).map(({ chargeId, cents }) => [chargeId, cents]).sort();
  const same = (which) => {
    try {
      const plan = planCover(state, x.personId, { which, amountCents: x.amountCents, date: x.date }, x.id);
      return JSON.stringify([shape(plan.parts), shape(plan.interest)]) === JSON.stringify([shape(x.parts), shape(x.interest)]);
    } catch { return false; } // that way wouldn't work any more
  };
  const all = allParts(x);
  const which = ['oldest', 'lent', all[0].chargeId].find(same) ?? 'split';
  const places = [...new Set(all.map((p) => p.envelopeId))];
  const home = all.every((p) => p.envelopeId === getTabEntry(state, p.chargeId).envelopeId);
  return { which, toId: home ? 'source' : places.length === 1 ? places[0] : 'keep' };
}

// ---------- The check before every save ----------

/**
 * Throws unless every tab adds up. It works from the raw records and not from the functions above, so a mistake there shows here.
 * The rules: both sides of every entry exist and match, every charge = paid back + written off + still open, nothing is paid
 * past what is owed, no interest is paid before it was earned, no rate is above the cap, and each envelope's lent-out money = what left it as loans - what was paid back - what was written off.
 * Paid interest is matched to its own history entries, never to money paid back.
 */
export function verifyTabs(state) {
  const ok = (test, what) => { if (!test) throw new Error(`tabs: ${what}`); };
  const cents = (n) => Number.isSafeInteger(n) && n > 0 && n <= MAX_CENTS;
  const isId = (v) => typeof v === 'string' && /^[\w-]{1,80}$/.test(v);
  const goodTerms = (v) => typeof v?.text === 'string' && v.text.trim() && isDate(v.date) && [undefined, true].includes(v.voided)
    && (v.dueDate === null || (isDate(v.dueDate) && v.dueDate >= v.date));
  ok(Array.isArray(state.people) && Array.isArray(state.tabEntries), 'lists');
  ok(['lending', 'statements', 'interest'].every((f) => typeof state.settings.features[f] === 'boolean'), 'switch');
  ok(state.settings.features.lending || !state.settings.features.interest, 'interest without tabs');
  const envelopes = new Map(state.envelopes.map((e) => [e.id, e]));
  const people = new Set();
  for (const p of state.people) {
    ok(isId(p.id) && !people.has(p.id) && typeof p.name === 'string' && p.name.trim(), 'person');
    people.add(p.id);
    if (p.terms !== undefined) for (const v of [p.terms, ...(p.terms?.edits ?? [])]) ok(goodTerms(v), 'agreed terms');
    if (p.interest === undefined) continue;
    ok(Array.isArray(p.interest) && new Set(p.interest.map((v) => v?.id)).size === p.interest.length, 'interest rates');
    for (const v of p.interest) {
      ok(isId(v?.id), 'interest rate');
      for (const version of [v, ...(v.edits ?? [])]) { ok(goodRate(version), 'interest rate'); refuseAboveCap(version); }
    }
    const counting = ratesOf(p);
    ok(new Set(counting.map((v) => v.from)).size === counting.length, 'two rates from the same day');
    ok(state.settings.features.interest || (counting.at(-1)?.kind ?? 'none') === 'none', 'a rate that counts while interest is off');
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
    const kind = { lend: 'charge', repaid: 'payment', interest: 'payment', gift: 'gift' }[h.type];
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
    const interestIn = new Map();
    for (const h of live) {
      const side = h.type === 'interest' ? interestIn : byEnvelope;
      ok(!side.has(h.envelopeId), 'an envelope counted twice');
      side.set(h.envelopeId, h.amountCents);
    }
    if (x.kind === 'charge' || x.kind === 'gift') {
      ok(x.parts === undefined && x.interest === undefined && (x.envelopeId === null ? x.kind === 'charge' : envelopes.has(x.envelopeId)), 'where a loan came from');
      const should = x.voided || x.envelopeId === null ? 0 : 1;
      ok(live.length === should && (!should || byEnvelope.get(x.envelopeId) === -x.amountCents), 'a loan doesn’t match its envelope');
      if (x.kind === 'charge') live.forEach((h) => bump(lent, h.envelopeId, -h.amountCents));
      continue;
    }
    const lists = [x.parts, x.interest ?? []];
    ok(lists.every((l) => Array.isArray(l) && new Set(l.map((p) => p?.chargeId)).size === l.length) && x.interest?.length !== 0 && lists.some((l) => l.length), 'parts');
    ok(x.kind === 'payment' || REASONS.includes(x.reason), 'reason');
    let sum = 0;
    const into = new Map();
    const intoInterest = new Map();
    for (const p of lists.flat()) {
      const isInterest = lists[1].includes(p);
      const charge = entries.get(p.chargeId);
      ok(cents(p.cents) && charge?.kind === 'charge' && charge.personId === x.personId, 'a part without its charge');
      ok(x.kind === 'payment' ? envelopes.has(p.envelopeId) : p.envelopeId === undefined, 'where a payment went');
      sum += p.cents;
      if (x.voided) continue;
      ok(!charge.voided && charge.date <= x.date, 'a payment for a deleted or later charge');
      if (isInterest) {
        if (x.kind === 'payment') bump(intoInterest, p.envelopeId, p.cents);
        continue;
      }
      bump(covered, charge.id, p.cents);
      if (charge.envelopeId !== null) bump(lent, charge.envelopeId, -p.cents);
      if (x.kind === 'payment') bump(into, p.envelopeId, p.cents);
    }
    ok(sum === x.amountCents, 'the parts don’t add up');
    const matches = (due, came) => due.size === came.size && [...due].every(([id, n]) => came.get(id) === n);
    ok(matches(into, byEnvelope), 'a payment doesn’t match its envelopes');
    ok(matches(intoInterest, interestIn), 'paid interest doesn’t match its envelopes');
  }

  const loans = loansOf(state.tabEntries);
  for (const person of state.people) {
    const rates = ratesOf(person);
    for (const x of state.tabEntries.filter((c) => c.personId === person.id && loans.has(c.id))) {
      ok(!overpaid(loans.get(x.id), rates), 'more interest paid than was earned');
      ok(state.settings.features.lending || !leftUnpaid(loans.get(x.id), rates), 'unpaid interest while tabs are off');
    }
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
