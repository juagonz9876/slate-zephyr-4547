// The rules for "Payoff plans": paying off one purchase by a date, with a calculator, payment dates and payments. No screen or storage code.
// It is separate from "I owe" on purpose. Neither knows about the other.
//
// state.plans     [{ id, name, totalCents, start, months, deadline, target, every, schedule, entries }]
//   deadline      when the plan really ends. It starts as `start` plus `months`, and can be corrected to match a statement.
//   target        when the person wants to be done, never after the deadline
//   every         'weekly', 'biweekly' or 'monthly'
//   schedule      [{ date, cents }], oldest first. It always adds up to exactly the total.
//   entries       [{ id, amountCents, date, envelopeId }], the payments. envelopeId is null if it was paid before using the app.
//                 place is 'hand' or 'bank', only on payments made while Cash and bank is on. cash.js explains it.
//
// Plans and payments keep earlier versions in `edits`. Deleted ones stay, marked `voided`, and can be brought back.
// A deleted plan keeps its payments as they were. They just don't count until it is back.
//
// The plan is the original. Its envelope side is in state.history: type 'plan' with groupId = the payment's id. Only sync() writes it.
// A plan by itself never changes an envelope or Left to spend. What is left is added up here and never stored.
// Interest is never calculated.
//
// engine.js and this file use each other's functions. That is safe because neither calls the other while loading.

import { BudgetError, addEntry, change, getEnvelope, newId } from './engine.js';
import { editPlace, placeFor, recordPlace } from './cash.js';
import { addDays, addMonths, dayIn, fullDate, isDate, monthOf } from './dates.js';
import { MAX_CENTS, formatMoney } from './money.js';
import { t } from './text.js';

const say = t.plans.errors;
const fail = (message, links) => { throw Object.assign(new BudgetError(message), links ? { links } : {}); };
const add = (list, key) => list.reduce((sum, x) => sum + x[key], 0);

export const EVERY = ['weekly', 'biweekly', 'monthly'];
export const LENGTHS = [6, 12, 24];
export const MAX_MONTHS = 120;

// ---------- The calculator ----------

const dayOf = (iso) => Number(iso.slice(8));
/** The day monthly dates aim for: the start's own day if this date only differs from it because its month is short. */
const aim = (start, iso) => (dayIn(monthOf(iso), dayOf(start)) === iso ? dayOf(start) : dayOf(iso));

export const deadlineOf = (start, months) => addMonths(start, months);
/** A number of months before the deadline, on the same day of the month where there is one. */
export const monthsEarly = (start, deadline, count) => addMonths(deadline, -count, aim(start, deadline));

/** One payment date, counted from the first one. */
function dateAt(first, every, day, i) {
  return every === 'monthly' ? addMonths(first, i, day) : addDays(first, i * (every === 'weekly' ? 7 : 14));
}

/** The suggested first payment: one period after the start, or the first regular date from today on for a plan already under way. */
export function firstPayment(start, every, today) {
  for (let i = 1; ; i++) {
    const date = dateAt(start, every, dayOf(start), i);
    if (date >= today) return date;
  }
}

/**
 * The lowest payment that covers `cents` with the payment dates up to and including `target`, rounded up to a cent.
 * The last payment is exactly what remains. Very small amounts can be done before the target.
 */
export function calculate({ cents, start, first, every, target }) {
  if (target < first) fail(say.targetBeforeFirst(fullDate(target), fullDate(first)));
  const day = aim(start, first);
  const dates = [];
  for (let date = first; date <= target; date = dateAt(first, every, day, dates.length)) dates.push(date);
  const each = Math.ceil(cents / dates.length);
  const count = Math.ceil(cents / each);
  const schedule = dates.slice(0, count).map((date, i) => ({ date, cents: i < count - 1 ? each : cents - each * (count - 1) }));
  return { each, count, last: schedule.at(-1).cents, lastDate: schedule.at(-1).date, schedule };
}

// ---------- Looking things up ----------

