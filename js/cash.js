// The rules for "Cash and bank": how much of each envelope is cash in hand and how much is in the bank, the payday checklist
// and the numbers on "Total money". No screen or storage code.
//
// It only says where money is kept. It never changes a balance, and Left to spend never looks at it.
//
// History entries made while this is on carry { place, hand, bank }. `place` is what was chosen, and hand + bank is always the
// entry's amount. An entry without them counts as bank, so history from before this existed is never rewritten.
//
// state.cash
//   start         'hand' or 'bank': the answer to the quick start, which new envelopes also start with
//   moves         [{ id, kind, envelopeId, cents, date, hand, bank }], money that changed place inside one envelope.
//                 cents is what was asked for, above zero from the bank to cash. hand and bank are what really moved, and are always opposites.
//                 kind 'tick' is an envelope filled on payday (with paycheckId), 'move' was made by hand, and 'start' is the quick start.
//                 They keep earlier versions in `edits`. Deleted ones stay, marked `voided`, and can be brought back.
//   checklists    [{ paycheckId, closed? }], one for each paycheck saved while the checklist is on
// envelope.kept   'hand' if it is normally kept in cash. Missing means bank.
//
// settle() is the one rule for running short: a place never goes below zero while the other one still has money. The missing part comes
// from the other place, and is written on the same entry or move, so taking that back takes everything back.
// This is why a deleted entry can still hold, for example, 15 in hand and -15 in the bank.
//
// engine.js and this file use each other's functions. That is safe because neither calls the other while loading.

import { BudgetError, getEnvelope, newId } from './engine.js';
import { isDate } from './dates.js';
import { MAX_CENTS, formatMoney } from './money.js';
import { owedOn } from './tabs.js';
import { t } from './text.js';

const say = t.cash.errors;
const fail = (message) => { throw new BudgetError(message); };

export const PLACES = ['hand', 'bank'];
export const CASH_SWITCHES = ['cash', 'checklist', 'totals'];
const OTHER = { hand: 'bank', bank: 'hand' };
const NOTHING = { hand: 0, bank: 0 };
const put = (place, cents) => ({ ...NOTHING, [place]: cents });

export const cashOn = (state) => state.settings.features.cash;
export const keptIn = (envelope) => envelope.kept ?? 'bank';
/** What a new envelope starts with: the same as the quick start. */
export const newKept = (state) => (cashOn(state) && state.cash.start === 'hand' ? { kept: 'hand' } : {});

const partsOf = (x) => ({ hand: x.hand ?? 0, bank: x.bank ?? x.amountCents });

/** What one envelope has in hand and in the bank. Added up every time, never stored. `ignore` leaves out one entry or move. */
export function placesOf(state, envelopeId, ignore = null) {
  const sums = { ...NOTHING };
  for (const x of [...state.history, ...state.cash.moves]) {
    if (x.envelopeId !== envelopeId || x === ignore) continue;
    const parts = partsOf(x);
    sums.hand += parts.hand;
    sums.bank += parts.bank;
  }
  return sums;
}

// ---------- Running short ----------

const notes = new WeakMap(); // what settle() had to do while a change was tried out, so the screen can say it first. Never saved.
export const notesOf = (state) => (cashOn(state) ? notes.get(state) ?? [] : []);
const note = (state, what) => notes.set(state, [...(notes.get(state) ?? []), what]);

/** Writes `base` on an entry or move, and takes from the other place what this one doesn't have. `before` is what it held until now. */
function settle(state, x, base, before = null) {
  const others = placesOf(state, x.envelopeId, x);
  const parts = { ...base };
  for (const place of PLACES) {
    const other = OTHER[place];
    const cents = Math.min(-(others[place] + parts[place]), others[other] + parts[other]);
    if (cents <= 0) continue;
    parts[place] += cents;
    parts[other] -= cents;
    const { envelopeId } = x;
    if (x.kind === 'tick' && x.voided && place === 'hand') note(state, { what: 'part', envelopeId, putCents: before.hand, backCents: before.hand - parts.hand, spentCents: parts.hand });
    else if (x.kind === 'tick' && !x.voided && place === 'bank') note(state, { what: 'less', envelopeId, cents: parts.hand });
    else if (x.amountCents < 0 && base[place] < 0) note(state, { what: 'short', envelopeId, place, haveCents: Math.max(0, others[place]), cents });
    else if (before) note(state, { what: 'cover', envelopeId, place, cents });
    break;
  }
  x.hand = parts.hand || 0; // never -0
  x.bank = parts.bank || 0;
}

