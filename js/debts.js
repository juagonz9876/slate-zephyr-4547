// The rules for "I owe": what the person owes others, payments, forgiven amounts and payment dates. No screen or storage code.
//
// state.debts     [{ id, name, totalCents, date, schedule, cash, entries }]
//   schedule      [{ date, cents }], oldest first. Empty means no schedule. It may add up to less than the total, never to more.
//   cash          null, or { envelopeId, cents }: borrowed cash that went into an envelope. It never follows the total.
//   entries       [{ id, kind, amountCents, date, envelopeId }], kind 'paid' or 'forgiven'.
//                 A payment's envelopeId is where it came out of, or null if it was paid before using the app.
//   place         'hand' or 'bank', on cash and entries made while Cash and bank is on. cash.js explains it.
//
// Debts and entries keep earlier versions in `edits`. Deleted ones stay, marked `voided`, and can be brought back.
// A deleted debt keeps its entries as they were. They just don't count until it is back.
//
// The debt is the original. Its envelope side is in state.history: type 'borrowed' with groupId = the debt's id, and type 'debt'
// with groupId = the payment's id. Only sync() writes it. A debt by itself never changes an envelope or Left to spend.
// What is left is added up here and never stored.
//
// engine.js and this file use each other's functions. That is safe because neither calls the other while loading.

import { BudgetError, addEntry, change, getEnvelope, newId } from './engine.js';
import { editPlace, placeFor, recordPlace } from './cash.js';
import { isDate } from './dates.js';
import { MAX_CENTS, formatMoney } from './money.js';
import { t } from './text.js';

const say = t.debts.errors;
const fail = (message, links) => { throw Object.assign(new BudgetError(message), links ? { links } : {}); };
const add = (list, key) => list.reduce((sum, x) => sum + x[key], 0);

// ---------- Looking things up ----------

export const getDebt = (state, id) => state.debts.find((d) => d.id === id) ?? fail(say.noDebt);
/** A payment or forgiven amount with its debt: { debt, x }. */
export function getDebtEntry(state, id) {
  for (const debt of state.debts) {
    const x = debt.entries.find((e) => e.id === id);
    if (x) return { debt, x };
  }
  return fail(t.errors.noEntry);
}

/** What a history entry belongs to: { debt } for borrowed cash, { debt, x } for a payment, or null for any other entry. */
export function debtOf(state, entry) {
  if (entry.type === 'borrowed') return { debt: getDebt(state, entry.groupId) };
  return entry.type === 'debt' ? getDebtEntry(state, entry.groupId) : null;
}

/** { paid, forgiven, left }. Together they are always the total. */
export function sumsOf(debt, ignoreId = null) {
  const count = (kind) => add(debt.entries.filter((x) => x.kind === kind && !x.voided && x.id !== ignoreId), 'amountCents');
  const [paid, forgiven] = [count('paid'), count('forgiven')];
  return { paid, forgiven, left: debt.totalCents - paid - forgiven };
}

export const activeDebts = (state) => state.debts.filter((d) => !d.voided);
export const totalIOwe = (state) => activeDebts(state).reduce((sum, d) => sum + sumsOf(d).left, 0);

/** Each payment date with what is still open on it. Everything paid or forgiven covers the oldest date first. */
export function datesOf(debt) {
  const { paid, forgiven } = sumsOf(debt);
  let rest = paid + forgiven;
  return debt.schedule.map(({ date, cents }) => {
    const covered = Math.min(rest, cents);
    rest -= covered;
    return { date, cents, left: cents - covered };
  });
}
/** The part of what is left that has no date, for example after the total was raised. */
export const undated = (debt) => sumsOf(debt).left - add(datesOf(debt), 'left');
export const nextDate = (debt) => datesOf(debt).find((d) => d.left > 0) ?? null;

/** What the form for a payment starts with. It is only a suggestion: nothing counts as paid until it is saved. */
export function suggestPayment(state, debt) {
  const last = debt.entries.findLast((x) => x.kind === 'paid' && !x.voided && x.envelopeId && !getEnvelope(state, x.envelopeId).archived);
  return { amountCents: nextDate(debt)?.left ?? sumsOf(debt).left, envelopeId: last?.envelopeId ?? '' };
}