export const getPlan = (state, id) => state.plans.find((p) => p.id === id) ?? fail(say.noPlan);
/** A payment with its plan: { plan, x }. */
export function getPlanEntry(state, id) {
  for (const plan of state.plans) {
    const x = plan.entries.find((e) => e.id === id);
    if (x) return { plan, x };
  }
  return fail(t.errors.noEntry);
}
/** What a history entry belongs to: { plan, x }, or null if it isn't a plan payment. */
export const planOf = (state, entry) => (entry.type === 'plan' ? getPlanEntry(state, entry.groupId) : null);

/** { paid, left }. Together they are always the total. */
export function planSums(plan, ignoreId = null) {
  const paid = add(plan.entries.filter((x) => !x.voided && x.id !== ignoreId), 'amountCents');
  return { paid, left: plan.totalCents - paid };
}

export const activePlans = (state) => state.plans.filter((p) => !p.voided);
export const totalOnPlans = (state) => activePlans(state).reduce((sum, p) => sum + planSums(p).left, 0);

/** Each payment date with what is still open on it. Everything paid covers the oldest date first. `at` is its place in the schedule. */
export function planDates(plan, today) {
  let rest = planSums(plan).paid;
  return plan.schedule.map(({ date, cents }, at) => {
    const covered = Math.min(rest, cents);
    rest -= covered;
    const left = cents - covered;
    return { at, date, cents, left, status: !left ? 'paid' : date < today ? 'overdue' : date === today ? 'due' : 'upcoming' };
  });
}

/** What needs attention now: { dueCents, overdueCents, overdueCount }. */
export function attention(plan, today) {
  const dates = planDates(plan, today);
  const overdue = dates.filter((d) => d.status === 'overdue');
  return { dueCents: add(dates.filter((d) => d.status === 'due'), 'left'), overdueCents: add(overdue, 'left'), overdueCount: overdue.length };
}

/** What the form for a payment starts with: everything due by today, or else the next payment. Nothing counts as paid until it is saved. */
export function suggestPlanPayment(state, plan, today) {
  const last = plan.entries.findLast((x) => !x.voided && x.envelopeId && !getEnvelope(state, x.envelopeId).archived);
  const { dueCents, overdueCents } = attention(plan, today);
  return { amountCents: dueCents + overdueCents || (planDates(plan, today).find((d) => d.left)?.left ?? 0), envelopeId: last?.envelopeId ?? '' };
}

/** This can't be switched off while money is left on a plan, so none disappears from view. */
export function refuseIfPlans(state) {
  const list = activePlans(state).map((plan) => ({ plan, left: planSums(plan).left })).filter((p) => p.left);
  if (list.length) {
    fail(t.plans.cantTurnOff(list.map(({ plan, left }) => t.plans.leftOn(plan.name, formatMoney(left))).join(t.and)),
      list.map(({ plan }) => ({ to: `plan/${plan.id}`, label: t.plans.openPlan(plan.name) })));
  }
}

// ---------- Changing plans ----------

/** Makes the history entry of one payment match what it should be, or marks it deleted. */
function sync(state, plan, x, at) {
  const entry = state.history.find((e) => e.type === 'plan' && e.groupId === x.id);
  if (plan.voided || x.voided || !x.envelopeId) {
    if (entry && !entry.voided) change(state, entry, { amountCents: 0, voided: true }, at);
  } else if (entry) {
    change(state, entry, { amountCents: -x.amountCents, date: x.date, envelopeId: x.envelopeId, voided: undefined, ...placeFor(state, entry, x.place) }, at);
    delete entry.voided;
  } else addEntry(state, { envelopeId: x.envelopeId, amountCents: -x.amountCents, date: x.date, type: 'plan', source: 'payoff plan', groupId: x.id, place: x.place });
}
const syncPlan = (state, plan, at) => plan.entries.forEach((x) => sync(state, plan, x, at));

function checkPlan(state, plan) {
  const { paid, left } = planSums(plan);
  if (left < 0) fail(say.pastTotal(plan.name, formatMoney(paid), formatMoney(plan.totalCents)));
  if (left && !plan.voided && !state.settings.features.payoff) fail(say.off);
}

