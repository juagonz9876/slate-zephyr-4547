// All money rules live here. No screen code and no storage code, so tests can run it in Node.
// Functions change the `state` they are given; the app always passes a copy and then saves it.

import { MAX_CENTS } from './money.js';
import { isDate, monthOf, nextMonth } from './dates.js';

export const SCHEMA_VERSION = 1;

/** A problem the person can fix. The message is shown on screen as is. */
export class BudgetError extends Error {}
const fail = (message) => { throw new BudgetError(message); };

let counter = 0;
export const newId = (prefix) =>
  `${prefix}-${Date.now().toString(36)}-${(counter++).toString(36)}${Math.random().toString(36).slice(2, 8)}`;

const isCents = (n) => Number.isSafeInteger(n) && Math.abs(n) <= MAX_CENTS;

// ---------- Looking things up ----------

export const getEnvelope = (state, id) =>
  state.envelopes.find((e) => e.id === id) ?? fail('That envelope no longer exists.');
export const activeEnvelopes = (state) => state.envelopes.filter((e) => !e.archived);
export const spendableTotal = (state) =>
  activeEnvelopes(state).filter((e) => e.countsTowardSpendable).reduce((sum, e) => sum + e.balanceCents, 0);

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

export function addEntry(state, { envelopeId, amountCents, date, type, note = '', source, ...extra }) {
  const envelope = getEnvelope(state, envelopeId);
  if (!isCents(amountCents)) fail('That amount is not valid.');
  if (!isDate(date)) fail('Pick a valid date.');
  const entry = {
    id: newId('h'), date, envelopeId, amountCents, type, note: note.trim(), source,
    edited: false, createdAt: new Date().toISOString(), ...extra,
  };
  envelope.balanceCents += amountCents;
  state.history.push(entry);
  return entry;
}

const needPositive = (cents) => (Number.isSafeInteger(cents) && cents > 0) || fail('Enter an amount above $0.00.');
const notFuture = (date, today) => {
  if (!isDate(date)) fail('Pick a valid date.');
  if (date > today) fail('The date can’t be in the future.');
};

export function deposit(state, { envelopeId, amountCents, date, note = '', today }) {
  needPositive(amountCents);
  notFuture(date, today);
  return addEntry(state, { envelopeId, amountCents, date, type: 'deposit', note, source: 'manual' });
}

export function withdraw(state, { envelopeId, amountCents, date, note = '', today }) {
  needPositive(amountCents);
  notFuture(date, today);
  const envelope = getEnvelope(state, envelopeId);
  if (envelope.withdrawalNeeds && !note.trim()) {
    fail(`Taking money out of ${envelope.name} needs a ${envelope.withdrawalNeeds}.`);
  }
  return addEntry(state, { envelopeId, amountCents: -amountCents, date, type: 'withdrawal', note, source: 'manual' });
}

export function addPurchase(state, { amountCents, date, note = '', categoryId, today }) {
  needPositive(amountCents);
  notFuture(date, today);
  if (!note.trim()) fail('Add a short note about what it went toward.');
  if (!state.categories.some((c) => c.id === categoryId)) fail('Pick a category.');
  return addEntry(state, {
    envelopeId: state.settings.spendingEnvelopeId, amountCents: -amountCents, date,
    type: 'purchase', note, source: 'spending log', categoryId,
  });
}

/** Changes an entry, fixes the balance to match, and remembers what it said before. */
export function editEntry(state, entryId, { amountCents, date, note, categoryId, today }) {
  const entry = state.history.find((h) => h.id === entryId) ?? fail('That entry no longer exists.');
  if (entry.voided) fail('A canceled entry can’t be edited.');
  needPositive(amountCents);
  notFuture(date, today);
  const needsNote = entry.type === 'purchase'
    || (entry.type === 'withdrawal' && getEnvelope(state, entry.envelopeId).withdrawalNeeds);
  if (needsNote && !note.trim()) fail('This entry needs a note.');
  if (entry.type === 'purchase' && !state.categories.some((c) => c.id === categoryId)) fail('Pick a category.');
  const signed = entry.amountCents < 0 ? -amountCents : amountCents;
  const next = { amountCents: signed, date, note: note.trim() };
  if (entry.type === 'purchase') next.categoryId = categoryId;
  if (Object.keys(next).every((k) => entry[k] === next[k])) return entry;
  rememberBefore(entry);
  getEnvelope(state, entry.envelopeId).balanceCents += signed - entry.amountCents;
  return Object.assign(entry, next);
}

/** Cancels an entry. It stays in history at $0.00 so the record is honest. */
export function voidEntry(state, entryId) {
  const entry = state.history.find((h) => h.id === entryId) ?? fail('That entry no longer exists.');
  if (entry.voided) return entry;
  rememberBefore(entry);
  getEnvelope(state, entry.envelopeId).balanceCents -= entry.amountCents;
  return Object.assign(entry, { amountCents: 0, voided: true });
}

export function voidPayday(state, groupId) {
  state.history.filter((h) => h.groupId === groupId).forEach((h) => voidEntry(state, h.id));
}