/** This can't be switched off while something is owed, so no debt disappears from view. */
export function refuseIfIOwe(state) {
  const list = activeDebts(state).map((debt) => ({ debt, left: sumsOf(debt).left })).filter((d) => d.left);
  if (list.length) {
    fail(t.debts.cantTurnOff(list.map(({ debt, left }) => t.debts.leftOn(debt.name, formatMoney(left))).join(t.and)),
      list.map(({ debt }) => ({ to: `debt/${debt.id}`, label: t.debts.openDebt(debt.name) })));
  }
}

// ---------- Changing debts ----------

/** Makes one history entry match what it should be: `side` is { envelopeId, cents, date, place }, or null for none. */
function sync(state, groupId, type, side, at) {
  const entry = state.history.find((x) => x.groupId === groupId && x.type === type);
  if (!side) {
    if (entry && !entry.voided) change(state, entry, { amountCents: 0, voided: true }, at);
  } else if (entry) {
    change(state, entry, { amountCents: side.cents, date: side.date, envelopeId: side.envelopeId, voided: undefined, ...placeFor(state, entry, side.place) }, at);
    delete entry.voided;
  } else addEntry(state, { envelopeId: side.envelopeId, amountCents: side.cents, date: side.date, type, source: 'debt', groupId, place: side.place });
}

function syncDebt(state, debt, at) {
  sync(state, debt.id, 'borrowed', !debt.voided && debt.cash ? { ...debt.cash, date: debt.date } : null, at);
  for (const x of debt.entries) {
    sync(state, x.id, 'debt', !debt.voided && !x.voided && x.envelopeId ? { envelopeId: x.envelopeId, cents: -x.amountCents, date: x.date, place: x.place } : null, at);
  }
}

function checkDebt(state, debt) {
  const { left } = sumsOf(debt);
  if (left < 0) fail(say.pastTotal(debt.name, formatMoney(debt.totalCents - left), formatMoney(debt.totalCents)));
  const planned = add(debt.schedule, 'cents');
  if (planned > debt.totalCents) fail(say.datesPastTotal(formatMoney(planned), formatMoney(debt.totalCents)));
  if (left && !debt.voided && !state.settings.features.owing) fail(say.off);
}

const DEBT = ['name', 'totalCents', 'date', 'schedule', 'cash', 'voided'];
const ENTRY = ['amountCents', 'date', 'envelopeId', 'place', 'voided'];
const snapshot = (x, keys) => structuredClone(Object.fromEntries(keys.filter((k) => x[k] !== undefined).map((k) => [k, x[k]])));

/** Changes a debt or one of its entries and the envelope side, and keeps what it said before in `edits`. */
function changeRecord(state, debt, x, keys, next) {
  const before = snapshot(x, keys);
  const after = { ...before, ...next };
  if (keys.every((k) => JSON.stringify(before[k]) === JSON.stringify(after[k]))) return x;
  const at = new Date().toISOString();
  x.edits = [...(x.edits ?? []), { at, ...before }];
  Object.assign(x, structuredClone(after), { edited: true });
  if (!x.voided) delete x.voided;
  if (!x.place) delete x.place;
  checkDebt(state, debt);
  syncDebt(state, debt, at);
  return x;
}

const undoRecord = (state, debt, x, keys) => {
  const { at, ...was } = x.edits?.at(-1) ?? fail(t.errors.noEarlier);
  return changeRecord(state, debt, x, keys, { voided: undefined, place: undefined, ...was });
};

const needAmount = (cents) => { if (!Number.isSafeInteger(cents) || cents <= 0 || cents > MAX_CENTS) fail(t.errors.positive); };
function needDate(date, today) {
  if (!isDate(date)) fail(t.errors.date);
  if (date > today) fail(t.errors.future);
}
function needEnvelope(state, id, had, message) {
  if (id !== had && !state.envelopes.some((e) => e.id === id && !e.archived)) fail(message);
}

