// What the app starts with. Real amounts are typed on the phone during setup and never belong here.
// Every sample number below is made up.

import { SCHEMA_VERSION, addPurchase, deposit, runScheduledPayouts, savePayday } from './engine.js';
import { addDays, monthOf, weekday } from './dates.js';

export const COLORS = ['#5b9dff', '#35c08a', '#f2a03d', '#b48cff', '#ff7a6b', '#3fc4d6', '#f06fae', '#c3cf4a', '#a8b0bd', '#e0b15c'];
export const ICONS = ['💼', '🌱', '🏠', '🛟', '⚡️', '🎯', '🚗', '🎮', '🎁', '✈️', '🎓', '🩺', '🐶', '👕', '📱', '🍔', '🏋️', '💡', '🧾', '⭐️'];

export const NO_SETUP = {
  paydayWeekday: 5, savingsCents: 0, rentCents: 0, rentTargetCents: 0, payoutCents: 0, payoutName: '',
};

export function emptyState(today, setup = NO_SETUP) {
  const rentTarget = setup.rentTargetCents || null;
  const envelope = (id, name, icon, color, extra) => ({
    id, name, icon, color, targetCents: null, countsTowardSpendable: false,
    withdrawalNeeds: null, rule: null, balanceCents: 0, archived: false, ...extra,
  });
  return {
    schemaVersion: SCHEMA_VERSION,
    isSample: false,
    envelopes: [
      envelope('env-business', 'Business Money', '💼', COLORS[0], { withdrawalNeeds: 'note' }),
      envelope('env-savings', 'Savings', '🌱', COLORS[1], {
        rule: { type: 'fixed', amountCents: setup.savingsCents, capAtTarget: false, overflowToId: null },
      }),
      envelope('env-rent', 'Rent Pool', '🏠', COLORS[2], {
        targetCents: rentTarget,
        rule: { type: 'fixed', amountCents: setup.rentCents, capAtTarget: rentTarget !== null, overflowToId: 'env-business' },
      }),
      envelope('env-cushion', 'Money Cushion', '🛟', COLORS[3], { withdrawalNeeds: 'reason', rule: { type: 'ask' } }),
      envelope('env-spending', 'Spending Power', '⚡️', COLORS[4], { countsTowardSpendable: true, rule: { type: 'remainder' } }),
    ],
    scheduledPayouts: [{
      id: 'payout-rent', name: setup.payoutName.trim() || 'Rent', envelopeId: 'env-rent',
      amountCents: setup.payoutCents, dayOfMonth: 1, lastAppliedMonth: monthOf(today),
    }],
    categories: [
      { id: 'cat-food', name: 'Food', color: COLORS[2] },
      { id: 'cat-gas', name: 'Gas', color: COLORS[0] },
      { id: 'cat-gaming', name: 'Gaming', color: COLORS[3] },
      { id: 'cat-fun', name: 'Fun', color: COLORS[6] },
      { id: 'cat-other', name: 'Other', color: COLORS[8] },
    ].map((c) => ({ ...c, archived: false })),
    history: [],
    settings: { spendingEnvelopeId: 'env-spending', weekStartsOn: setup.paydayWeekday, paydayWeekday: setup.paydayWeekday, lastBackupAt: null },
  };
}

const PURCHASES = [
  [1, 1145, 'cat-food', 'Burrito bowl after work'],
  [2, 3260, 'cat-gas', 'Filled up the tank'],
  [3, 1999, 'cat-gaming', 'Indie game on sale'],
  [4, 1450, 'cat-fun', 'Movie ticket'],
  [5, 649, 'cat-food', 'Protein bar and drink at gym'],
  [6, 1275, 'cat-other', 'Phone charger cable'],
];

/** Five made-up weeks, built with the same rules the real app uses. */
export function sampleState(today) {
  const state = emptyState(today, {
    paydayWeekday: 5, savingsCents: 4000, rentCents: 5000, rentTargetCents: 20000, payoutCents: 20000, payoutName: 'Sample rent',
  });
  const start = addDays(today, -35);
  state.scheduledPayouts[0].lastAppliedMonth = monthOf(start);
  const open = (envelopeId, amountCents) =>
    deposit(state, { envelopeId, amountCents, date: start, note: 'Starting balance', today });
  open('env-business', 11000);
  open('env-savings', 21000);
  open('env-rent', 20000);
  open('env-cushion', 10000);
  open('env-spending', 6000);
  for (let date = addDays(start, 1), week = 0; date <= today; date = addDays(date, 1)) {
    runScheduledPayouts(state, date);
    if (weekday(date) === 5) {
      savePayday(state, { payCents: 22000 + (week % 3) * 1100, date, askCents: { 'env-cushion': 2500 }, today });
      week += 1;
    }
    const sincePayday = (weekday(date) - 5 + 7) % 7;
    const item = PURCHASES.find(([day]) => day === sincePayday);
    if (item && (week + sincePayday) % 5 !== 0) {
      addPurchase(state, { amountCents: item[1] + week * 35, categoryId: item[2], note: item[3], date, today });
    }
  }
  state.history.forEach((h) => { h.sample = true; });
  state.isSample = true;
  return state;
}