function rememberBefore(entry) {
  const { amountCents, date, note, categoryId } = entry;
  entry.edits = [...(entry.edits ?? []), { at: new Date().toISOString(), amountCents, date, note, categoryId }];
  entry.edited = true;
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
      // already full that day still counts as full after the rent has gone out.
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

// ---------- Monthly payouts (rent today; bills can join the same list in Stage 2) ----------

/** Posts every payout that has come due, dated the day it was due. Safe to run at any time. */
export function runScheduledPayouts(state, today) {
  const posted = [];
  for (const payout of state.scheduledPayouts) {
    let month = nextMonth(payout.lastAppliedMonth);
    let due = `${month}-${String(payout.dayOfMonth).padStart(2, '0')}`;
    while (due <= today) {
      if (payout.amountCents > 0) { // $0.00 means it is not set up yet
        const before = getEnvelope(state, payout.envelopeId).balanceCents;
        const shortfallCents = Math.max(0, payout.amountCents - Math.max(0, before));
        posted.push(addEntry(state, {
          envelopeId: payout.envelopeId, amountCents: -payout.amountCents, date: due,
          type: 'payout', note: payout.name, source: 'automatic', payoutId: payout.id, shortfallCents,
        }));
      }
      payout.lastAppliedMonth = month;
      month = nextMonth(month);
      due = `${month}-${String(payout.dayOfMonth).padStart(2, '0')}`;
    }
  }
  return posted;
}

export const nextPayoutDate = (payout) =>
  `${nextMonth(payout.lastAppliedMonth)}-${String(payout.dayOfMonth).padStart(2, '0')}`;

// ---------- Spending summary ----------

export function findPurchases(state, { search = '', week = null, categoryId = '' } = {}) {
  const needle = search.trim().toLowerCase();
  return sortedHistory(state, (h) => h.type === 'purchase'
    && (!needle || h.note.toLowerCase().includes(needle))
    && (!week || (h.date >= week.start && h.date <= week.end))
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
  next.name = next.name.trim();
  checkEnvelope(state, next);
  Object.assign(env, next);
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
  if (env.balanceCents !== 0) fail('Bring the balance to $0.00 before archiving, so no money disappears from view.');
  if (state.settings.spendingEnvelopeId === id) fail('Purchases come out of this envelope. Choose another one in Settings first.');
  if (env.rule?.type === 'remainder') fail('This envelope gets everything left over on payday. Change its payday rule first.');
  if (state.scheduledPayouts.some((p) => p.envelopeId === id)) fail('A monthly payout comes out of this envelope, so it can’t be archived.');
  const feeder = activeEnvelopes(state).find((e) => e.rule?.overflowToId === id);
  if (feeder) fail(`${feeder.name} sends its extra money here. Change its payday rule first.`);
  env.archived = true;
}

export function unarchiveEnvelope(state, id) {
  const env = getEnvelope(state, id);
  checkEnvelope(state, env);
  env.archived = false;
}

/** Clears balances and history. Envelopes, rules and categories stay as they are set up. */
export function resetToEmpty(state, today) {
  state.history = [];
  state.envelopes.forEach((e) => { e.balanceCents = 0; });
  state.scheduledPayouts.forEach((p) => { p.lastAppliedMonth = monthOf(today); });
  state.isSample = false;
  state.settings.lastBackupAt = null;
}

// ---------- Reading saved data ----------

/** Turns decrypted text back into data and refuses anything damaged, so it can't replace good data. */
export function readState(text) {
  let s;
  try { s = JSON.parse(text); } catch { fail('That backup is damaged and was not loaded.'); }
  if (s?.schemaVersion > SCHEMA_VERSION) fail('That backup came from a newer version of the app.');
  try { checkState(s); } catch (e) { fail(`That backup is damaged and was not loaded (${e.message}).`); }
  return s;
}

export function checkState(s) {
  const ok = (test, what) => { if (!test) throw new Error(what); };
  const str = (v) => typeof v === 'string';
  const id = (v) => str(v) && /^[\w-]{1,80}$/.test(v);
  ok(s.schemaVersion === SCHEMA_VERSION, 'version');
  ok(typeof s.isSample === 'boolean', 'sample flag');
  for (const list of ['envelopes', 'history', 'categories', 'scheduledPayouts']) ok(Array.isArray(s[list]), list);
  const envIds = new Set();
  for (const e of s.envelopes) {
    ok(id(e.id) && !envIds.has(e.id), 'envelope id');
    envIds.add(e.id);
    ok(str(e.name) && str(e.icon) && COLOR.test(e.color) && isCents(e.balanceCents), 'envelope');
    ok(typeof e.archived === 'boolean' && typeof e.countsTowardSpendable === 'boolean', 'envelope');
    ok(e.targetCents === null || isCents(e.targetCents), 'envelope target');
    ok([null, 'note', 'reason'].includes(e.withdrawalNeeds), 'envelope');
    ok(e.rule === null || ['fixed', 'ask', 'remainder'].includes(e.rule?.type), 'payday rule');
    if (e.rule?.type === 'fixed') ok(isCents(e.rule.amountCents) && e.rule.amountCents >= 0, 'payday rule');
  }
  const catIds = new Set();
  for (const c of s.categories) {
    ok(id(c.id) && str(c.name) && COLOR.test(c.color), 'category');
    catIds.add(c.id);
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
    ok(id(p.id) && str(p.name) && envIds.has(p.envelopeId) && isCents(p.amountCents) && p.amountCents >= 0, 'monthly payout');
    ok(/^\d{4}-(0[1-9]|1[0-2])$/.test(p.lastAppliedMonth) && Number.isInteger(p.dayOfMonth)
      && p.dayOfMonth >= 1 && p.dayOfMonth <= 28, 'monthly payout');
  }
  ok(s.settings && envIds.has(s.settings.spendingEnvelopeId), 'settings');
  for (const k of ['weekStartsOn', 'paydayWeekday']) {
    ok(Number.isInteger(s.settings[k]) && s.settings[k] >= 0 && s.settings[k] <= 6, 'settings');
  }
}
