// A made-up budget with five weeks of history, for tests only.

import { addPurchase, deposit, runScheduledPayouts, savePayday } from '../js/engine.js';
import { addDays, monthOf, weekday } from '../js/dates.js';
import { newBudget } from '../js/seed.js';

export const FULL = {
  envelopes: [
    { key: 'savings', payCents: 4000 }, { key: 'spending' }, { key: 'business' }, { key: 'cushion' },
    { key: 'bills', payCents: 5000, stopCents: 20000 },
  ],
  features: ['payday', 'payouts', 'weekly'], overflowKey: 'business', weekStartsOn: 5,
  payout: { name: 'Rent', amountCents: 20000, dayOfMonth: 1, envelopeKey: 'bills' },
};

export const fullBudget = (today, changes = {}) => newBudget(today, { ...FULL, ...changes });

const PURCHASES = [
  [1, 1145, 'cat-food', 'Burrito bowl after work'],
  [2, 3260, 'cat-gas', 'Filled up the tank'],
  [3, 1999, 'cat-gaming', 'Indie game on sale'],
  [4, 1450, 'cat-fun', 'Movie ticket'],
  [5, 649, 'cat-food', 'Protein bar and drink at gym'],
  [6, 1275, 'cat-other', 'Phone charger cable'],
];

export function sampleState(today) {
  const start = addDays(today, -35);
  const state = fullBudget(start);
  state.scheduledPayouts[0].lastAppliedMonth = monthOf(start);
  const open = (envelopeId, amountCents) =>
    deposit(state, { envelopeId, amountCents, date: start, note: 'Starting balance', today });
  open('env-business', 11000);
  open('env-savings', 21000);
  open('env-bills', 20000);
  open('env-cushion', 10000);
  open('env-spending', 6000);
  for (let date = addDays(start, 1), week = 0; date <= today; date = addDays(date, 1)) {
    runScheduledPayouts(state, date);
    if (weekday(date) === 5) {
      savePayday(state, { payCents: 22000 + (week % 3) * 1100, date, askCents: { 'env-cushion': 2500 }, today });
      week += 1;
    }
    const since = (weekday(date) - 5 + 7) % 7;
    const item = PURCHASES.find(([day]) => day === since);
    if (item && (week + since) % 5 !== 0) {
      addPurchase(state, { amountCents: item[1] + week * 35, categoryId: item[2], note: item[3], date, today });
    }
  }
  return state;
}