function readDebt(state, { name, totalCents, date, schedule = [], cash = null, today }, before = null) {
  if (!name?.trim()) fail(say.name);
  needAmount(totalCents);
  needDate(date, today);
  if (schedule.some((d) => !isDate(d.date) || !Number.isSafeInteger(d.cents) || d.cents <= 0 || d.cents > MAX_CENTS)) fail(say.dates);
  if (cash) {
    needAmount(cash.cents);
    needEnvelope(state, cash.envelopeId, before?.cash?.envelopeId, say.cashInto);
  }
  return {
    name: name.trim(), totalCents, date,
    schedule: schedule.map(({ date: day, cents }) => ({ date: day, cents })).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)),
    cash: cash && { envelopeId: cash.envelopeId, cents: cash.cents, ...(before?.cash?.place ? { place: before.cash.place } : {}), ...(before?.cash ? editPlace(state, cash.place) : recordPlace(state, cash.place)) },
  };
}

/** Adds a debt. alreadyPaidCents is what was paid before using the app: it changes no envelope. */
export function addDebt(state, { alreadyPaidCents = 0, ...input }) {
  if (!state.settings.features.owing) fail(say.off);
  const at = new Date().toISOString();
  const debt = { id: newId('debt'), ...readDebt(state, input), entries: [], edited: false, createdAt: at };
  if (alreadyPaidCents) {
    if (alreadyPaidCents > debt.totalCents) fail(say.tooMuch(debt.name, formatMoney(debt.totalCents), formatMoney(alreadyPaidCents)));
    debt.entries.push(newEntry('paid', { amountCents: alreadyPaidCents, date: debt.date, envelopeId: null }));
  }
  checkDebt(state, debt);
  state.debts.push(debt);
  syncDebt(state, debt, at);
  return debt;
}

export function editDebt(state, id, input) {
  const debt = usable(getDebt(state, id));
  const next = readDebt(state, input, debt);
  const { left } = sumsOf({ ...debt, totalCents: next.totalCents });
  if (left < 0) fail(say.totalTooLow(formatMoney(next.totalCents - left)));
  return changeRecord(state, debt, debt, DEBT, next);
}

/** Deletes a debt, and takes back its payments and borrowed cash in the envelopes. */
export const voidDebt = (state, id) => { const debt = getDebt(state, id); return changeRecord(state, debt, debt, DEBT, { voided: true }); };
/** Takes back the last change: a deleted debt comes back with everything in it, an edited one returns to what it said before. */
export const undoDebt = (state, id) => { const debt = getDebt(state, id); return undoRecord(state, debt, debt, DEBT); };

// ---------- Payments and forgiven amounts ----------

const usable = (x) => (x.voided ? fail(t.errors.editDeleted) : x);
const newEntry = (kind, fields) => ({ id: newId('debtpart'), kind, ...fields, edited: false, createdAt: new Date().toISOString() });

function readEntry(state, debt, kind, { amountCents, date, envelopeId = null, today, place }, before = null) {
  needDate(date, today);
  const { left } = sumsOf(debt, before?.id);
  const cents = amountCents === null && kind === 'forgiven' ? left : amountCents; // empty means everything left
  if (!left) fail(say.nothingLeft(debt.name));
  needAmount(cents);
  if (cents > left) fail(say.tooMuch(debt.name, formatMoney(left), formatMoney(cents)));
  if (envelopeId !== null) needEnvelope(state, envelopeId, before?.envelopeId, say.source);
  return { amountCents: cents, date, envelopeId: kind === 'paid' ? envelopeId : null, ...(kind !== 'paid' ? {} : before ? editPlace(state, place) : recordPlace(state, place)) };
}

function addTo(state, debtId, kind, input) {
  const debt = usable(getDebt(state, debtId));
  const x = newEntry(kind, readEntry(state, debt, kind, input));
  debt.entries.push(x);
  checkDebt(state, debt);
  syncDebt(state, debt, x.createdAt);
  return x;
}

/** envelopeId null is a payment made before using the app. */
export const payDebt = (state, debtId, input) => addTo(state, debtId, 'paid', input);
/** amountCents null means everything left. No envelope changes. */
export const forgiveDebt = (state, debtId, input) => addTo(state, debtId, 'forgiven', input);

