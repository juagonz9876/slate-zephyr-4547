// What a new budget starts with. Nobody's real amounts belong here: they are typed on the phone during setup.

import { BudgetError, QUICK_AMOUNTS, SCHEMA_VERSION, newCushion, newId, savePayout, startReset } from './engine.js';
import { defaultLook } from './theme.js';

export const COLORS = ['#5b9dff', '#35c08a', '#f2a03d', '#b48cff', '#ff7a6b', '#3fc4d6', '#f06fae', '#c3cf4a', '#a8b0bd', '#e0b15c'];
export const ICONS = ['💼', '🌱', '🏠', '🛟', '⚡️', '🎯', '🚗', '🎮', '🎁', '✈️', '🎓', '🩺', '🐶', '👕', '📱', '🍔', '🏋️', '💡', '🧾', '⭐️', '⛽️', '🎉', '🚨'];

const spendable = { countsTowardSpendable: true };

/** Envelopes offered during setup. All are optional, and all start at $0.00. */
export const SUGGESTED = {
  savings: { name: 'Savings', icon: '🌱', color: COLORS[1] },
  spending: { name: 'Spending Power', icon: '⚡️', color: COLORS[4], ...spendable },
  business: { name: 'Business Money', icon: '💼', color: COLORS[0], withdrawalNeeds: 'note' },
  cushion: { name: 'Money Cushion', icon: '🛟', color: COLORS[3] },
  bills: { name: 'Bills', icon: '🧾', color: COLORS[2] },
  gas: { name: 'Gas', icon: '⛽️', color: COLORS[8], ...spendable },
  food: { name: 'Food', icon: '🍔', color: COLORS[9], ...spendable },
  fun: { name: 'Fun', icon: '🎉', color: COLORS[6], ...spendable },
  emergency: { name: 'Emergency', icon: '🚨', color: COLORS[5] },
};

/** One-tap starting points. They only fill in the setup form, and everything can be changed afterwards. */
export const PRESETS = {
  empty: { title: 'Start empty', envelopes: [], features: [] },
  simple: { title: 'Simple starter', envelopes: ['savings', 'spending'], features: [] },
  full: {
    title: 'Full example',
    envelopes: ['savings', 'spending', 'business', 'cushion', 'bills'],
    features: ['payday', 'payouts', 'weekly', 'reset'],
    overflowKey: 'business',
    resetTo: 'cushion',
    payoutName: 'Rent',
  },
};

/**
 * Builds a new budget from the setup answers.
 * envelopes: [{ key, payCents, stopCents }] for suggested ones; own ones also have name, color and targetCents
 * features:  any of 'payday', 'payouts', 'weekly', 'reset'
 * leftoverKey gets what is left of each paycheck. overflowKey gets the extra when an envelope is full.
 * reset: { mode, amountCents, to } where `to` is an envelope key, 'ask' or 'leave'
 * payout: { name, amountCents, dayOfMonth, envelopeKey } or null
 */
export function newBudget(today, {
  envelopes: picked = [], features = [], leftoverKey = 'spending', overflowKey = '', payout = null,
  paySchedule = { frequency: 'weekly', weekday: 5 }, weekStartsOn = 0, reset = {},
} = {}) {
  if (!picked.length) throw new BudgetError('Pick at least one envelope, or add your own.');
  const ids = Object.fromEntries(picked.map(({ key }) => [key, SUGGESTED[key] ? `env-${key}` : newId('env')]));
  const envelopes = picked.map(({ key, payCents = 0, stopCents = 0, targetCents = 0, name, color }) => {
    if (SUGGESTED[key] === undefined && !name?.trim()) throw new BudgetError('Give the envelope a name.');
    const base = key === 'cushion' ? newCushion() : {
      icon: '⭐️', countsTowardSpendable: false, withdrawalNeeds: null, rule: null,
      ...(SUGGESTED[key] ?? { name: name.trim(), color }), balanceCents: 0, archived: false,
    };
    const target = stopCents || targetCents || null;
    let { rule } = base;
    if (payCents) rule = { type: 'fixed', amountCents: payCents, capAtTarget: stopCents > 0, overflowToId: key === overflowKey ? null : ids[overflowKey] ?? null };
    if (key === leftoverKey) rule = { type: 'remainder' };
    return { ...base, id: ids[key], targetCents: target, rule };
  });
  const on = (f) => features.includes(f);
  const state = {
    schemaVersion: SCHEMA_VERSION,
    isSample: false,
    envelopes,
    scheduledPayouts: [],
    categories: [
      { id: 'cat-food', name: 'Food', color: COLORS[2] },
      { id: 'cat-gas', name: 'Gas', color: COLORS[0] },
      { id: 'cat-gaming', name: 'Gaming', color: COLORS[3] },
      { id: 'cat-fun', name: 'Fun', color: COLORS[6] },
      { id: 'cat-other', name: 'Other', color: COLORS[8] },
    ].map((c) => ({ ...c, archived: false })),
    quickAdds: [],
    history: [],
    people: [],
    tabEntries: [],
    debts: [],
    plans: [],
    cash: { start: 'bank', moves: [], checklists: [] },
    settings: {
      spendingEnvelopeId: ids.spending ?? null,
      weekStartsOn,
      paySchedule,
      features: { payday: on('payday'), payouts: on('payouts'), weekly: on('weekly'), reset: on('weekly') && on('reset'), lending: false, statements: false, interest: false, owing: false, payoff: false, cash: false, checklist: false, totals: false, protect: false, inout: false },
      quickAmounts: [...QUICK_AMOUNTS],
      reset: {
        mode: reset.mode ?? 'all', amountCents: reset.amountCents ?? 0,
        to: reset.to === 'leave' ? 'leave' : (reset.to !== 'spending' && ids[reset.to]) || 'ask', handledWeek: null,
      },
      appearance: defaultLook(),
      lastBackupAt: null,
      backupEvery: 7,
      passcodeChanged: false,
      lockAfter: 5,
    },
  };
  startReset(state, today);
  if (on('payouts') && payout) {
    const { envelopeKey, ...fields } = payout;
    savePayout(state, null, { ...fields, envelopeId: ids[envelopeKey] }, today);
  }
  return state;
}
