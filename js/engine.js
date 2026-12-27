// All money rules live here. No screen code and no storage code, so tests can run it in Node.
// Functions change the `state` they are given; the app always passes a copy and then saves it.

import { MAX_CENTS } from './money.js';
import { addDays, dayIn, isDate, isSchedule, monthOf, nextMonth, periodOf, previousMonth } from './dates.js';
import { MAX_DIM, MODES, defaultLook } from './theme.js';
import { refuseIfInterest, refuseIfLent, refuseIfOwed, tabEntryOf, undoTabEntry, verifyTabs, voidTabEntry } from './tabs.js';
import { debtOf, refuseIfIOwe, verifyDebts } from './debts.js';
import { planOf, refuseIfPlans, verifyPlans } from './plans.js';
import {
  CASH_SWITCHES, addChecklist, mirrored, newKept, placeChanged, placeNew, switchCash, tickAgainWith, untickWith, verifyCash,
} from './cash.js';
import { t } from './text.js';

export const SCHEMA_VERSION = 14;

/** A problem the person can fix. The message is shown on screen as is. */
export class BudgetError extends Error {}
/** Saved data that this version can't bring up to date. The saved copy must be left exactly as it is. */
export class UpdateError extends BudgetError {}
const fail = (message) => { throw new BudgetError(message); };

let counter = 0;
export const newId = (prefix) =>
  `${prefix}-${Date.now().toString(36)}-${(counter++).toString(36)}${Math.random().toString(36).slice(2, 8)}`;

const isCents = (n) => Number.isSafeInteger(n) && Math.abs(n) <= MAX_CENTS;

// ---------- Looking things up ----------

export const getEnvelope = (state, id) =>
  state.envelopes.find((e) => e.id === id) ?? fail('That envelope no longer exists.');
export const activeEnvelopes = (state) => state.envelopes.filter((e) => !e.archived);

/** Newest first. Entries on the same date keep the order they were made in. */
export function sortedHistory(state, filter = () => true) {
  return state.history
    .map((entry, i) => ({ entry, i }))
    .filter(({ entry }) => filter(entry))
    .sort((a, b) => (a.entry.date === b.entry.date ? b.i - a.i : a.entry.date < b.entry.date ? 1 : -1))
    .map(({ entry }) => entry);
}

export const balanceOn = (state, envelopeId, date) =>
  state.history.reduce((sum, h) => (h.envelopeId === envelopeId && h.date <= date ? sum + h.amountCents : sum), 0);

// ---------- The one place balances change ----------

export function addEntry(state, { envelopeId, amountCents, date, type, note = '', source, place, parts, ...extra }) {
  const envelope = getEnvelope(state, envelopeId);
  if (!isCents(amountCents)) fail('That amount is not valid.');
  if (!isDate(date)) fail('Pick a valid date.');
  const entry = {
    id: newId('h'), date, envelopeId, amountCents, type, note: note.trim(), source,
    edited: false, createdAt: new Date().toISOString(), ...extra,
  };
  envelope.balanceCents += amountCents;
  state.history.push(entry);
  placeNew(state, entry, place, parts); // cash or bank, only while that is on
  return entry;
}

const needPositive = (cents) => (Number.isSafeInteger(cents) && cents > 0) || fail('Enter an amount above $0.00.');
const notFuture = (date, today) => {
  if (!isDate(date)) fail('Pick a valid date.');
  if (date > today) fail('The date can’t be in the future.');
};

export function deposit(state, { envelopeId, amountCents, date, note = '', today, place }) {
  needPositive(amountCents);
  notFuture(date, today);
  return addEntry(state, { envelopeId, amountCents, date, type: 'deposit', note, source: 'manual', place });
}

export function withdraw(state, { envelopeId, amountCents, date, note = '', today, place }) {
  needPositive(amountCents);
  notFuture(date, today);
  needReason(state, envelopeId, note);
  return addEntry(state, { envelopeId, amountCents: -amountCents, date, type: 'withdrawal', note, source: 'manual', place });
}

/**
 * Adds to several envelopes at once, or takes out of several. Everything is checked before the first entry, so it is all or nothing.
 * Each envelope gets its own ordinary entry. They share a groupId, so they can be undone together.
 */
export function moveSeveral(state, { dir, amounts, date, note = '', today }) {
  const say = t.inOut.errors;
  if (!['in', 'out'].includes(dir)) fail(t.errors.noEntry);
  if (!amounts.length) fail(say.none);
  if (new Set(amounts.map((a) => a.envelopeId)).size !== amounts.length) fail(say.twice);
  notFuture(date, today);
  for (const { envelopeId, amountCents } of amounts) {
    const envelope = getEnvelope(state, envelopeId);
    if (envelope.archived) fail(say.choose);
    if (!isCents(amountCents) || amountCents <= 0) fail(say.box(envelope.name));
    if (dir === 'out') needReason(state, envelopeId, note);
  }
  const group = amounts.length > 1 ? { groupId: newId('batch') } : {};
  return amounts.map(({ envelopeId, amountCents }) => addEntry(state, {
    envelopeId, amountCents: dir === 'in' ? amountCents : -amountCents, date, type: dir === 'in' ? 'deposit' : 'withdrawal', note, source: 'manual', ...group,
  }));
}

/** The entries that were saved together with this one by moveSeveral(), itself included. Empty for any other entry. */
export const batchOf = (state, entry) => (['deposit', 'withdrawal'].includes(entry.type) && entry.groupId
  ? state.history.filter((h) => h.groupId === entry.groupId && h.type === entry.type) : []);

export const QUICK_AMOUNTS = [500, 1000, 2000, 5000, 10000];
export const QUICK_AMOUNTS_MAX = 6;
const quickAmountsValid = (list) => Array.isArray(list) && list.length >= 1 && list.length <= QUICK_AMOUNTS_MAX
  && list.every((c) => isCents(c) && c > 0) && new Set(list).size === list.length;

/** The buttons on "Add or take out money", smallest first. */
export function setQuickAmounts(state, list) {
  if (!list.length) fail(t.inOut.errors.quickNone);
  if (!quickAmountsValid(list)) fail(t.inOut.errors.quick);
  state.settings.quickAmounts = [...list].sort((a, b) => a - b);
}

/** Which envelope a new purchase starts on: the last one used, then the main spending one, then the first. */
export function defaultPurchaseEnvelope(state) {
  const active = activeEnvelopes(state);
  const usable = (id) => active.some((e) => e.id === id);
  const last = state.history.findLast((h) => h.type === 'purchase' && !h.voided && usable(h.envelopeId))?.envelopeId;
  const main = state.settings.spendingEnvelopeId;
  return last ?? (usable(main) ? main : active[0]?.id ?? null);
}

