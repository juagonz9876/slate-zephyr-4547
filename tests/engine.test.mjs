import test from 'node:test';
import assert from 'node:assert/strict';
import * as B from '../js/engine.js';
import { newBudget, STARTERS } from '../js/seed.js';
import { fullBudget, sampleState } from './sample.mjs';
import { formatMoney, parseMoney, toInput } from '../js/money.js';
import { addDays, dayIn, describeSchedule, isDate, nextMonth, nextPayday, todayISO, weekOf, weekday } from '../js/dates.js';

// Every amount in these tests is made up.
const DAY = '2026-12-18';
const fresh = (today = DAY, changes) => fullBudget(today, changes);
const bal = (s, id) => B.getEnvelope(s, `env-${id}`).balanceCents;
const put = (s, id, amountCents, date = '2026-12-01') =>
  B.deposit(s, { envelopeId: `env-${id}`, amountCents, date, today: '2027-12-31' });
const pay = (s, payCents, { date = DAY, cushion = 0, shortIds = [] } = {}) =>
  B.savePayday(s, { payCents, date, today: '2027-12-31', askCents: { 'env-cushion': cushion }, shortIds });
/** Every stored balance must equal the sum of its history, in whole cents. */
const checkBooks = (s) => {
  for (const e of s.envelopes) {
    const sum = s.history.filter((h) => h.envelopeId === e.id).reduce((n, h) => n + h.amountCents, 0);
    assert.equal(e.balanceCents, sum, e.name);
    assert.ok(Number.isInteger(e.balanceCents));
  }
  B.checkState(JSON.parse(JSON.stringify(s)));
};

test('money: typed text becomes exact cents', () => {
  const cases = {
    '10': 1000, '10.5': 1050, '0.29': 29, '.07': 7, '5.': 500, '$1,234.56': 123456, '12,50': 1250,
    '1.005': 101, '1.004': 100, '19.999': 2000, '1.0049999': 100, '4.35': 435, '1.15': 115, '0': 0,
  };
  for (const [text, cents] of Object.entries(cases)) assert.equal(parseMoney(text), cents, text);
  for (const bad of ['', '.', 'abc', '-5', '1.2.3', '1,23,4', '1e5', '99999999999999', null]) {
    assert.equal(parseMoney(bad), null, String(bad));
  }
});

test('money: every amount up to $200 survives a round trip', () => {
  for (let c = 0; c <= 20000; c++) assert.equal(parseMoney(toInput(c)), c);
  assert.equal(formatMoney(123456789), '$1,234,567.89');
  assert.equal(formatMoney(-5), '−$0.05');
});