const PLAN = ['name', 'totalCents', 'start', 'months', 'deadline', 'target', 'every', 'schedule', 'voided'];
const ENTRY = ['amountCents', 'date', 'envelopeId', 'place', 'voided'];
const snapshot = (x, keys) => structuredClone(Object.fromEntries(keys.filter((k) => x[k] !== undefined).map((k) => [k, x[k]])));

/** Changes a plan or one of its payments and the envelope side, and keeps what it said before in `edits`. */
function changeRecord(state, plan, x, keys, next) {
  const before = snapshot(x, keys);
  const after = { ...before, ...next };
  if (keys.every((k) => JSON.stringify(before[k]) === JSON.stringify(after[k]))) return x;
  const at = new Date().toISOString();
  x.edits = [...(x.edits ?? []), { at, ...before }];
  Object.assign(x, structuredClone(after), { edited: true });
  if (!x.voided) delete x.voided;
  if (!x.place) delete x.place;
  checkPlan(state, plan);
  syncPlan(state, plan, at);
  return x;
}
const undoRecord = (state, plan, x, keys) => {
  const { at, ...was } = x.edits?.at(-1) ?? fail(t.errors.noEarlier);
  return changeRecord(state, plan, x, keys, { voided: undefined, place: undefined, ...was });
};

const usable = (x) => (x.voided ? fail(t.errors.editDeleted) : x);
const needAmount = (cents) => { if (!Number.isSafeInteger(cents) || cents <= 0 || cents > MAX_CENTS) fail(t.errors.positive); };

function readFrame({ start, months, deadline }) {
  if (!isDate(start) || !isDate(deadline)) fail(t.errors.date);
  if (!Number.isInteger(months) || months < 1 || months > MAX_MONTHS) fail(say.months(MAX_MONTHS));
  if (deadline <= start) fail(say.deadline);
  return { start, months, deadline };
}
function needTarget(target, deadline) {
  if (!isDate(target)) fail(t.errors.date);
  if (target > deadline) fail(say.targetPastDeadline(fullDate(target), fullDate(deadline)));
}

/** Rows for what is already paid. Money paid ahead counts from today, so new dates never come before it. */
const paidRows = (plan, today) => planDates(plan, today).filter((d) => d.cents > d.left)
  .map((d) => ({ date: d.date > today ? today : d.date, cents: d.cents - d.left }));

/**
 * What the calculator says for a form, before saving anything: { ...frame, totalCents, every, target, first, cents, plan }.
 * `cents` is what is spread over the dates, and `plan` is the answer from calculate(), or null when nothing is left.
 */
export function workOut({ totalCents, every, target, first, alreadyPaidCents = 0, today, ...rest }, before = null) {
  needAmount(totalCents);
  const frame = readFrame(rest);
  if (!EVERY.includes(every)) fail(say.every);
  const paid = before ? planSums(before).paid : alreadyPaidCents;
  if (!Number.isSafeInteger(paid) || paid < 0) fail(t.errors.positive);
  if (paid > totalCents) fail(say.totalTooLow(formatMoney(paid)));
  if (!isDate(target) || !isDate(first)) fail(t.errors.date);
  if (first < today) fail(say.firstPassed);
  if (target < first) fail(say.targetBeforeFirst(fullDate(target), fullDate(first)));
  needTarget(target, frame.deadline);
  const cents = totalCents - paid;
  return { ...frame, totalCents, every, target, first, cents, plan: cents ? calculate({ cents, start: frame.start, first, every, target }) : null };
}

/** The same amount finished by the deadline, one month early and two months early, where the dates allow it. */
export function compare({ cents, start, deadline, first, every }) {
  return [0, 1, 2].map((early) => ({ early, target: monthsEarly(start, deadline, early) })).filter((x) => cents && x.target >= first)
    .map((x) => ({ ...x, ...calculate({ cents, start, first, every, target: x.target }) }));
}

const needName = (name) => (name?.trim() ? name.trim() : fail(say.name));