const needActive = (state, id) => activeEnvelopes(state).some((e) => e.id === id) || fail('Choose which envelope it comes out of.');

export function addPurchase(state, { envelopeId = defaultPurchaseEnvelope(state), amountCents, date, note = '', categoryId, today, place }) {
  needPositive(amountCents);
  notFuture(date, today);
  needActive(state, envelopeId);
  if (!note.trim()) fail('Add a short note about what it went toward.');
  if (!state.categories.some((c) => c.id === categoryId)) fail('Pick a category.');
  return addEntry(state, {
    envelopeId, amountCents: -amountCents, date,
    type: 'purchase', note, source: 'spending log', categoryId, place,
  });
}

/** Moves money between two envelopes: one entry out, one in, sharing a groupId. */
export function transfer(state, { fromId, toId, amountCents, date, note = '', today, place }) {
  needPositive(amountCents);
  notFuture(date, today);
  checkMove(state, fromId, toId);
  needReason(state, fromId, note);
  const groupId = newId('move');
  const half = (envelopeId, cents, parts) => addEntry(state, { envelopeId, amountCents: cents, date, type: 'transfer', note, source: 'manual', groupId, place, parts });
  const out = half(fromId, -amountCents);
  const into = half(toId, amountCents, mirrored(out)); // cash arrives as cash, and bank money as bank money
  into.place = out.place;
  if (!into.place) delete into.place;
  state.history.splice(-2, 2, into, out);
  return out;
}

function checkMove(state, fromId, toId) {
  const open = (id) => activeEnvelopes(state).some((e) => e.id === id);
  if (!open(fromId) || !open(toId)) fail('Choose both envelopes.');
  if (fromId === toId) fail('Choose two different envelopes.');
}

function needReason(state, envelopeId, note) {
  const { name, withdrawalNeeds } = getEnvelope(state, envelopeId);
  if (withdrawalNeeds && !note.trim()) fail(`Taking money out of ${name} needs a ${withdrawalNeeds}.`);
}

// ---------- Changing, deleting and bringing back entries ----------
// Every change keeps what the entry said before in `edits`. Deleting keeps the entry in history at $0.00.

const findEntry = (state, id) => state.history.find((h) => h.id === id) ?? fail('That entry no longer exists.');

/** Debt payments and borrowed cash change only through debts.js, and plan payments only through plans.js. */
function refuseLinked(state, entry) {
  if (debtOf(state, entry)) fail(t.debts.errors.together);
  if (planOf(state, entry)) fail(t.plans.errors.together);
}

/** Transfers and leftover moves have two halves that always change together. */
export const isMove = (entry) => entry.type === 'transfer' || entry.type === 'leftover';
const partsOf = (state, entry) => (isMove(entry) ? state.history.filter((h) => h.type === entry.type && h.groupId === entry.groupId) : [entry]);

/** The envelopes and amount of a move, also when it is deleted. */
export function readMove(state, entry) {
  const cents = (h) => (h.voided ? h.edits?.at(-1)?.amountCents ?? 0 : h.amountCents);
  const [out, into] = partsOf(state, entry).sort((a, b) => cents(a) - cents(b));
  if (!into || cents(out) >= 0 || cents(out) + cents(into) !== 0) fail('That move is incomplete, so it can’t be changed.');
  return { out, into, amountCents: cents(into) };
}

/** Changes one entry and the balances with it. Nothing happens if nothing is different. Also used by tabs.js. */
export function change(state, entry, next, at, parts) {
  if (Object.keys(next).every((k) => entry[k] === next[k])) return;
  const before = getEnvelope(state, entry.envelopeId);
  const after = getEnvelope(state, next.envelopeId ?? entry.envelopeId);
  const moves = before !== after || next.amountCents !== entry.amountCents;
  const hidden = moves && [before, after].find((e) => e.archived);
  if (hidden) fail(`Bring ${hidden.name} back in Settings first, so its money stays in view.`);
  const { amountCents, date, note, categoryId, envelopeId, voided, place, hand, bank } = entry;
  entry.edits = [...(entry.edits ?? []), { at, amountCents, date, note, categoryId, envelopeId, ...(voided ? { voided } : {}), ...(hand === undefined ? {} : { place, hand, bank }) }];
  before.balanceCents -= amountCents;
  Object.assign(entry, next, { edited: true });
  after.balanceCents += next.amountCents;
  placeChanged(state, entry, parts);
}

/** Purchases, deposits and withdrawals can move to another envelope. Paychecks and payouts stay in theirs. */
export const canChangeEnvelope = (entry) => ['purchase', 'deposit', 'withdrawal'].includes(entry.type);

export function editEntry(state, entryId, { amountCents, date, note, categoryId, envelopeId, today, place }) {
  const entry = findEntry(state, entryId);
  if (entry.voided) fail('A deleted entry can’t be edited. Bring it back first.');
  if (tabEntryOf(state, entry)) fail(t.errors.together);
  refuseLinked(state, entry);
  if (isMove(entry)) fail('Both halves of a move change together.');
  needPositive(amountCents);
  notFuture(date, today);
  const next = { amountCents: entry.amountCents < 0 ? -amountCents : amountCents, date, note: note.trim(), ...(place ? { place } : {}) };
  if (canChangeEnvelope(entry)) {
    next.envelopeId = envelopeId ?? entry.envelopeId;
    if (next.envelopeId !== entry.envelopeId) needActive(state, next.envelopeId);
  }
  if (entry.type === 'purchase') {
    if (!note.trim()) fail('This entry needs a note.');
    if (!state.categories.some((c) => c.id === categoryId)) fail('Pick a category.');
    next.categoryId = categoryId;
  }
  if (entry.type === 'withdrawal') needReason(state, next.envelopeId, note);
  change(state, entry, next, new Date().toISOString());
  return entry;
}

/** Changes both halves of a transfer or leftover move. A leftover keeps its date, because it belongs to that period. */
export function editMove(state, entryId, { amountCents, date, note, fromId, toId, today, place }) {
  const entry = findEntry(state, entryId);
  if (entry.voided) fail('A deleted move can’t be edited. Bring it back first.');
  const { out, into } = readMove(state, entry);
  needPositive(amountCents);
  if (fromId !== out.envelopeId || toId !== into.envelopeId) checkMove(state, fromId, toId);
  const same = entry.type === 'leftover' ? { date: entry.date, note: entry.note } : { date, note: note.trim() };
  notFuture(same.date, today);
  if (entry.type === 'transfer') needReason(state, fromId, note);
  const at = new Date().toISOString();
  const chosen = place ? { place } : {};
  change(state, out, { ...same, amountCents: -amountCents, envelopeId: fromId, ...chosen }, at);
  change(state, into, { ...same, amountCents, envelopeId: toId, ...chosen }, at, mirrored(out));
  return entry;
}

