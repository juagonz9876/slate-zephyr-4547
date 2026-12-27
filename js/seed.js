// What a new budget starts with. Nobody's real amounts belong here: they are typed on the phone during setup.

import { BudgetError, QUICK_AMOUNTS, SCHEMA_VERSION, newCushion, newId, savePayout, startReset } from './engine.js';
import { t } from './text.js';
import { defaultLook } from './theme.js';

const { names, presets, categories: kinds } = t.setup;

export const COLORS = ['#5b9dff', '#35c08a', '#f2a03d', '#b48cff', '#ff7a6b', '#3fc4d6', '#f06fae', '#c3cf4a', '#a8b0bd', '#e0b15c'];
export const ICONS = ['💼', '🌱', '🏠', '🛟', '⚡️', '🎯', '🚗', '🎮', '🎁', '✈️', '🎓', '🩺', '🐶', '👕', '📱', '🍔', '🏋️', '💡', '🧾', '⭐️', '⛽️', '🎉', '🚨'];

const spendable = { countsTowardSpendable: true };

/** Envelopes offered during setup. All are optional, and all start at $0.00. */
export const SUGGESTED = {
  savings: { name: names.savings, icon: '🌱', color: COLORS[1] },
  spending: { name: names.spending, icon: '⚡️', color: COLORS[4], ...spendable },
  business: { name: names.business, icon: '💼', color: COLORS[0], withdrawalNeeds: 'note' },
  cushion: { name: names.cushion, icon: '🛟', color: COLORS[3] },
  bills: { name: names.bills, icon: '🧾', color: COLORS[2] },
  gas: { name: names.gas, icon: '⛽️', color: COLORS[8], ...spendable },
  food: { name: names.food, icon: '🍔', color: COLORS[9], ...spendable },
  fun: { name: names.fun, icon: '🎉', color: COLORS[6], ...spendable },
  emergency: { name: names.emergency, icon: '🚨', color: COLORS[5] },
};

/** One-tap starting points. They only fill in the setup form, and everything can be changed afterwards. */
export const PRESETS = {
  empty: { title: presets.empty, envelopes: [], features: [] },
  simple: { title: presets.simple, envelopes: ['savings', 'spending'], features: [] },
  full: {
    title: presets.full,
    envelopes: ['savings', 'spending', 'business', 'cushion', 'bills'],
    features: ['payday', 'payouts', 'weekly', 'reset'],
    overflowKey: 'business',
    resetTo: 'cushion',
    payoutName: t.setup.examplePayout,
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
  if (!picked.length) throw new BudgetError(t.setup.errors.none);
  const ids = Object.fromEntries(picked.map(({ key }) => [key, SUGGESTED[key] ? `env-${key}` : newId('env')]));
  const envelopes = picked.map(({ key, payCents = 0, stopCents = 0, targetCents = 0, name, color }) => {
    if (SUGGESTED[key] === undefined && !name?.trim()) throw new BudgetError(t.refused.envelopeName);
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
      { id: 'cat-food', name: kinds.food, color: COLORS[2] },
      { id: 'cat-gas', name: kinds.gas, color: COLORS[0] },
      { id: 'cat-gaming', name: kinds.gaming, color: COLORS[3] },
      { id: 'cat-fun', name: kinds.fun, color: COLORS[6] },
      { id: 'cat-other', name: kinds.other, color: COLORS[8] },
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