export function editDebtEntry(state, id, input) {
  const { debt, x } = getDebtEntry(state, id);
  usable(debt);
  usable(x);
  return changeRecord(state, debt, x, ENTRY, readEntry(state, debt, x.kind, input, x));
}
export function voidDebtEntry(state, id) {
  const { debt, x } = getDebtEntry(state, id);
  usable(debt);
  return changeRecord(state, debt, x, ENTRY, { voided: true });
}
export function undoDebtEntry(state, id) {
  const { debt, x } = getDebtEntry(state, id);
  usable(debt);
  return undoRecord(state, debt, x, ENTRY);
}

// ---------- The check before every save ----------

/**
 * Throws unless every debt adds up. It works from the raw records and not from the functions above, so a mistake there shows here.
 * The rules: total = paid + forgiven + left with nothing below zero, payment dates never add up to more than the total,
 * and every payment from an envelope and all borrowed cash match exactly one history entry, with none left over.
 */
export function verifyDebts(state) {
  const ok = (test, what) => { if (!test) throw new Error(`debts: ${what}`); };
  const cents = (n) => Number.isSafeInteger(n) && n > 0 && n <= MAX_CENTS;
  const flag = (v) => v === undefined || v === true;
  ok(Array.isArray(state.debts) && typeof state.settings.features.owing === 'boolean', 'list or switch');
  const envelopes = new Set(state.envelopes.map((e) => e.id));
  const ids = new Set();
  const newOne = (id) => { ok(typeof id === 'string' && /^[\w-]{1,80}$/.test(id) && !ids.has(id), 'id'); ids.add(id); };
  const expected = new Map(); // "type id" -> what the envelope side must be, or null when there must be no live one
  for (const debt of state.debts) {
    newOne(debt.id);
    for (const v of [debt, ...(debt.edits ?? [])]) {
      ok(typeof v.name === 'string' && v.name.trim() && cents(v.totalCents) && isDate(v.date) && flag(v.voided), 'debt');
      ok(v.cash === null || (envelopes.has(v.cash?.envelopeId) && cents(v.cash.cents)), 'borrowed cash');
      ok(Array.isArray(v.schedule) && v.schedule.every((d, i, all) => isDate(d?.date) && cents(d.cents) && (!i || all[i - 1].date <= d.date)), 'payment dates');
      ok(v.schedule.reduce((sum, d) => sum + d.cents, 0) <= v.totalCents, 'payment dates past the total');
    }
    expected.set(`borrowed ${debt.id}`, debt.voided || !debt.cash ? null : [debt.cash.envelopeId, debt.cash.cents, debt.date]);
    ok(Array.isArray(debt.entries), 'entries');
    const sum = { paid: 0, forgiven: 0 };
    for (const x of debt.entries) {
      newOne(x.id);
      ok(Object.hasOwn(sum, x.kind), 'kind');
      for (const v of [x, ...(x.edits ?? [])]) {
        ok(cents(v.amountCents) && isDate(v.date) && flag(v.voided), 'entry');
        ok(v.envelopeId === null || (x.kind === 'paid' && envelopes.has(v.envelopeId)), 'where a payment came from');
      }
      if (!x.voided) sum[x.kind] += x.amountCents;
      expected.set(`debt ${x.id}`, debt.voided || x.voided || x.envelopeId === null ? null : [x.envelopeId, -x.amountCents, x.date]);
    }
    const shown = sumsOf(debt);
    ok(shown.left >= 0 && shown.paid === sum.paid && shown.forgiven === sum.forgiven && sum.paid + sum.forgiven + shown.left === debt.totalCents, 'paid, forgiven and left don’t make the total');
    ok(debt.voided || !shown.left || state.settings.features.owing, 'money still owed while this is off');
  }
  const seen = new Set();
  for (const x of state.history) {
    if (!['borrowed', 'debt'].includes(x.type)) { ok(!ids.has(x.groupId), 'a link to the wrong kind of entry'); continue; }
    const key = `${x.type} ${x.groupId}`;
    ok(expected.has(key) && !seen.has(key), 'history without its debt');
    seen.add(key);
    const should = expected.get(key);
    ok(should ? !x.voided && JSON.stringify([x.envelopeId, x.amountCents, x.date]) === JSON.stringify(should) : x.voided && x.amountCents === 0, 'the two sides differ');
  }
  for (const [key, should] of expected) ok(!should || seen.has(key), 'a payment or borrowed cash without its envelope side');
}