/** Deletes an entry. It stays in history at $0.00, so the record is honest and it can be brought back. */
export function voidEntry(state, entryId) {
  const entry = findEntry(state, entryId);
  const onTab = tabEntryOf(state, entry);
  if (onTab) { voidTabEntry(state, onTab.id); return entry; }
  refuseLinked(state, entry);
  const at = new Date().toISOString();
  if (!entry.voided) untickWith(state, entry);
  if (!entry.voided) partsOf(state, entry).filter((h) => !h.voided).forEach((h) => change(state, h, { amountCents: 0, voided: true }, at));
  return entry;
}

/** Deletes entries that belong together: one paycheck, or both halves of a move. */
export function voidGroup(state, groupId) {
  state.history.filter((h) => h.groupId === groupId).forEach((h) => voidEntry(state, h.id));
}

/** Takes back the last change to an entry: a deleted one comes back, an edited one returns to what it said before. */
export function undoChange(state, entryId) {
  const entry = findEntry(state, entryId);
  const onTab = tabEntryOf(state, entry);
  if (onTab) { undoTabEntry(state, onTab.id); return entry; }
  refuseLinked(state, entry);
  const parts = partsOf(state, entry);
  const latest = parts.map((h) => h.edits?.at(-1)?.at ?? '').sort().at(-1);
  const changed = parts.filter((h) => (entry.voided ? h.voided : h.edits?.at(-1)?.at === latest));
  const at = new Date().toISOString();
  for (const h of changed) {
    const was = h.edits?.at(-1);
    if (!was || !isCents(was.amountCents) || !isDate(was.date)) fail('There is no earlier version to go back to.');
    change(state, h, {
      amountCents: was.amountCents, date: was.date, note: was.note, envelopeId: was.envelopeId ?? h.envelopeId, voided: was.voided,
      ...(was.categoryId ? { categoryId: was.categoryId } : {}), ...(was.place ? { place: was.place } : {}),
    }, at);
    if (!h.voided) delete h.voided;
    tickAgainWith(state, h);
  }
  return entry;
}

/** True when every envelope still equals the sum of its history, and every tab, debt and plan adds up, and so do cash and bank. Checked before every save. */
export function balancesHold(before, after) {
  const gaps = (state) => {
    const found = new Map(state.envelopes.map((e) => [e.id, e.balanceCents]));
    for (const h of state.history) found.set(h.envelopeId, found.get(h.envelopeId) - h.amountCents);
    return found;
  };
  try { verifyTabs(after); verifyDebts(after); verifyPlans(after); verifyCash(after); } catch (error) { console.error(error); return false; }
  const old = gaps(before);
  return [...gaps(after)].every(([id, gap]) => gap === 0 || gap === old.get(id));
}

/**
 * The protected envelopes that would hold less after a change, for the warning before saving. Empty while the switch is off.
 * Only looks at balances, so every kind of money movement counts, also ones added later.
 */
export function leavingProtected(before, after) {
  if (!hasFeature(before, 'protect')) return [];
  return before.envelopes.filter((e) => e.protected).map((e) => ({ id: e.id, name: e.name, before: e.balanceCents, after: getEnvelope(after, e.id).balanceCents }))
    .filter((e) => e.after < e.before);
}

// ---------- Quick-add buttons ----------

/** Adds a one-tap purchase (no id) or changes one. */
export function saveQuickAdd(state, id, { name, amountCents, envelopeId, categoryId, note = '' }) {
  if (!name.trim()) fail('Give the button a name.');
  needPositive(amountCents);
  needActive(state, envelopeId);
  if (!state.categories.some((c) => c.id === categoryId)) fail('Pick a category.');
  const item = id ? findQuickAdd(state, id) : { id: newId('quick') };
  Object.assign(item, { name: name.trim(), amountCents, envelopeId, categoryId, note: note.trim() });
  if (!id) state.quickAdds.push(item);
  return item;
}

export const findQuickAdd = (state, id) => state.quickAdds.find((q) => q.id === id) ?? fail('That button no longer exists.');
/** Buttons whose envelope is archived wait in Settings until another one is chosen. */
export const readyQuickAdds = (state) => state.quickAdds.filter((q) => !getEnvelope(state, q.envelopeId).archived);

export function deleteQuickAdd(state, id) {
  state.quickAdds = state.quickAdds.filter((q) => q.id !== id);
}

export function moveQuickAdd(state, id, direction) {
  const list = state.quickAdds;
  const from = list.findIndex((q) => q.id === id);
  const to = from + direction;
  if (from >= 0 && list[to]) [list[from], list[to]] = [list[to], list[from]];
}

export function quickPurchase(state, id, today) {
  const { name, note, amountCents, envelopeId, categoryId } = findQuickAdd(state, id);
  return addPurchase(state, { envelopeId, amountCents, categoryId, note: note || name, date: today, today });
}

// ---------- Left to spend, and "Can I afford this?" ----------

/**
 * What the envelopes chosen for "Left to spend" hold. With none chosen, it uses the main spending envelope.
 * Only those settings decide. Whether the money is cash or in the bank never does.
 */
export function leftToSpend(state) {
  const active = activeEnvelopes(state);
  const main = state.settings.spendingEnvelopeId;
  const chosen = active.filter((e) => e.countsTowardSpendable);
  const envelopes = chosen.length ? chosen : active.filter((e) => e.id === main);
  return { envelopes, cents: envelopes.reduce((sum, e) => sum + e.balanceCents, 0) };
}

export function setCounted(state, ids) {
  if (!ids.length) fail('Choose at least one envelope.');
  activeEnvelopes(state).forEach((e) => { e.countsTowardSpendable = ids.includes(e.id); });
}

/** Only looks; never changes anything. `others` have enough, starting with the ones meant for spending. */
export function canAfford(state, envelopeId, cents) {
  const afterCents = getEnvelope(state, envelopeId).balanceCents - cents;
  const others = activeEnvelopes(state).filter((e) => e.id !== envelopeId && e.balanceCents >= cents)
    .sort((a, b) => b.countsTowardSpendable - a.countsTowardSpendable || b.balanceCents - a.balanceCents);
  return { afterCents, enough: afterCents >= 0, others };
}

// ---------- Payday ----------

/**
 * Works out where a paycheck goes without saving anything.
 * Order: fixed amounts, then amounts asked for each week, then everything left over.
 *
 * askCents:  { envelopeId: cents } for envelopes whose rule is "ask me each payday"
 * shortIds:  envelopes chosen to get less when the check is too small, in the order chosen
 */