/** Gives a new history entry its place. `parts` is for the second half of a move, which arrives exactly as it left. */
export function placeNew(state, entry, place, parts) {
  if (!cashOn(state)) return;
  entry.place = place ?? (['payday', 'payout'].includes(entry.type) ? 'bank' : keptIn(getEnvelope(state, entry.envelopeId)));
  settle(state, entry, parts ?? put(entry.place, entry.amountCents));
}

/** Works out the parts again after an entry changed. Going back to what it said before gives back the same parts. */
export function placeChanged(state, entry, parts) {
  const [last, was] = [entry.edits.at(-2), entry.edits.at(-1)];
  if (!cashOn(state) && was.hand === undefined) { delete entry.place; return; }
  entry.place ??= 'bank';
  const same = (v) => v && v.amountCents === entry.amountCents && (v.envelopeId ?? entry.envelopeId) === entry.envelopeId
    && (v.place ?? 'bank') === entry.place && !v.voided === !entry.voided;
  if (!parts && same(was)) { Object.assign(entry, partsOf(was)); return; }
  settle(state, entry, parts ?? (entry.voided ? NOTHING : same(last) ? partsOf(last) : put(entry.place, entry.amountCents)), partsOf(was));
}

/** The opposite of an entry's parts, for the other half of a move. Undefined while this is off. */
export const mirrored = (entry) => (entry.hand === undefined ? undefined : { hand: -entry.hand, bank: -entry.bank });

// Loans, payments, debts and plans keep the chosen place on their own record, because they write their history entries again.

/** The place to keep on a new record, or nothing while this is off. */
export const recordPlace = (state, place) => (cashOn(state) ? { place: place ?? 'bank' } : {});
/** The place to change on a record, if one was chosen. */
export const editPlace = (state, place) => (cashOn(state) && place ? { place } : {});
/** The place for the history entry of a record. Nothing for one that was made before this existed. */
export const placeFor = (state, entry, place) => (entry.hand === undefined && !(place && cashOn(state)) ? {} : { place: place ?? 'bank' });

// ---------- Switches and the quick start ----------

/** The checklist and Total money can't work without the split, and the checklist needs paychecks. */
export function switchCash(state, name, on, today) {
  const { features } = state.settings;
  if (!on) {
    features[name] = false;
    if (name === 'cash') features.checklist = features.totals = false;
    return;
  }
  const first = !features.cash;
  features.cash = features[name] = true;
  if (name === 'checklist') features.payday = true;
  if (first) startCash(state, 'bank', today); // so closing the question leaves everything in the bank
}

/**
 * The quick start. choice is 'hand' (everything is in hand), 'bank' (everything is in the bank) or
 * 'each', with each: { envelopeId: { kept, handCents } }, where handCents null means all of it for cash and nothing for bank.
 */
export function startCash(state, choice, today, each = {}) {
  if (!cashOn(state)) fail(say.off);
  state.cash.start = choice === 'hand' ? 'hand' : 'bank';
  for (const envelope of state.envelopes) {
    const { kept = 'bank', handCents = null } = choice === 'each' ? each[envelope.id] ?? {} : { kept: choice };
    if (kept === 'hand') envelope.kept = 'hand'; else delete envelope.kept;
    const inHand = handCents ?? (kept === 'hand' ? envelope.balanceCents : 0);
    if (handCents !== null && (handCents < 0 || handCents > Math.max(0, envelope.balanceCents))) fail(say.moreThanBalance(envelope.name, formatMoney(Math.max(0, envelope.balanceCents))));
    const cents = inHand - placesOf(state, envelope.id).hand;
    if (cents) addMove(state, { kind: 'start', envelopeId: envelope.id, cents, date: today });
  }
}

// ---------- Moving money between cash and bank ----------

export const getMove = (state, id) => state.cash.moves.find((m) => m.id === id) ?? fail(t.errors.noEntry);
export const movesOf = (state, envelopeId) => state.cash.moves.filter((m) => m.envelopeId === envelopeId);