/** Adds a plan. alreadyPaidCents is what was paid before using the app: it changes no envelope. */
export function addPlan(state, input) {
  if (!state.settings.features.payoff) fail(say.off);
  const name = needName(input.name);
  const { alreadyPaidCents = 0, today } = input;
  const { start, months, deadline, totalCents, every, target, plan: found } = workOut(input);
  const at = new Date().toISOString();
  const since = start > today ? today : start;
  const plan = {
    id: newId('plan'), name, totalCents, start, months, deadline, target, every,
    schedule: [...(alreadyPaidCents ? [{ date: since, cents: alreadyPaidCents }] : []), ...(found?.schedule ?? [])],
    entries: alreadyPaidCents ? [newEntry({ amountCents: alreadyPaidCents, date: since, envelopeId: null })] : [], edited: false, createdAt: at,
  };
  checkPlan(state, plan);
  state.plans.push(plan);
  return plan;
}

/** With `again`, what is left is spread over new dates. Without it, the payment dates and the target stay as they are. */
export function editPlan(state, id, { again = false, ...input }) {
  const plan = usable(getPlan(state, id));
  const name = needName(input.name);
  if (!again) {
    const frame = readFrame(input);
    needTarget(plan.target, frame.deadline);
    return changeRecord(state, plan, plan, PLAN, { name, ...frame });
  }
  const { start, months, deadline, totalCents, every, target, plan: found } = workOut(input, plan);
  return changeRecord(state, plan, plan, PLAN,
    { name, start, months, deadline, totalCents, every, target, schedule: [...paidRows(plan, input.today), ...(found?.schedule ?? [])] });
}

/** Moves one payment date. If part of it is paid, that part stays where it was. */
export function movePlanDate(state, id, at, date, today) {
  const plan = usable(getPlan(state, id));
  const row = planDates(plan, today)[at];
  if (!row?.left) fail(say.datePaid);
  if (!isDate(date)) fail(t.errors.date);
  if (date === row.date) return plan;
  if (date < today) fail(say.datePassed);
  const paid = row.cents - row.left;
  const schedule = [...plan.schedule.slice(0, at), ...(paid ? [{ date: row.date, cents: paid }] : []), ...plan.schedule.slice(at + 1), { date, cents: row.left }];
  return changeRecord(state, plan, plan, PLAN, { schedule: schedule.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)) });
}

/** Deletes a plan, and takes back its payments in the envelopes. */
export const voidPlan = (state, id) => { const plan = getPlan(state, id); return changeRecord(state, plan, plan, PLAN, { voided: true }); };
/** Takes back the last change: a deleted plan comes back with everything in it, an edited one returns to what it said before. */
export const undoPlan = (state, id) => { const plan = getPlan(state, id); return undoRecord(state, plan, plan, PLAN); };

// ---------- Payments ----------

const newEntry = (fields) => ({ id: newId('planpart'), ...fields, edited: false, createdAt: new Date().toISOString() });

function readPayment(state, plan, { amountCents, date, envelopeId, today, place }, before = null) {
  if (!isDate(date)) fail(t.errors.date);
  if (date > today) fail(t.errors.future);
  const { left } = planSums(plan, before?.id);
  if (!left) fail(say.nothingLeft(plan.name));
  needAmount(amountCents);
  if (amountCents > left) fail(say.tooMuch(plan.name, formatMoney(left), formatMoney(amountCents)));
  if (envelopeId !== null && envelopeId !== before?.envelopeId && !state.envelopes.some((e) => e.id === envelopeId && !e.archived)) fail(say.source);
  return { amountCents, date, envelopeId, ...(before ? editPlace(state, place) : recordPlace(state, place)) };
}

/** envelopeId null is a payment made before using the app. */
export function payPlan(state, planId, input) {
  const plan = usable(getPlan(state, planId));
  const x = newEntry(readPayment(state, plan, input));
  plan.entries.push(x);
  checkPlan(state, plan);
  sync(state, plan, x, x.createdAt);
  return x;
}