export function previewPayday(state, { payCents, date, askCents = {}, shortIds = [] }) {
  needPositive(payCents);
  if (!isDate(date)) fail('Pick a valid date.');
  const envelopes = activeEnvelopes(state);
  const added = {};
  const steps = [];

  for (const env of envelopes.filter((e) => e.rule?.type === 'fixed')) {
    const wanted = env.rule.amountCents;
    let own = wanted;
    if (env.rule.capAtTarget && env.targetCents != null) {
      // A late-entered check looks at the balance on its own date too, so a pool that was
      // already full that day still counts as full after a payout.
      const have = Math.max(env.balanceCents, balanceOn(state, env.id, date)) + (added[env.id] ?? 0);
      own = Math.min(wanted, Math.max(0, env.targetCents - have));
    }
    const over = wanted - own;
    const overflowTo = envelopes.find((e) => e.id === env.rule.overflowToId);
    const parts = [];
    if (own > 0) parts.push({ envelopeId: env.id, amountCents: own, note: 'Payday' });
    if (over > 0 && overflowTo) {
      parts.push({ envelopeId: overflowTo.id, amountCents: over, note: `Payday, ${env.name} is full` });
    }
    parts.forEach((p) => { added[p.envelopeId] = (added[p.envelopeId] ?? 0) + p.amountCents; });
    steps.push({ envelopeId: env.id, parts });
  }
  for (const env of envelopes.filter((e) => e.rule?.type === 'ask')) {
    const amountCents = askCents[env.id] ?? 0;
    if (!isCents(amountCents) || amountCents < 0) fail(`Enter a valid amount for ${env.name}.`);
    steps.push({
      envelopeId: env.id,
      parts: amountCents ? [{ envelopeId: env.id, amountCents, note: 'Payday, amount I chose' }] : [],
    });
  }

  const total = (step) => step.parts.reduce((sum, p) => sum + p.amountCents, 0);
  const wantedCents = steps.reduce((sum, s) => sum + total(s), 0);
  let shortfallCents = Math.max(0, wantedCents - payCents);
  for (const id of shortIds) {
    const step = steps.find((s) => s.envelopeId === id);
    for (const part of step ? [...step.parts].reverse() : []) {
      const cut = Math.min(shortfallCents, part.amountCents);
      if (!cut) continue;
      part.amountCents -= cut;
      part.cutCents = cut;
      shortfallCents -= cut;
    }
  }

  const lines = steps.flatMap((s) => s.parts);
  const choices = steps.map((s) => ({ envelopeId: s.envelopeId, amountCents: total(s) })).filter((c) => c.amountCents);
  const leftoverCents = Math.max(0, payCents - lines.reduce((sum, l) => sum + l.amountCents, 0));
  const catchAll = envelopes.find((e) => e.rule?.type === 'remainder');
  if (leftoverCents && catchAll) {
    lines.push({ envelopeId: catchAll.id, amountCents: leftoverCents, note: 'Payday, everything left' });
  }
  return {
    lines, choices, wantedCents, shortfallCents,
    availableCents: payCents - steps.filter((s) => getEnvelope(state, s.envelopeId).rule.type === 'fixed')
      .reduce((sum, s) => sum + total(s), 0),
    unassignedCents: catchAll ? 0 : leftoverCents,
  };
}

export function savePayday(state, input) {
  notFuture(input.date, input.today);
  const plan = previewPayday(state, input);
  if (plan.shortfallCents) fail('This check is too small for every rule. Choose which envelope gets less.');
  if (plan.unassignedCents) fail('No envelope is set to receive what’s left over. Choose one in Settings.');
  const lines = plan.lines.filter((l) => l.amountCents > 0);
  if (lines.reduce((sum, l) => sum + l.amountCents, 0) !== input.payCents) {
    throw new Error('Payday split does not add up to the paycheck');
  }
  const groupId = newId('pay');
  addChecklist(state, groupId);
  return lines.map(({ envelopeId, amountCents, note }) =>
    addEntry(state, { envelopeId, amountCents, date: input.date, type: 'payday', note, source: 'payday', groupId }));
}

/** Saved paychecks, newest first, rebuilt from history. */
export function listPaydays(state) {
  const groups = new Map();
  for (const h of sortedHistory(state, (e) => e.type === 'payday' && e.groupId)) {
    if (!groups.has(h.groupId)) groups.set(h.groupId, { groupId: h.groupId, date: h.date, entries: [] });
    groups.get(h.groupId).entries.push(h);
  }
  return [...groups.values()].map((g) => ({
    ...g,
    totalCents: g.entries.reduce((sum, e) => sum + e.amountCents, 0),
    voided: g.entries.every((e) => e.voided),
  }));
}

// ---------- Recurring payouts (rent, a subscription, anything monthly) ----------

export const nextPayoutDate = (payout) => dayIn(nextMonth(payout.lastAppliedMonth), payout.dayOfMonth);

/** A payout waits, without piling up, while its envelope is archived. */
export const payoutIsPaused = (state, payout) => getEnvelope(state, payout.envelopeId).archived;

/** Posts every payout that has come due, oldest first, dated the day it was due. Safe to run at any time. */
export function runScheduledPayouts(state, today) {
  if (!state.settings.features.payouts) return [];
  const due = [];
  for (const payout of state.scheduledPayouts.filter((p) => !payoutIsPaused(state, p))) {
    for (let date = nextPayoutDate(payout); date <= today; date = nextPayoutDate(payout)) {
      payout.lastAppliedMonth = monthOf(date);
      if (payout.amountCents > 0) due.push({ payout, date }); // $0.00 means it is not set up yet
    }
  }
  due.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return due.map(({ payout, date }) => {
    const before = getEnvelope(state, payout.envelopeId).balanceCents;
    return addEntry(state, {
      envelopeId: payout.envelopeId, amountCents: -payout.amountCents, date,
      type: 'payout', note: payout.name, source: 'automatic', payoutId: payout.id,
      shortfallCents: Math.max(0, payout.amountCents - Math.max(0, before)),
    });
  });
}

/** Makes the next payout fall after today, so nothing is charged for days already gone. */
function startAfterToday(payout, today) {
  if (nextPayoutDate(payout) <= today) payout.lastAppliedMonth = monthOf(today);
}

