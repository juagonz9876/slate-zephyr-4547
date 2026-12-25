// What a new budget starts with. Nobody's real amounts belong here: they are typed on the phone during setup.

import { SCHEMA_VERSION, newCushion, savePayout } from './engine.js';

export const COLORS = ['#5b9dff', '#35c08a', '#f2a03d', '#b48cff', '#ff7a6b', '#3fc4d6', '#f06fae', '#c3cf4a', '#a8b0bd', '#e0b15c'];
export const ICONS = ['💼', '🌱', '🏠', '🛟', '⚡️', '🎯', '🚗', '🎮', '🎁', '✈️', '🎓', '🩺', '🐶', '👕', '📱', '🍔', '🏋️', '💡', '🧾', '⭐️'];

export const STARTERS = {
  empty: { title: 'Start empty', about: 'No envelopes. Build your own from scratch.', features: [] },
  simple: { title: 'Simple starter', about: 'Two envelopes: Savings and Spending.', features: ['weekly'] },
  full: {
    title: 'Full example',
    about: 'Business Money, Savings, Rent Pool, Money Cushion and Spending Power, all at $0.00.',
    features: ['payday', 'cushion', 'payouts', 'weekly'],
  },
};

/** The envelopes each starter makes. Every amount is $0.00 until the person fills it in. */
export function starterEnvelopes(starter, { savingsCents = 0, poolCents = 0, poolTargetCents = 0 } = {}) {
  const envelope = (id, name, icon, color, extra) => ({
    id, name, icon, color, targetCents: null, countsTowardSpendable: false,
    withdrawalNeeds: null, rule: null, balanceCents: 0, archived: false, ...extra,
  });
  const savings = envelope('env-savings', 'Savings', '🌱', COLORS[1], {
    rule: { type: 'fixed', amountCents: savingsCents, capAtTarget: false, overflowToId: null },
  });
  const spending = (name) => envelope('env-spending', name, '⚡️', COLORS[4], {
    countsTowardSpendable: true, rule: { type: 'remainder' },
  });
  if (starter === 'simple') return [savings, spending('Spending')];
  if (starter === 'full') {
    return [
      envelope('env-business', 'Business Money', '💼', COLORS[0], { withdrawalNeeds: 'note' }),
      savings,
      envelope('env-pool', 'Rent Pool', '🏠', COLORS[2], {
        targetCents: poolTargetCents || null,
        rule: { type: 'fixed', amountCents: poolCents, capAtTarget: poolTargetCents > 0, overflowToId: 'env-business' },
      }),
      spending('Spending Power'),
    ];
  }
  return [];
}

/**
 * Builds a new budget from the setup answers.
 * features: any of 'payday', 'cushion', 'payouts', 'weekly'.  payout: { name, amountCents, dayOfMonth, envelopeId } or null
 */
export function newBudget(today, {
  starter = 'empty', features = [], paySchedule = { frequency: 'weekly', weekday: 5 }, weekStartsOn = 0, payout = null, ...amounts
} = {}) {
  const envelopes = starterEnvelopes(starter, amounts);
  const spending = envelopes.find((e) => e.countsTowardSpendable);
  if (features.includes('cushion')) envelopes.splice(spending ? envelopes.indexOf(spending) : 0, 0, newCushion());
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
    history: [],
    settings: {
      spendingEnvelopeId: spending?.id ?? null,
      weekStartsOn,
      paySchedule,
      features: Object.fromEntries(['payday', 'payouts', 'weekly'].map((f) => [f, features.includes(f)])),
      lastBackupAt: null,
    },
  };
  if (features.includes('payouts') && payout) savePayout(state, null, payout, today);
  return state;
}