function addMove(state, fields) {
  const m = { id: newId('cash'), ...fields, ...NOTHING, edited: false, createdAt: new Date().toISOString() };
  state.cash.moves.push(m);
  settle(state, m, { hand: m.cents, bank: -m.cents });
  return m;
}

function changeMove(state, m, next) {
  const { cents, date, hand, bank, voided } = m;
  if (Object.keys(next).every((k) => m[k] === next[k])) return m;
  m.edits = [...(m.edits ?? []), { at: new Date().toISOString(), cents, date, hand, bank, ...(voided ? { voided } : {}) }];
  Object.assign(m, next, { edited: true });
  for (const k of ['voided', 'withPay']) if (!m[k]) delete m[k];
  settle(state, m, m.voided ? NOTHING : { hand: m.cents, bank: -m.cents }, { hand, bank });
  return m;
}

function usable(state, envelopeId) {
  if (!cashOn(state)) fail(say.off);
  const envelope = getEnvelope(state, envelopeId);
  if (envelope.archived) fail(say.archived(envelope.name));
  return envelope;
}
function needInput({ amountCents, date, today }) {
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0 || amountCents > MAX_CENTS) fail(t.errors.positive);
  if (!isDate(date)) fail(t.errors.date);
  if (date > today) fail(t.errors.future);
}
/** Only money that is there can move. */
function needRoom(state, envelope, from, cents, ignore = null) {
  const have = Math.max(0, placesOf(state, envelope.id, ignore)[from]);
  if (cents > have) fail(say.notThere[from](envelope.name, formatMoney(have)));
}

/** Records cash taken out of the bank (to 'hand') or put in it (to 'bank'), inside one envelope. */
export function moveCash(state, { envelopeId, to, amountCents, date, today }) {
  const envelope = usable(state, envelopeId);
  needInput({ amountCents, date, today });
  if (!PLACES.includes(to)) fail(t.errors.noEntry);
  needRoom(state, envelope, OTHER[to], amountCents);
  return addMove(state, { kind: 'move', envelopeId, cents: to === 'hand' ? amountCents : -amountCents, date });
}

/** Changes the amount or date of a tick or a move. Which way it went stays the same. */
export function editCash(state, id, { amountCents, date, today }) {
  const m = getMove(state, id);
  const envelope = usable(state, m.envelopeId);
  if (m.voided) fail(t.errors.editDeleted);
  needInput({ amountCents, date, today });
  needRoom(state, envelope, m.cents > 0 ? 'bank' : 'hand', amountCents, m);
  return changeMove(state, m, { cents: m.cents > 0 ? amountCents : -amountCents, date });
}

/** Deletes a move or takes back a tick. Cash that was already spent can't go back, so that part stays. */
export function voidCash(state, id) {
  const m = getMove(state, id);
  usable(state, m.envelopeId);
  return changeMove(state, m, { voided: true });
}

/** Takes back the last change: a deleted one comes back, an edited one returns to what it said before. */
export function undoCash(state, id) {
  const m = getMove(state, id);
  usable(state, m.envelopeId);
  const was = m.edits?.at(-1) ?? fail(t.errors.noEarlier);
  if (m.kind === 'tick' && !was.voided && !paidInto(state, m.paycheckId).has(m.envelopeId)) fail(say.noPaycheck);
  return changeMove(state, m, { cents: was.cents, date: was.date, voided: was.voided, withPay: undefined });
}

// ---------- The payday checklist ----------

/** What a paycheck put in each envelope: Map of envelope id to cents. Deleted parts don't count. */
function paidInto(state, paycheckId) {
  const sums = new Map();
  for (const x of state.history) {
    if (x.type === 'payday' && x.groupId === paycheckId && !x.voided) sums.set(x.envelopeId, (sums.get(x.envelopeId) ?? 0) + x.amountCents);
  }
  return sums;
}
const tickOf = (state, paycheckId, envelopeId) => state.cash.moves.find((m) => m.kind === 'tick' && m.paycheckId === paycheckId && m.envelopeId === envelopeId);

export function addChecklist(state, paycheckId) {
  if (state.settings.features.checklist) state.cash.checklists.push({ paycheckId });
}

/**
 * Every checklist whose paycheck still counts, oldest first: { paycheckId, date, closed, rows, dueCents, done }.
 * A row's dueCents is what still has to be taken out for it: never more than the envelope has in the bank, because the rest
 * was already spent from there. With two open checklists, the older one asks first.
 */