export function editPlanEntry(state, id, input) {
  const { plan, x } = getPlanEntry(state, id);
  usable(plan);
  usable(x);
  return changeRecord(state, plan, x, ENTRY, readPayment(state, plan, input, x));
}
export function voidPlanEntry(state, id) {
  const { plan, x } = getPlanEntry(state, id);
  usable(plan);
  return changeRecord(state, plan, x, ENTRY, { voided: true });
}
export function undoPlanEntry(state, id) {
  const { plan, x } = getPlanEntry(state, id);
  usable(plan);
  return undoRecord(state, plan, x, ENTRY);
}

// ---------- The check before every save ----------

/**
 * Throws unless every plan adds up. It works from the raw records and not from the functions above, so a mistake there shows here.
 * The rules: total = paid + left with nothing below zero, payment dates add up to exactly the total, the target is never after the deadline,
 * and every payment from an envelope matches exactly one history entry, with none left over.
 */
export function verifyPlans(state) {
  const ok = (test, what) => { if (!test) throw new Error(`plans: ${what}`); };
  const cents = (n) => Number.isSafeInteger(n) && n > 0 && n <= MAX_CENTS;
  const flag = (v) => v === undefined || v === true;
  ok(Array.isArray(state.plans) && typeof state.settings.features.payoff === 'boolean', 'list or switch');
  const envelopes = new Set(state.envelopes.map((e) => e.id));
  const ids = new Set();
  const newOne = (id) => { ok(typeof id === 'string' && /^[\w-]{1,80}$/.test(id) && !ids.has(id), 'id'); ids.add(id); };
  const expected = new Map(); // payment id -> what the envelope side must be, or null when there must be no live one
  for (const plan of state.plans) {
    newOne(plan.id);
    for (const v of [plan, ...(plan.edits ?? [])]) {
      ok(typeof v.name === 'string' && v.name.trim() && cents(v.totalCents) && flag(v.voided), 'plan');
      ok(isDate(v.start) && isDate(v.deadline) && isDate(v.target) && v.start < v.deadline && v.target <= v.deadline, 'start, target or deadline');
      ok(Number.isInteger(v.months) && v.months >= 1 && v.months <= MAX_MONTHS && EVERY.includes(v.every), 'length or how often');
      ok(Array.isArray(v.schedule) && v.schedule.every((d, i, all) => isDate(d?.date) && cents(d.cents) && (!i || all[i - 1].date <= d.date)), 'payment dates');
      ok(v.schedule.reduce((sum, d) => sum + d.cents, 0) === v.totalCents, 'payment dates don’t make the total');
    }
    ok(Array.isArray(plan.entries), 'payments');
    let paid = 0;
    for (const x of plan.entries) {
      newOne(x.id);
      for (const v of [x, ...(x.edits ?? [])]) {
        ok(cents(v.amountCents) && isDate(v.date) && flag(v.voided) && (v.envelopeId === null || envelopes.has(v.envelopeId)), 'payment');
      }
      if (!x.voided) paid += x.amountCents;
      expected.set(x.id, plan.voided || x.voided || x.envelopeId === null ? null : [x.envelopeId, -x.amountCents, x.date]);
    }
    const shown = planSums(plan);
    ok(shown.left >= 0 && shown.paid === paid && paid + shown.left === plan.totalCents, 'paid and left don’t make the total');
    ok(plan.voided || !shown.left || state.settings.features.payoff, 'money left while this is off');
  }
  const seen = new Set();
  for (const x of state.history) {
    if (x.type !== 'plan') { ok(!ids.has(x.groupId), 'a link to the wrong kind of entry'); continue; }
    ok(expected.has(x.groupId) && !seen.has(x.groupId), 'history without its plan');
    seen.add(x.groupId);
    const should = expected.get(x.groupId);
    ok(should ? !x.voided && JSON.stringify([x.envelopeId, x.amountCents, x.date]) === JSON.stringify(should) : x.voided && x.amountCents === 0, 'the two sides differ');
  }
  for (const [id, should] of expected) ok(!should || seen.has(id), 'a payment without its envelope side');
}