/** Adds a payout (no id) or changes one. */
export function savePayout(state, id, { name, amountCents, dayOfMonth, envelopeId }, today) {
  if (!name.trim()) fail('Give the payout a name.');
  if (!isCents(amountCents) || amountCents < 0) fail('That amount is not valid.');
  if (!Number.isInteger(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 31) fail('Pick a day from 1 to 31.');
  if (!activeEnvelopes(state).some((e) => e.id === envelopeId)) fail('Choose which envelope it comes out of.');
  const payout = id
    ? state.scheduledPayouts.find((p) => p.id === id) ?? fail('That payout no longer exists.')
    : { id: newId('payout'), lastAppliedMonth: previousMonth(monthOf(today)) };
  Object.assign(payout, { name: name.trim(), amountCents, dayOfMonth, envelopeId });
  startAfterToday(payout, today);
  if (!id) state.scheduledPayouts.push(payout);
  return payout;
}

/** Stops a payout. What it already took out stays in history. */
export function deletePayout(state, id) {
  state.scheduledPayouts = state.scheduledPayouts.filter((p) => p.id !== id);
}

// ---------- Optional features ----------

/** The cushion feature is simply an envelope marked `cushion`: on while it is active, off while archived. */
export const hasFeature = (state, name) => (name === 'cushion'
  ? activeEnvelopes(state).some((e) => e.cushion)
  : state.settings.features[name]);

export function setFeature(state, name, on, today) {
  if (name === 'lending' && !on) refuseIfOwed(state, today);
  if (name === 'owing' && !on) refuseIfIOwe(state);
  if (name === 'payoff' && !on) refuseIfPlans(state);
  if (['lending', 'interest'].includes(name) && !on) refuseIfInterest(state, today);
  if (CASH_SWITCHES.includes(name)) { switchCash(state, name, on, today); return; }
  if (name !== 'cushion') {
    const { features } = state.settings;
    features[name] = on;
    if (name === 'payday' && !on) features.checklist = false; // it needs paychecks
    if (name === 'weekly' && !on) features.reset = false; // leftovers need budget periods
    if (name === 'lending' && !on) features.statements = features.interest = false; // both need tabs
    if (['statements', 'interest'].includes(name) && on) features.lending = true;
    if (name === 'reset' && on) {
      features.weekly = true;
      startReset(state, today);
    }
    if (name === 'payouts' && on) state.scheduledPayouts.forEach((p) => startAfterToday(p, today));
    return;
  }
  const cushion = state.envelopes.find((e) => e.cushion);
  if (!on) state.envelopes.filter((e) => e.cushion && !e.archived).forEach((e) => archiveEnvelope(state, e.id));
  else if (cushion) unarchiveEnvelope(state, cushion.id);
  else state.envelopes.push({ ...newCushion(), ...newKept(state) });
}

export const newCushion = () => ({
  id: newId('env'), name: 'Money Cushion', icon: '🛟', color: '#b48cff', targetCents: null, countsTowardSpendable: false,
  withdrawalNeeds: 'reason', rule: { type: 'ask' }, cushion: true, balanceCents: 0, archived: false,
});

// ---------- Budget periods and leftover money ----------
// When a budget period ends, the app offers to move what is left in the main spending envelope. It never moves money by itself.
// settings.reset.to is where: an envelope id, 'ask' (choose each time) or 'leave' (don't offer).

/** The budget period containing a date: a week, two weeks, half a month or a month, matching the pay schedule. */
export const budgetPeriod = (state, date) => periodOf(state.settings.paySchedule, state.settings.weekStartsOn, date);
const periodStart = (state, today) => budgetPeriod(state, today).start;

/** Counts periods from now on, so turning this on or changing dates never sweeps an earlier period. */
export function startReset(state, today) {
  state.settings.reset.handledWeek = periodStart(state, today);
}

export function setWeekStart(state, day, today) {
  state.settings.weekStartsOn = day;
  startReset(state, today);
}

export function setReset(state, { mode, amountCents }) {
  if (mode === 'fixed') needPositive(amountCents);
  Object.assign(state.settings.reset, { mode, amountCents: mode === 'fixed' ? amountCents : 0 });
}

export function setLeftoverTo(state, to, today) {
  const { reset } = state.settings;
  if (!['ask', 'leave'].includes(to) && !activeEnvelopes(state).some((e) => e.id === to)) fail('That envelope no longer exists.');
  if (reset.to === 'leave' && to !== 'leave') startReset(state, today);
  reset.to = to;
}

/** Envelopes leftover money can go to. */
export const leftoverChoices = (state) => activeEnvelopes(state).filter((e) => e.id !== state.settings.spendingEnvelopeId);

/**
 * The finished period waiting for an answer, or null. Several missed periods count as one.
 * fromId is null without a main spending envelope. toId is null until someone chooses. Either way nothing moves.
 * latePayCents is pay that arrived in the period's last days, which may be meant for the next one.
 */
export function pendingLeftover(state, today) {
  const { reset, spendingEnvelopeId: fromId } = state.settings;
  const current = periodStart(state, today);
  if (!hasFeature(state, 'reset') || reset.to === 'leave' || current <= reset.handledWeek) return null;
  const period = budgetPeriod(state, addDays(current, -1));
  const { end } = period;
  // Money that arrived after the period ended, such as a new paycheck, is not leftover.
  const leftoverCents = fromId ? Math.max(0, Math.min(balanceOn(state, fromId, end), getEnvelope(state, fromId).balanceCents)) : 0;
  const latePayCents = state.history.reduce((sum, h) => (h.type === 'payday' && h.envelopeId === fromId
    && h.date > addDays(end, -4) && h.date <= end ? sum + h.amountCents : sum), 0);
  return {
    period,
    fromId,
    toId: leftoverChoices(state).find((e) => e.id === reset.to)?.id ?? null,
    leftoverCents,
    latePayCents: Math.min(latePayCents, leftoverCents),
    suggestedCents: reset.mode === 'fixed' ? Math.min(reset.amountCents, leftoverCents) : leftoverCents,
  };
}

/** Answers the finished period. 0 leaves the money where it is. */
export function settleLeftover(state, amountCents, today, chosenId = null) {
  const pending = pendingLeftover(state, today) ?? fail('That is already taken care of.');
  const toId = chosenId || pending.toId;
  if (!isCents(amountCents) || amountCents < 0) fail('That amount is not valid.');
  if (amountCents > pending.leftoverCents) fail('That is more than what was left over.');
  if (amountCents && !leftoverChoices(state).some((e) => e.id === toId)) fail('Choose which envelope it goes to.');
  startReset(state, today);
  if (!amountCents) return null;
  const groupId = newId('week');
  const move = (envelopeId, cents, out) => addEntry(state, {
    envelopeId, amountCents: cents, date: pending.period.end, type: 'leftover', note: 'Weekly leftover', source: 'weekly reset', groupId,
    place: out?.place, parts: out && mirrored(out),
  });
  move(toId, amountCents, move(pending.fromId, -amountCents));
  return groupId;
}

/** The last period's move, if there was one, so it can be undone easily. */
export const lastLeftover = (state, today) => state.history.find((h) => h.type === 'leftover' && !h.voided
  && h.amountCents > 0 && h.date === addDays(periodStart(state, today), -1)) ?? null;

export function checkSchedule(schedule) {
  if (isSchedule(schedule)) return;
  fail(schedule.frequency === 'biweekly' ? 'Pick a date to count the two weeks from.' : 'Pick days from 1 to 31. Twice a month needs two different days.');
}

export function setPaySchedule(state, schedule, today) {
  checkSchedule(schedule);
  if (JSON.stringify(schedule) === JSON.stringify(state.settings.paySchedule)) return; // keeps a waiting question
  state.settings.paySchedule = schedule;
  startReset(state, today);
}

// ---------- Spending summary ----------

export function findPurchases(state, { period = null, categoryId = '', envelopeId = '' } = {}) {
  return sortedHistory(state, (h) => h.type === 'purchase'
    && (!period || (h.date >= period.start && h.date <= period.end))
    && (!envelopeId || h.envelopeId === envelopeId)
    && (!categoryId || h.categoryId === categoryId));
}

export function summarize(state, purchases) {
  const totals = new Map();
  for (const p of purchases) totals.set(p.categoryId, (totals.get(p.categoryId) ?? 0) - p.amountCents);
  const byCategory = [...totals]
    .filter(([, cents]) => cents)
    .map(([id, cents]) => ({ category: state.categories.find((c) => c.id === id), cents }))
    .sort((a, b) => b.cents - a.cents);
  return { totalCents: byCategory.reduce((sum, c) => sum + c.cents, 0), byCategory };
}

// ---------- Settings ----------

const COLOR = /^#[0-9a-f]{6}$/i;

const lookIsValid = (a) => typeof a?.theme === 'string' && Object.hasOwn(MODES, a.mode)
  && [a.background, a.accent].every((c) => c === null || (typeof c === 'string' && COLOR.test(c)))
  && typeof a.photo === 'boolean' && typeof a.backupPhoto === 'boolean'
  && Number.isInteger(a.dim) && a.dim >= 0 && a.dim <= MAX_DIM;

/** Changes how the app looks. Money is never touched. */
export function setLook(state, changes) {
  const next = { ...state.settings.appearance, ...changes };
  if (!lookIsValid(next)) fail('That look is not available.');
  state.settings.appearance = next;
}

function checkEnvelope(state, env) {
  if (!env.name.trim()) fail('Give the envelope a name.');
  if (!COLOR.test(env.color)) fail('Pick a color.');
  if (!env.icon.trim()) fail('Pick an icon.');
  if (env.targetCents !== null && !(isCents(env.targetCents) && env.targetCents > 0)) fail('The target must be above $0.00.');
  const { rule } = env;
  if (!rule) return;
  if (rule.type === 'fixed') {
    if (!isCents(rule.amountCents) || rule.amountCents < 0) fail('Enter the amount to add each payday.');
    if (rule.capAtTarget && env.targetCents === null) fail('Set a target before stopping at it.');
    if (rule.overflowToId === env.id) fail('Extra money has to go to a different envelope.');
  }
  if (rule.type === 'remainder') {
    const other = activeEnvelopes(state).find((e) => e.id !== env.id && e.rule?.type === 'remainder');
    if (other) fail(`${other.name} already gets everything left over. Change its payday rule first.`);
  }
}

const ENVELOPE_FIELDS = ['name', 'color', 'icon', 'targetCents', 'countsTowardSpendable', 'withdrawalNeeds', 'rule'];

/** Adds an envelope (no id) or changes one. Past history is never touched. */
export function saveEnvelope(state, id, fields) {
  const env = id ? getEnvelope(state, id) : { id: newId('env'), balanceCents: 0, archived: false };
  const next = { ...env };
  ENVELOPE_FIELDS.forEach((k) => { next[k] = fields[k]; });
  if (fields.kept === 'hand') next.kept = 'hand';
  else if (!id && !fields.kept) Object.assign(next, newKept(state));
  next.name = next.name.trim();
  checkEnvelope(state, next);
  Object.assign(env, next);
  if (fields.kept === 'bank') delete env.kept;
  if (fields.protected) env.protected = true;
  else if (fields.protected === false) delete env.protected; // left out while the switch is off, so the mark is kept
  if (!id) state.envelopes.push(env);
  return env;
}

export function moveEnvelope(state, id, direction) {
  const active = activeEnvelopes(state);
  const from = active.findIndex((e) => e.id === id);
  const other = active[from + direction];
  if (from < 0 || !other) return;
  const a = state.envelopes.indexOf(active[from]);
  const b = state.envelopes.indexOf(other);
  [state.envelopes[a], state.envelopes[b]] = [state.envelopes[b], state.envelopes[a]];
}

export function archiveEnvelope(state, id) {
  const env = getEnvelope(state, id);
  refuseIfLent(state, env);
  if (env.balanceCents !== 0) fail('Bring the balance to $0.00 before archiving, so no money disappears from view.');
  if (state.settings.spendingEnvelopeId === id) fail('This is your main spending envelope. Choose another one in Settings first.');
  const { payday, payouts } = state.settings.features;
  if (payday && env.rule?.type === 'remainder') fail('This envelope gets everything left over on payday. Change its payday rule first.');
  if (payouts && state.scheduledPayouts.some((p) => p.envelopeId === id)) fail('A recurring payout comes out of this envelope. Move or delete the payout first.');
  const feeder = payday && activeEnvelopes(state).find((e) => e.rule?.overflowToId === id);
  if (feeder) fail(`${feeder.name} sends its extra money here. Change its payday rule first.`);
  env.archived = true;
}

export function unarchiveEnvelope(state, id) {
  const env = getEnvelope(state, id);
  const taken = env.rule?.type === 'remainder' && activeEnvelopes(state).some((e) => e.rule?.type === 'remainder');
  if (taken && !state.settings.features.payday) env.rule = null;
  checkEnvelope(state, env);
  env.archived = false;
}

/** Clears balances, history, tabs, debts, plans and cash moves. Envelopes, rules and categories stay as they are set up. */
export function resetToEmpty(state, today) {
  state.history = [];
  state.people = [];
  state.tabEntries = [];
  state.debts = [];
  state.plans = [];
  state.cash.moves = [];
  state.cash.checklists = [];
  state.envelopes.forEach((e) => { e.balanceCents = 0; });
  state.scheduledPayouts.forEach((p) => startAfterToday(p, today));
  state.isSample = false;
  startReset(state, today);
  state.settings.lastBackupAt = null;
}

// ---------- Lock and backup settings ----------

/** 'now' locks on leaving the app. 'old' is how versions before 1.5 worked, kept for people who had them. The rest are minutes. */
export const LOCK_AFTER = ['now', 'old', 5, 60, 1440];
const everyIsValid = (days) => days === null || (Number.isInteger(days) && days >= 1 && days <= 365);

export function setLockAfter(state, value) {
  if (!LOCK_AFTER.includes(value)) fail('That choice is not available.');
  state.settings.lockAfter = value;
}

export function setBackupEvery(state, days) {
  if (!everyIsValid(days)) fail('That choice is not available.');
  state.settings.backupEvery = days;
}

export function backedUp(state, today) {
  Object.assign(state.settings, { lastBackupAt: today, passcodeChanged: false });
}

/** Why a backup is due: 'never', 'changed' (the passcode) or 'old'. Null when there is nothing to remind about. */
export function backupDue(state, today) {
  const { backupEvery, lastBackupAt, passcodeChanged } = state.settings;
  if (!backupEvery || state.isSample || !(state.history.length || state.debts.length || state.plans.length)) return null;
  if (!lastBackupAt) return 'never';
  if (passcodeChanged) return 'changed';
  return today > addDays(lastBackupAt, backupEvery) ? 'old' : null;
}

// ---------- Reading saved data ----------

/**
 * Opens the data saved on this device, updating it if an older version saved it.
 * It works on a copy and checks that no money, history or setup changed. Any problem throws UpdateError and nothing is saved.
 */
export function openSaved(text) {
  let saved;
  try {
    saved = JSON.parse(text);
    if (saved.schemaVersion === SCHEMA_VERSION) return saved;
    if (saved.schemaVersion > SCHEMA_VERSION) throw new BudgetError('Your data was saved by a newer version of the app. Close the app fully and open it again to get the newest version.');
    const next = upgrade(structuredClone(saved));
    checkState(next);
    const facts = (s) => JSON.stringify([s.history, s.categories, s.scheduledPayouts, s.isSample, s.settings.spendingEnvelopeId, s.people ?? [], s.tabEntries ?? [], s.debts ?? [], s.plans ?? [],
      s.envelopes.map(({ cushion, ...rest }) => rest)]);
    if (facts(next) !== facts(saved)) throw new Error('the update changed the budget');
    return next;
  } catch (error) {
    if (!(error instanceof BudgetError)) console.error(error);
    throw new UpdateError(error instanceof BudgetError ? error.message : 'This version of the app couldn’t update your saved data.');
  }
}

/** Turns decrypted text back into data and refuses anything damaged, so it can't replace good data. */
export function readState(text) {
  let s;
  try { s = JSON.parse(text); } catch { fail('That backup is damaged and was not loaded.'); }
  try { s = upgrade(s); checkState(s); } catch (e) {
    if (e instanceof BudgetError) throw e;
    fail(`That backup is damaged and was not loaded (${e.message}).`);
  }
  return s;
}

/** Brings data saved by an older version up to date. Amounts and history are not touched. */
export function upgrade(s) {
  if (s?.schemaVersion > SCHEMA_VERSION) fail('This data came from a newer version of the app. Update the app first.');
  if (s?.schemaVersion === 1) s = from1to2(s);
  if (s?.schemaVersion === 2) s = from2to3(s);
  if (s?.schemaVersion === 3) s = from3to4(s);
  if (s?.schemaVersion === 4) s = from4to5(s);
  if (s?.schemaVersion === 5) s = { ...s, schemaVersion: 6, quickAdds: [] }; // version 6 added quick-add buttons and transfers
  if (s?.schemaVersion === 6) s = from6to7(s);
  if (s?.schemaVersion === 7) s = from7to8(s);
  if (s?.schemaVersion === 8) s = from8to9(s);
  if (s?.schemaVersion === 9) s = from9to10(s);
  if (s?.schemaVersion === 10) s = from10to11(s);
  if (s?.schemaVersion === 11) s = from11to12(s);
  if (s?.schemaVersion === 12) s = from12to13(s);
  if (s?.schemaVersion === 13) s = from13to14(s);
  return s;
}

function from1to2(s) {
  const { paydayWeekday, ...settings } = s.settings;
  return {
    ...s,
    schemaVersion: 2,
    // Version 1 had one fixed set of envelopes, so its cushion can be recognized by id.
    envelopes: s.envelopes.map((e) => (e.id === 'env-cushion' ? { ...e, cushion: true } : e)),
    settings: {
      ...settings,
      features: { payday: true, payouts: true, weekly: true },
      paySchedule: { frequency: 'weekly', weekday: paydayWeekday },
    },
  };
}

/** Version 3 added the weekly reset. It starts switched off, so an update never changes how someone's budget works. */
function from2to3(s) {
  return {
    ...s,
    schemaVersion: 3,
    settings: {
      ...s.settings,
      features: { ...s.settings.features, reset: false },
      reset: { mode: 'all', amountCents: 0, handledWeek: '2000-01-01' }, // set properly when it is turned on
    },
  };
}

/** Version 4 added a choice of where leftovers go, and appearance. Leftovers that went to the cushion still do. */
function from3to4(s) {
  const { settings } = s;
  const cushion = s.envelopes.find((e) => e.cushion && !e.archived && e.id !== settings.spendingEnvelopeId);
  return {
    ...s,
    schemaVersion: 4,
    settings: {
      ...settings,
      reset: { ...settings.reset, to: (settings.features.reset && cushion?.id) || 'ask' },
      appearance: defaultLook(),
    },
  };
}

/** Version 5 added lock and backup choices. The lock keeps working the way it did. */
function from4to5(s) {
  return { ...s, schemaVersion: 5, settings: { ...s.settings, lastBackupAt: s.settings.lastBackupAt ?? null, lockAfter: 'old', backupEvery: 7, passcodeChanged: false } };
}

/** Version 7 added tabs and lending. They start switched off and empty. */
function from6to7(s) {
  if ('people' in s || 'tabEntries' in s) throw new Error('version 6 data can’t have tabs'); // never overwrite something unexpected
  return { ...s, schemaVersion: 7, people: [], tabEntries: [], settings: { ...s.settings, features: { ...s.settings.features, lending: false } } };
}

/** Version 8 added statements, switched off, and people can have agreed terms. Nobody has any yet, so people stay as they are. */
function from7to8(s) {
  if ('statements' in s.settings.features || s.people.some((p) => 'terms' in p)) throw new Error('version 7 data can’t have statements'); // never overwrite something unexpected
  return { ...s, schemaVersion: 8, settings: { ...s.settings, features: { ...s.settings.features, statements: false } } };
}

/** Version 9 added interest, switched off. Tabs without a rate have no interest, so people and entries stay as they are. */
function from8to9(s) {
  if ('interest' in s.settings.features || [...s.people, ...s.tabEntries].some((x) => 'interest' in x)) throw new Error('version 8 data can’t have interest'); // never overwrite something unexpected
  return { ...s, schemaVersion: 9, settings: { ...s.settings, features: { ...s.settings.features, interest: false } } };
}

/** Version 10 added "I owe": one empty list, and a switch that is off. Nothing else changes. */
function from9to10(s) {
  if ('debts' in s || 'owing' in s.settings.features) throw new Error('version 9 data can’t have debts'); // never overwrite something unexpected
  return { ...s, schemaVersion: 10, debts: [], settings: { ...s.settings, features: { ...s.settings.features, owing: false } } };
}

/** Version 11 added "Payoff plans": one empty list, and a switch that is off. Nothing else changes. */
function from10to11(s) {
  if ('plans' in s || 'payoff' in s.settings.features) throw new Error('version 10 data can’t have plans'); // never overwrite something unexpected
  return { ...s, schemaVersion: 11, plans: [], settings: { ...s.settings, features: { ...s.settings.features, payoff: false } } };
}

/** Version 12 added "Cash and bank", the payday checklist and "Total money": one empty record, and three switches that are off. Nothing else changes. */
function from11to12(s) {
  if ('cash' in s || CASH_SWITCHES.some((f) => f in s.settings.features)) throw new Error('version 11 data can’t have cash and bank'); // never overwrite something unexpected
  return {
    ...s, schemaVersion: 12, cash: { start: 'bank', moves: [], checklists: [] },
    settings: { ...s.settings, features: { ...s.settings.features, cash: false, checklist: false, totals: false } },
  };
}

/** Version 13 added protected envelopes: one switch that is off. No envelope is marked yet, so envelopes stay as they are. */
function from12to13(s) {
  if ('protect' in s.settings.features || s.envelopes.some((e) => 'protected' in e)) throw new Error('version 12 data can’t have protected envelopes'); // never overwrite something unexpected
  return { ...s, schemaVersion: 13, settings: { ...s.settings, features: { ...s.settings.features, protect: false } } };
}

/** Version 14 added "Add or take out money": one switch that is off, and its quick amounts. Nothing else changes. */
function from13to14(s) {
  if ('inout' in s.settings.features || 'quickAmounts' in s.settings) throw new Error('version 13 data can’t have quick amounts'); // never overwrite something unexpected
  return { ...s, schemaVersion: 14, settings: { ...s.settings, quickAmounts: [...QUICK_AMOUNTS], features: { ...s.settings.features, inout: false } } };
}

export function checkState(s) {
  const ok = (test, what) => { if (!test) throw new Error(what); };
  const str = (v) => typeof v === 'string';
  const id = (v) => str(v) && /^[\w-]{1,80}$/.test(v);
  ok(s.schemaVersion === SCHEMA_VERSION, 'version');
  ok(typeof s.isSample === 'boolean', 'sample flag');
  for (const list of ['envelopes', 'history', 'categories', 'scheduledPayouts', 'quickAdds']) ok(Array.isArray(s[list]), list);
  const envIds = new Set();
  for (const e of s.envelopes) {
    ok(id(e.id) && !envIds.has(e.id), 'envelope id');
    envIds.add(e.id);
    ok(str(e.name) && str(e.icon) && COLOR.test(e.color) && isCents(e.balanceCents), 'envelope');
    ok(typeof e.archived === 'boolean' && typeof e.countsTowardSpendable === 'boolean', 'envelope');
    ok(e.targetCents === null || isCents(e.targetCents), 'envelope target');
    ok(e.cushion === undefined || typeof e.cushion === 'boolean', 'envelope');
    ok([null, 'note', 'reason'].includes(e.withdrawalNeeds), 'envelope');
    ok(!('protected' in e) || e.protected === true, 'protected envelope');
    ok(e.rule === null || ['fixed', 'ask', 'remainder'].includes(e.rule?.type), 'payday rule');
    if (e.rule?.type === 'fixed') ok(isCents(e.rule.amountCents) && e.rule.amountCents >= 0, 'payday rule');
  }
  const catIds = new Set();
  for (const c of s.categories) {
    ok(id(c.id) && str(c.name) && COLOR.test(c.color), 'category');
    catIds.add(c.id);
  }
  for (const q of s.quickAdds) {
    ok(id(q.id) && str(q.name) && str(q.note) && isCents(q.amountCents) && q.amountCents > 0 && envIds.has(q.envelopeId) && catIds.has(q.categoryId), 'quick-add button');
  }
  const sums = {};
  const entryIds = new Set();
  for (const h of s.history) {
    ok(id(h.id) && !entryIds.has(h.id) && envIds.has(h.envelopeId), 'history entry');
    entryIds.add(h.id);
    ok(isCents(h.amountCents) && isDate(h.date) && str(h.note) && str(h.type) && str(h.source), 'history entry');
    ok(h.groupId === undefined || id(h.groupId), 'history entry');
    ok(h.shortfallCents === undefined || isCents(h.shortfallCents), 'history entry');
    if (h.type === 'purchase') ok(catIds.has(h.categoryId), 'purchase category');
    sums[h.envelopeId] = (sums[h.envelopeId] ?? 0) + h.amountCents;
  }
  for (const e of s.envelopes) ok((sums[e.id] ?? 0) === e.balanceCents, 'balances do not match history');
  for (const p of s.scheduledPayouts) {
    ok(id(p.id) && str(p.name) && envIds.has(p.envelopeId) && isCents(p.amountCents) && p.amountCents >= 0, 'recurring payout');
    ok(/^\d{4}-(0[1-9]|1[0-2])$/.test(p.lastAppliedMonth) && Number.isInteger(p.dayOfMonth)
      && p.dayOfMonth >= 1 && p.dayOfMonth <= 31, 'recurring payout');
  }
  ok(s.settings && (s.settings.spendingEnvelopeId === null || envIds.has(s.settings.spendingEnvelopeId)), 'settings');
  ok(['payday', 'payouts', 'weekly'].every((f) => typeof s.settings.features?.[f] === 'boolean'), 'features');
  ok(typeof s.settings.features.protect === 'boolean', 'features');
  ok(typeof s.settings.features.inout === 'boolean' && quickAmountsValid(s.settings.quickAmounts), 'quick amounts');
  verifyTabs(s);
  verifyDebts(s);
  verifyPlans(s);
  verifyCash(s);
  const { reset } = s.settings;
  ok(typeof s.settings.features.reset === 'boolean' && ['all', 'fixed'].includes(reset?.mode)
    && isCents(reset.amountCents) && reset.amountCents >= 0 && isDate(reset.handledWeek)
    && (['ask', 'leave'].includes(reset.to) || envIds.has(reset.to)), 'leftover money');
  ok(lookIsValid(s.settings.appearance), 'appearance');
  ok(isSchedule(s.settings.paySchedule), 'pay schedule');
  ok(LOCK_AFTER.includes(s.settings.lockAfter) && everyIsValid(s.settings.backupEvery) && typeof s.settings.passcodeChanged === 'boolean', 'lock and backup');
  ok(s.settings.lastBackupAt === null || isDate(s.settings.lastBackupAt), 'last backup');
  const week = s.settings.weekStartsOn;
  ok(Number.isInteger(week) && week >= 0 && week <= 6, 'settings');
}