export function checklists(state) {
  const asked = new Map();
  return state.cash.checklists.map(({ paycheckId, closed = false }) => {
    const rows = [...paidInto(state, paycheckId)].filter(([, cents]) => cents > 0).map(([envelopeId, cents]) => {
      const envelope = getEnvelope(state, envelopeId);
      const tick = tickOf(state, paycheckId, envelopeId);
      const row = { envelope, cents, tick: tick && !tick.voided ? tick : null, dueCents: 0 };
      row.cash = !!row.tick || (keptIn(envelope) === 'hand' && !envelope.archived);
      if (row.tick || !row.cash || closed) return row;
      row.dueCents = Math.min(cents, Math.max(0, placesOf(state, envelopeId).bank - (asked.get(envelopeId) ?? 0)));
      asked.set(envelopeId, (asked.get(envelopeId) ?? 0) + row.dueCents);
      return row;
    });
    const dueCents = rows.reduce((sum, r) => sum + r.dueCents, 0);
    const date = state.history.find((x) => x.groupId === paycheckId)?.date;
    return { paycheckId, date, closed, rows, dueCents, done: !dueCents };
  }).filter((list) => list.rows.length);
}
export const checklistOf = (state, paycheckId) => checklists(state).find((c) => c.paycheckId === paycheckId) ?? null;
export const unfinished = (state) => (state.settings.features.checklist ? checklists(state).filter((c) => !c.done) : []);

/** Ticks an envelope as filled, which moves the money from the bank to cash. amountCents null means what the checklist asks for. */
export function tickEnvelope(state, paycheckId, envelopeId, { amountCents = null, today }) {
  const envelope = usable(state, envelopeId);
  const row = checklistOf(state, paycheckId)?.rows.find((r) => r.envelope.id === envelopeId) ?? fail(say.noPaycheck);
  if (row.tick) return row.tick;
  const cents = amountCents ?? row.dueCents;
  if (!cents && amountCents === null) fail(say.nothingLeft(envelope.name));
  needInput({ amountCents: cents, date: today, today });
  needRoom(state, envelope, 'bank', cents);
  const old = tickOf(state, paycheckId, envelopeId);
  if (old) return changeMove(state, old, { cents: cents + old.hand, date: today, voided: undefined, withPay: undefined });
  return addMove(state, { kind: 'tick', paycheckId, envelopeId, cents, date: today });
}

/** Closed means the rest stays in the bank, so nothing asks about it any more. */
export function closeChecklist(state, paycheckId, closed) {
  const list = state.cash.checklists.find((c) => c.paycheckId === paycheckId) ?? fail(say.noPaycheck);
  if (closed) list.closed = true; else delete list.closed;
}

/** Before a part of a paycheck is deleted: its tick goes too, unless another part went into the same envelope. */
export function untickWith(state, entry) {
  const tick = entry.type === 'payday' && tickOf(state, entry.groupId, entry.envelopeId);
  if (!tick || tick.voided || state.history.some((x) => x !== entry && x.type === 'payday' && x.groupId === entry.groupId && x.envelopeId === entry.envelopeId && !x.voided)) return;
  changeMove(state, tick, { voided: true, withPay: true });
}
/** After it came back: so does the tick that went with it, once every part for that envelope is back. */
export function tickAgainWith(state, entry) {
  const tick = entry.type === 'payday' && !entry.voided && tickOf(state, entry.groupId, entry.envelopeId);
  if (!tick?.withPay || state.history.some((x) => x.type === 'payday' && x.groupId === entry.groupId && x.envelopeId === entry.envelopeId && x.voided)) return;
  changeMove(state, tick, { voided: undefined, withPay: undefined });
}

// ---------- Total money ----------

/** Only reads. `owedCents` is null while Owed to me is off. */
export function totalMoney(state, today) {
  const sums = { ...NOTHING };
  for (const e of state.envelopes) for (const place of PLACES) sums[place] += placesOf(state, e.id)[place];
  const owedCents = state.settings.features.lending ? owedOn(state, today).all : null;
  return { handCents: sums.hand, bankCents: sums.bank, owedCents, allCents: sums.hand + sums.bank + (owedCents ?? 0) };
}

// ---------- The check before every save ----------