test('dates: months, weeks and leap years', () => {
  assert.equal(weekday(DAY), 5);
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(nextMonth('2026-12'), '2027-01');
  assert.deepEqual(weekOf('2026-12-24', 5), { start: '2026-12-18', end: '2026-12-24' });
  assert.equal(isDate('2026-02-30'), false);
  assert.equal(todayISO(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
});

test('payday: fixed amounts, then the cushion, then everything left', () => {
  const s = fresh();
  pay(s, 50037, { cushion: 4000 });
  assert.deepEqual(['savings', 'pool', 'cushion', 'spending', 'business'].map((id) => bal(s, id)),
    [4000, 5000, 4000, 37037, 0]);
  checkBooks(s);
});

test('payday: no cent is lost for any paycheck size', () => {
  for (let cents = 9000; cents < 10000; cents += 7) {
    const s = fresh();
    pay(s, cents);
    assert.equal(s.envelopes.reduce((n, e) => n + e.balanceCents, 0), cents);
  }
});

test('payday: a preview changes nothing', () => {
  const s = fresh();
  const before = JSON.stringify(s);
  B.previewPayday(s, { payCents: 50000, date: DAY });
  assert.equal(JSON.stringify(s), before);
});

test('target cap: a full pool sends its share to Business Money', () => {
  const s = fresh();
  put(s, 'pool', 20000);
  pay(s, 50000);
  assert.equal(bal(s, 'pool'), 20000);
  assert.equal(bal(s, 'business'), 5000);
  assert.equal(bal(s, 'spending'), 41000);
  checkBooks(s);
});

test('target cap: a nearly full pool takes only what it needs', () => {
  const s = fresh();
  put(s, 'pool', 18000);
  pay(s, 50000);
  assert.equal(bal(s, 'pool'), 20000);
  assert.equal(bal(s, 'business'), 3000);
});

test('target cap: in a 5-payday month the fifth share goes to Business Money', () => {
  const s = fresh('2027-07-01');
  for (const d of ['2027-07-02', '2027-07-09', '2027-07-16', '2027-07-23', '2027-07-30']) pay(s, 40000, { date: d });
  assert.equal(bal(s, 'pool'), 20000);
  assert.equal(bal(s, 'business'), 5000);
  B.runScheduledPayouts(s, '2027-08-01');
  assert.equal(bal(s, 'pool'), 0);
  checkBooks(s);
});

test('target cap: a check entered late still sees the pool as full on its own date', () => {
  const s = fresh();
  put(s, 'pool', 20000, '2026-12-18');
  B.runScheduledPayouts(s, '2027-01-02');
  pay(s, 40000, { date: '2026-12-25' });
  assert.equal(bal(s, 'pool'), 0);
  assert.equal(bal(s, 'business'), 5000);
});

test('payout: posts on the 1st, once, including weekends', () => {
  const s = fresh('2027-04-20');
  put(s, 'pool', 20000);
  assert.equal(B.runScheduledPayouts(s, '2027-04-30').length, 0);
  assert.equal(weekday('2027-05-01'), 6); // a Saturday
  const [entry] = B.runScheduledPayouts(s, '2027-05-01');
  assert.deepEqual([entry.date, entry.amountCents, entry.note, entry.shortfallCents], ['2027-05-01', -20000, 'Rent', 0]);
  assert.equal(B.runScheduledPayouts(s, '2027-05-01').length, 0);
  assert.equal(B.runScheduledPayouts(s, '2027-05-31').length, 0);
  assert.equal(bal(s, 'pool'), 0);
});

test('payout: catches up each missed 1st, across a new year', () => {
  const s = fresh('2026-11-20');
  put(s, 'pool', 20000, '2026-11-20');
  const posted = B.runScheduledPayouts(s, '2027-02-10');
  assert.deepEqual(posted.map((e) => e.date), ['2026-12-01', '2027-01-01', '2027-02-01']);
  assert.deepEqual(posted.map((e) => e.shortfallCents), [0, 20000, 20000]);
  assert.equal(bal(s, 'pool'), -40000);
  checkBooks(s);
});

test('payout: a short pool still pays and reports the shortfall', () => {
  const s = fresh();
  put(s, 'pool', 15000);
  const [entry] = B.runScheduledPayouts(s, '2027-01-03');
  assert.equal(entry.date, '2027-01-01');
  assert.equal(entry.shortfallCents, 5000);
  assert.equal(bal(s, 'pool'), -5000);
});

test('payout: nothing posts until an amount is set up', () => {
  const s = fresh('2026-11-20');
  s.scheduledPayouts[0].amountCents = 0;
  assert.equal(B.runScheduledPayouts(s, '2027-02-10').length, 0);
  assert.equal(s.history.length, 0);
  s.scheduledPayouts[0].amountCents = 20000;
  assert.deepEqual(B.runScheduledPayouts(s, '2027-03-02').map((e) => e.date), ['2027-03-01']);
});

test('small check: refuses to save until an envelope is chosen', () => {
  const s = fresh();
  const plan = B.previewPayday(s, { payCents: 6000, date: DAY });
  assert.equal(plan.shortfallCents, 3000);
  assert.deepEqual(plan.choices.map((c) => c.envelopeId), ['env-savings', 'env-pool']);
  assert.throws(() => pay(s, 6000), B.BudgetError);
  assert.equal(s.history.length, 0);
});

test('small check: the chosen envelope gets less and nothing goes negative', () => {
  const s = fresh();
  pay(s, 6000, { shortIds: ['env-savings'] });
  assert.deepEqual(['savings', 'pool', 'spending'].map((id) => bal(s, id)), [1000, 5000, 0]);
  checkBooks(s);
});

test('small check: one envelope may not be enough, so a second is needed', () => {
  const s = fresh();
  assert.throws(() => pay(s, 2500, { shortIds: ['env-pool'] }), B.BudgetError);
  pay(s, 2500, { shortIds: ['env-pool', 'env-savings'] });
  assert.deepEqual(['savings', 'pool'].map((id) => bal(s, id)), [2500, 0]);
});

test('small check: the cushion amount can cause it and can be the one cut', () => {
  const s = fresh();
  assert.throws(() => pay(s, 9500, { cushion: 2000 }), B.BudgetError);
  pay(s, 9500, { cushion: 2000, shortIds: ['env-cushion'] });
  assert.equal(bal(s, 'cushion'), 500);
});

test('small check: works when the capped share is overflowing', () => {
  const s = fresh();
  put(s, 'pool', 18000);
  pay(s, 7000, { shortIds: ['env-pool'] });
  assert.deepEqual(['savings', 'pool', 'business'].map((id) => bal(s, id)), [4000, 20000, 1000]);
});

test('payday: undo puts balances back and keeps the record', () => {
  const s = fresh();
  pay(s, 50000);
  const [p] = B.listPaydays(s);
  assert.equal(p.totalCents, 50000);
  B.voidPayday(s, p.groupId);
  assert.ok(s.envelopes.every((e) => e.balanceCents === 0));
  assert.equal(s.history.length, 3);
  assert.ok(B.listPaydays(s)[0].voided);
});

test('withdrawals and purchases need their notes', () => {
  const s = fresh();
  put(s, 'business', 5000);
  put(s, 'cushion', 5000);
  const out = (id, note) => B.withdraw(s, { envelopeId: `env-${id}`, amountCents: 100, date: DAY, note, today: DAY });
  assert.throws(() => out('business', ' '), /needs a note/);
  assert.throws(() => out('cushion', ''), /needs a reason/);
  out('cushion', 'Flat tire');
  assert.throws(() => B.addPurchase(s, { amountCents: 100, date: DAY, note: ' ', categoryId: 'cat-food', today: DAY }), /note/);
  assert.throws(() => B.addPurchase(s, { amountCents: 0, date: DAY, note: 'x', categoryId: 'cat-food', today: DAY }), /above/);
  assert.throws(() => B.addPurchase(s, { amountCents: 5, date: '2026-12-19', note: 'x', categoryId: 'cat-food', today: DAY }), /future/);
});

test('editing fixes the balance, marks the entry and keeps the old values', () => {
  const s = fresh();
  put(s, 'spending', 10000);
  const p = B.addPurchase(s, { amountCents: 1200, date: DAY, note: 'Lunch', categoryId: 'cat-food', today: DAY });
  B.editEntry(s, p.id, { amountCents: 1250, date: DAY, note: 'Lunch', categoryId: 'cat-fun', today: DAY });
  assert.equal(bal(s, 'spending'), 8750);
  assert.equal(p.edited, true);
  assert.equal(p.edits[0].amountCents, -1200);
  B.voidEntry(s, p.id);
  assert.equal(bal(s, 'spending'), 10000);
  assert.equal(s.history.length, 2);
  checkBooks(s);
});

test('changing a rule does not rewrite history', () => {
  const s = fresh();
  pay(s, 50000);
  const before = JSON.stringify(s.history);
  const env = B.getEnvelope(s, 'env-savings');
  B.saveEnvelope(s, env.id, { ...env, name: 'Future', rule: { ...env.rule, amountCents: 6000 } });
  assert.equal(JSON.stringify(s.history), before);
  assert.equal(bal(s, 'savings'), 4000);
  pay(s, 50000, { date: '2026-12-25' });
  assert.equal(bal(s, 'savings'), 10000);
});

test('envelopes: custom ones work, and unsafe setups are refused', () => {
  const s = fresh();
  const base = { name: 'Trip', color: '#123456', icon: 'x', targetCents: null, countsTowardSpendable: true, withdrawalNeeds: null, rule: null };
  const trip = B.saveEnvelope(s, null, { ...base, rule: { type: 'fixed', amountCents: 1000, capAtTarget: false, overflowToId: null } });
  pay(s, 50000);
  assert.equal(trip.balanceCents, 1000);
  assert.equal(B.spendableTotal(s), 1000 + 40000);
  assert.throws(() => B.saveEnvelope(s, null, { ...base, rule: { type: 'remainder' } }), /already gets/);
  assert.throws(() => B.archiveEnvelope(s, trip.id), /\$0\.00/);
  B.withdraw(s, { envelopeId: trip.id, amountCents: 1000, date: DAY, today: DAY });
  B.archiveEnvelope(s, trip.id);
  assert.equal(B.activeEnvelopes(s).length, 5);
  assert.throws(() => B.archiveEnvelope(s, 'env-business'), /sends its extra/);
  B.moveEnvelope(s, 'env-savings', -1);
  assert.equal(s.envelopes[0].id, 'env-savings');
});

test('spending list: search, week, category and totals', () => {
  const s = fresh();
  const buy = (amountCents, date, note, categoryId) => B.addPurchase(s, { amountCents, date, note, categoryId, today: DAY });
  buy(500, '2026-12-17', 'Protein bar at gym', 'cat-food');
  buy(700, '2026-12-18', 'Snacks', 'cat-food');
  buy(3100, '2026-12-18', 'Gas', 'cat-gas');
  const week = weekOf(DAY, 5);
  assert.equal(B.findPurchases(s, { search: 'PROTEIN' }).length, 1);
  assert.equal(B.findPurchases(s, { week }).length, 2);
  assert.equal(B.findPurchases(s, { week, categoryId: 'cat-gas' }).length, 1);
  const sum = B.summarize(s, B.findPurchases(s, { week }));
  assert.equal(sum.totalCents, 3800);
  assert.deepEqual(sum.byCategory.map((c) => [c.category.name, c.cents]), [['Gas', 3100], ['Food', 700]]);
});

test('five weeks of use stay balanced on every possible start day', () => {
  for (let i = 0, d = '2026-12-01'; i < 400; i++, d = addDays(d, 1)) {
    const s = sampleState(d);
    checkBooks(s);
    assert.ok(s.history.every((h) => h.date <= d));
    assert.ok(s.envelopes.every((e) => e.balanceCents >= 0), d);
    assert.equal(B.runScheduledPayouts(s, d).length, 0);
  }
});

test('reset clears money and history but keeps the setup', () => {
  const s = sampleState(DAY);
  B.resetToEmpty(s, DAY);
  assert.equal(s.history.length, 0);
  assert.ok(s.envelopes.every((e) => e.balanceCents === 0));
  assert.equal(s.envelopes.length, 5);
  assert.equal(B.runScheduledPayouts(s, DAY).length, 0);
  assert.equal(B.runScheduledPayouts(s, '2027-01-01').length, 1);
});

// ---------- Setup paths ----------

const ALL = ['payday', 'cushion', 'payouts', 'weekly'];
const combos = Array.from({ length: 16 }, (_, n) => ALL.filter((_, i) => n & (1 << i)));

test('setup: every starter works with every mix of features, and starts at $0.00', () => {
  for (const starter of Object.keys(STARTERS)) for (const features of combos) {
    const s = newBudget(DAY, { starter, features });
    checkBooks(s);
    for (const f of ALL) assert.equal(B.hasFeature(s, f), features.includes(f), `${starter} ${features} ${f}`);
    assert.ok(s.envelopes.every((e) => e.balanceCents === 0 && e.targetCents === null && !e.rule?.amountCents));
    assert.equal(s.scheduledPayouts.length, 0);
    assert.equal(B.runScheduledPayouts(s, '2028-01-01').length, 0);
  }
});

test('setup: each starter has the envelopes it promises', () => {
  const names = (starter) => newBudget(DAY, { starter, features: STARTERS[starter].features }).envelopes.map((e) => e.name);
  assert.deepEqual(names('empty'), []);
  assert.deepEqual(names('simple'), ['Savings', 'Spending']);
  assert.deepEqual(names('full'), ['Business Money', 'Savings', 'Rent Pool', 'Money Cushion', 'Spending Power']);
});

test('setup: start empty, then add envelopes and choose where purchases come from', () => {
  const s = newBudget(DAY);
  const buy = () => B.addPurchase(s, { amountCents: 500, date: DAY, note: 'Tea', categoryId: 'cat-food', today: DAY });
  assert.throws(buy, /First choose/);
  const env = B.saveEnvelope(s, null, { name: 'Cash', color: '#123456', icon: 'x', targetCents: null, countsTowardSpendable: true, withdrawalNeeds: null, rule: null });
  s.settings.spendingEnvelopeId = env.id;
  buy();
  assert.equal(env.balanceCents, -500);
  checkBooks(s);
});

test('setup: simple starter can split a paycheck', () => {
  const s = newBudget(DAY, { starter: 'simple', features: ['payday'], savingsCents: 1100 });
  B.savePayday(s, { payCents: 10000, date: DAY, today: DAY });
  assert.deepEqual([bal(s, 'savings'), bal(s, 'spending')], [1100, 8900]);
});

test('features: turning the cushion off hides it and stops asking, on brings it back', () => {
  const s = fresh();
  put(s, 'cushion', 700);
  assert.throws(() => B.setFeature(s, 'cushion', false, DAY), /\$0\.00/); // money never disappears from view
  B.withdraw(s, { envelopeId: 'env-cushion', amountCents: 700, date: DAY, note: 'Moved', today: DAY });
  B.setFeature(s, 'cushion', false, DAY);
  assert.equal(B.hasFeature(s, 'cushion'), false);
  assert.ok(!B.previewPayday(s, { payCents: 50000, date: DAY, askCents: { 'env-cushion': 900 } }).lines.some((l) => l.envelopeId === 'env-cushion'));
  B.setFeature(s, 'cushion', true, DAY);
  assert.equal(s.envelopes.filter((e) => e.cushion).length, 1);
  const simple = newBudget(DAY, { starter: 'simple' });
  B.setFeature(simple, 'cushion', true, DAY);
  assert.equal(simple.envelopes.at(-1).rule.type, 'ask');
  checkBooks(simple);
});

test('features: payouts turned off take nothing, and turning them on does not charge for the gap', () => {
  const s = fresh('2026-11-20');
  B.setFeature(s, 'payouts', false, '2026-11-20');
  assert.equal(B.runScheduledPayouts(s, '2027-03-15').length, 0);
  B.setFeature(s, 'payouts', true, '2027-03-15');
  assert.equal(B.runScheduledPayouts(s, '2027-03-15').length, 0);
  assert.deepEqual(B.runScheduledPayouts(s, '2027-04-01').map((e) => e.date), ['2027-04-01']);
});

test('features: with payday rules off, hidden rules never block archiving', () => {
  const s = fresh();
  assert.throws(() => B.archiveEnvelope(s, 'env-business'), /sends its extra/);
  B.setFeature(s, 'payday', false, DAY);
  B.archiveEnvelope(s, 'env-business');
  assert.equal(B.getEnvelope(s, 'env-business').archived, true);
});

// ---------- Recurring payouts ----------

test('recurring payouts: any name, amount, day and envelope', () => {
  const s = newBudget('2026-12-18', { starter: 'simple', features: ['payouts'] });
  const add = (fields) => B.savePayout(s, null, { name: 'Gym', amountCents: 900, dayOfMonth: 20, envelopeId: 'env-spending', ...fields }, '2026-12-18');
  add();                                                            // later this month
  add({ name: 'Music', amountCents: 500, dayOfMonth: 5 });          // already gone, so next month
  add({ name: 'Today', amountCents: 100, dayOfMonth: 18 });         // today is not charged
  assert.deepEqual(s.scheduledPayouts.map(B.nextPayoutDate), ['2026-12-20', '2027-01-05', '2027-01-18']);
  assert.deepEqual(B.runScheduledPayouts(s, '2027-01-20').map((e) => [e.note, e.date, e.amountCents]), [
    ['Gym', '2026-12-20', -900], ['Music', '2027-01-05', -500], ['Today', '2027-01-18', -100], ['Gym', '2027-01-20', -900],
  ]);
  checkBooks(s);
  for (const bad of [{ name: ' ' }, { amountCents: -1 }, { dayOfMonth: 0 }, { dayOfMonth: 32 }, { envelopeId: 'nope' }]) assert.throws(() => add(bad), B.BudgetError);
});

test('recurring payouts: day 31 uses the last day of shorter months', () => {
  assert.equal(dayIn('2028-02', 31), '2028-02-29');
  const s = newBudget('2027-01-05', { starter: 'simple', features: ['payouts'], payout: { name: 'X', amountCents: 100, dayOfMonth: 31, envelopeId: 'env-savings' } });
  assert.deepEqual(B.runScheduledPayouts(s, '2027-04-30').map((e) => e.date), ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
});

test('recurring payouts: changing the day never charges the past or charges twice', () => {
  const s = fresh('2026-12-18');
  const [p] = s.scheduledPayouts;
  B.runScheduledPayouts(s, '2027-01-10');
  const change = (dayOfMonth, today) => B.savePayout(s, p.id, { name: 'New', amountCents: 100, dayOfMonth, envelopeId: 'env-savings' }, today);
  change(20, '2027-01-10');
  assert.equal(B.nextPayoutDate(p), '2027-02-20'); // January was already taken
  change(5, '2027-02-10');
  assert.equal(B.nextPayoutDate(p), '2027-03-05');
  assert.equal(s.history[0].note, 'Rent'); // history keeps the old name
  B.deletePayout(s, p.id);
  assert.equal(B.runScheduledPayouts(s, '2028-01-01').length, 0);
  assert.equal(s.history.length, 1);
});

// ---------- Pay schedules ----------

test('pay schedule: weekly, every two weeks, twice a month and monthly', () => {
  const next = (schedule, dates) => dates.map((d) => nextPayday(schedule, d));
  assert.deepEqual(next({ frequency: 'weekly', weekday: 2 }, ['2026-12-18', '2026-12-22']), ['2026-12-22', '2026-12-22']);
  const two = { frequency: 'biweekly', anchor: '2026-12-18' };
  assert.deepEqual(next(two, ['2026-12-18', '2026-12-19', '2027-01-01', '2027-01-02', '2026-12-05', '2026-12-03']),
    ['2026-12-18', '2027-01-01', '2027-01-01', '2027-01-15', '2026-12-18', '2026-12-04']);
  assert.deepEqual(next({ frequency: 'semimonthly', days: [31, 15] }, ['2027-02-01', '2027-02-16', '2027-02-28', '2027-03-01']),
    ['2027-02-15', '2027-02-28', '2027-02-28', '2027-03-15']);
  assert.deepEqual(next({ frequency: 'monthly', days: [10] }, ['2026-12-10', '2026-12-11']), ['2026-12-10', '2027-01-10']);
  assert.equal(describeSchedule(two), 'every other Friday');
  assert.equal(describeSchedule({ frequency: 'semimonthly', days: [15, 1] }), 'on the 1st and 15th of each month');
});

test('pay schedule: bad ones are refused', () => {
  const s = fresh();
  for (const bad of [{ frequency: 'weekly', weekday: 7 }, { frequency: 'biweekly', anchor: '' }, { frequency: 'semimonthly', days: [5, 5] },
    { frequency: 'monthly', days: [32] }, { frequency: 'daily' }]) assert.throws(() => B.setPaySchedule(s, bad), B.BudgetError);
});

// ---------- Data from the first version ----------

test('upgrade: data saved by version 1 keeps every cent and setting', () => {
  const now = JSON.parse(JSON.stringify(sampleState(DAY)));
  const old = structuredClone(now);
  old.schemaVersion = 1;
  old.settings = { spendingEnvelopeId: 'env-spending', weekStartsOn: 2, paydayWeekday: 2, lastBackupAt: null };
  old.envelopes.forEach((e) => { delete e.cushion; });
  const s = B.readState(JSON.stringify(old));
  assert.deepEqual(s.history, now.history);
  assert.deepEqual(s.envelopes, now.envelopes);
  assert.deepEqual(s.settings.paySchedule, { frequency: 'weekly', weekday: 2 });
  assert.ok(ALL.every((f) => B.hasFeature(s, f)));
  assert.equal(s.settings.weekStartsOn, 2);
  assert.equal(B.upgrade(s), s); // doing it again changes nothing
  assert.throws(() => B.upgrade({ ...now, schemaVersion: 99 }), /newer version/);
});

test('saved data: damaged data is refused', () => {
  const s = sampleState(DAY);
  assert.deepEqual(B.readState(JSON.stringify(s)), JSON.parse(JSON.stringify(s)));
  for (const text of ['not json', '{"a":1}', 'null']) assert.throws(() => B.readState(text), B.BudgetError);
  const broken = (change) => {
    const copy = structuredClone(s);
    change(copy);
    assert.throws(() => B.readState(JSON.stringify(copy)), B.BudgetError);
  };
  broken((x) => { x.envelopes[0].balanceCents += 1; });
  broken((x) => { x.envelopes[0].balanceCents += 0.5; });
  broken((x) => { x.envelopes[0].color = 'red;"><script>'; });
  broken((x) => { x.history[0].envelopeId = 'nope'; });
  broken((x) => { delete x.categories; });
  broken((x) => { x.schemaVersion = 99; });
});