/**
 * Throws unless every envelope's cash and bank add up to its balance. It works from the raw records and not from the functions
 * above, so a mistake there shows here. While this is off and was never used, there is nothing to add up.
 */
export function verifyCash(state) {
  const ok = (test, what) => { if (!test) throw new Error(`cash: ${what}`); };
  const cents = (n) => Number.isSafeInteger(n) && Math.abs(n) <= MAX_CENTS;
  const flag = (v) => v === undefined || v === true;
  const isId = (v) => typeof v === 'string' && /^[\w-]{1,80}$/.test(v);
  const { features } = state.settings;
  ok(CASH_SWITCHES.every((f) => typeof features[f] === 'boolean'), 'switch');
  ok(features.cash || (!features.checklist && !features.totals), 'a switch that needs cash and bank');
  ok(features.payday || !features.checklist, 'a checklist without payday rules');
  ok(['hand', 'bank'].includes(state.cash?.start) && Array.isArray(state.cash.moves) && Array.isArray(state.cash.checklists), 'lists');
  const inHand = new Map(state.envelopes.map((e) => [e.id, 0]));
  const inBank = new Map(inHand);
  const bump = (map, id, n) => map.set(id, map.get(id) + n);
  ok(state.envelopes.every((e) => e.kept === undefined || e.kept === 'hand'), 'where an envelope is kept');
  let used = features.cash || state.cash.moves.length > 0;

  const paid = new Set();     // every paycheck
  const paidLive = new Set(); // "paycheck envelope" for the parts that count
  for (const x of state.history) {
    if (x.type === 'payday' && x.groupId) {
      paid.add(x.groupId);
      if (!x.voided) paidLive.add(`${x.groupId} ${x.envelopeId}`);
    }
    for (const v of [x, ...(x.edits ?? [])]) {
      if (v.hand === undefined && v.bank === undefined) { ok(v.place === undefined, 'a place without its parts'); continue; }
      ok(cents(v.hand) && cents(v.bank) && ['hand', 'bank'].includes(v.place) && v.hand + v.bank === v.amountCents, 'cash and bank don’t make the amount');
    }
    if (x.hand === undefined) bump(inBank, x.envelopeId, x.amountCents);
    else { used = true; bump(inHand, x.envelopeId, x.hand); bump(inBank, x.envelopeId, x.bank); }
  }
  const ids = new Set();
  for (const m of state.cash.moves) {
    ok(isId(m.id) && !ids.has(m.id) && inHand.has(m.envelopeId) && ['tick', 'move', 'start'].includes(m.kind) && flag(m.withPay), 'move');
    ids.add(m.id);
    for (const v of [m, ...(m.edits ?? [])]) ok(cents(v.cents) && v.cents !== 0 && isDate(v.date) && flag(v.voided) && cents(v.hand) && cents(v.bank) && v.hand + v.bank === 0, 'a move that isn’t even');
    if (m.kind === 'tick') {
      const key = `${m.paycheckId} ${m.envelopeId}`;
      ok(!ids.has(key) && (m.voided || paidLive.has(key)), 'a tick without its paycheck');
      ids.add(key);
    } else ok(m.paycheckId === undefined && m.withPay === undefined, 'move');
    bump(inHand, m.envelopeId, m.hand);
    bump(inBank, m.envelopeId, m.bank);
  }
  const lists = state.cash.checklists.map((c) => c?.paycheckId);
  ok(new Set(lists).size === lists.length && lists.every((id) => paid.has(id)) && state.cash.checklists.every((c) => flag(c.closed)), 'checklist');
  ok(state.cash.moves.every((m) => m.kind !== 'tick' || lists.includes(m.paycheckId)), 'a tick without its checklist');
  const records = [...state.tabEntries, ...state.debts.flatMap((d) => [d.cash ?? {}, ...d.entries]), ...state.plans.flatMap((p) => p.entries)];
  ok(records.every((x) => [undefined, 'hand', 'bank'].includes(x.place)), 'where a payment came from');

  if (!used) return;
  for (const e of state.envelopes) {
    ok(inHand.get(e.id) + inBank.get(e.id) === e.balanceCents, 'cash and bank don’t make the balance');
    const shown = placesOf(state, e.id);
    ok(shown.hand === inHand.get(e.id) && shown.bank === inBank.get(e.id), 'the numbers on screen are wrong');
  }
}
