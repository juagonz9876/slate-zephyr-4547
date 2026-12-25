import test from 'node:test';
import assert from 'node:assert/strict';
import * as B from '../js/engine.js';
import { emptyState, sampleState } from '../js/seed.js';
import { formatMoney, parseMoney, toInput } from '../js/money.js';
import { addDays, isDate, nextMonth, todayISO, weekOf, weekday } from '../js/dates.js';

// Every amount in these tests is made up.
const DAY = '2026-12-18';
const SETUP = {
  paydayWeekday: 5, savingsCents: 4000, rentCents: 5000, rentTargetCents: 20000, payoutCents: 20000, payoutName: 'Rent',
};
const fresh = (today = DAY) => emptyState(today, SETUP);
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
  assert.deepEqual(['savings', 'rent', 'cushion', 'spending', 'business'].map((id) => bal(s, id)),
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

test('rent cap: a full pool sends its share to Business Money', () => {
  const s = fresh();
  put(s, 'rent', 20000);
  pay(s, 50000);
  assert.equal(bal(s, 'rent'), 20000);
  assert.equal(bal(s, 'business'), 5000);
  assert.equal(bal(s, 'spending'), 41000);
  checkBooks(s);
});

test('rent cap: a nearly full pool takes only what it needs', () => {
  const s = fresh();
  put(s, 'rent', 18000);
  pay(s, 50000);
  assert.equal(bal(s, 'rent'), 20000);
  assert.equal(bal(s, 'business'), 3000);
});

test('rent cap: in a 5-payday month the fifth share goes to Business Money', () => {
  const s = fresh('2027-07-01');
  for (const d of ['2027-07-02', '2027-07-09', '2027-07-16', '2027-07-23', '2027-07-30']) pay(s, 40000, { date: d });
  assert.equal(bal(s, 'rent'), 20000);
  assert.equal(bal(s, 'business'), 5000);
  B.runScheduledPayouts(s, '2027-08-01');
  assert.equal(bal(s, 'rent'), 0);
  checkBooks(s);
});

test('rent cap: a check entered late still sees the pool as full on its own date', () => {
  const s = fresh();
  put(s, 'rent', 20000, '2026-12-18');
  B.runScheduledPayouts(s, '2027-01-02');
  pay(s, 40000, { date: '2026-12-25' });
  assert.equal(bal(s, 'rent'), 0);
  assert.equal(bal(s, 'business'), 5000);
});

test('rent payout: posts on the 1st, once, including weekends', () => {
  const s = fresh('2027-04-20');
  put(s, 'rent', 20000);
  assert.equal(B.runScheduledPayouts(s, '2027-04-30').length, 0);
  assert.equal(weekday('2027-05-01'), 6); // a Saturday
  const [entry] = B.runScheduledPayouts(s, '2027-05-01');
  assert.deepEqual([entry.date, entry.amountCents, entry.note, entry.shortfallCents], ['2027-05-01', -20000, 'Rent', 0]);
  assert.equal(B.runScheduledPayouts(s, '2027-05-01').length, 0);
  assert.equal(B.runScheduledPayouts(s, '2027-05-31').length, 0);
  assert.equal(bal(s, 'rent'), 0);
});

test('rent payout: catches up each missed 1st, across a new year', () => {
  const s = fresh('2026-11-20');
  put(s, 'rent', 20000, '2026-11-20');
  const posted = B.runScheduledPayouts(s, '2027-02-10');
  assert.deepEqual(posted.map((e) => e.date), ['2026-12-01', '2027-01-01', '2027-02-01']);
  assert.deepEqual(posted.map((e) => e.shortfallCents), [0, 20000, 20000]);
  assert.equal(bal(s, 'rent'), -40000);
  checkBooks(s);
});

test('rent payout: a short pool still pays and reports the shortfall', () => {
  const s = fresh();
  put(s, 'rent', 15000);
  const [entry] = B.runScheduledPayouts(s, '2027-01-03');
  assert.equal(entry.date, '2027-01-01');
  assert.equal(entry.shortfallCents, 5000);
  assert.equal(bal(s, 'rent'), -5000);
});

test('rent payout: nothing posts until an amount is set up', () => {
  const s = emptyState('2026-11-20');
  assert.equal(B.runScheduledPayouts(s, '2027-02-10').length, 0);
  assert.equal(s.history.length, 0);
  s.scheduledPayouts[0].amountCents = 20000;
  assert.deepEqual(B.runScheduledPayouts(s, '2027-03-02').map((e) => e.date), ['2027-03-01']);
});

test('small check: refuses to save until an envelope is chosen', () => {
  const s = fresh();
  const plan = B.previewPayday(s, { payCents: 6000, date: DAY });
  assert.equal(plan.shortfallCents, 3000);
  assert.deepEqual(plan.choices.map((c) => c.envelopeId), ['env-savings', 'env-rent']);
  assert.throws(() => pay(s, 6000), B.BudgetError);
  assert.equal(s.history.length, 0);
});

test('small check: the chosen envelope gets less and nothing goes negative', () => {
  const s = fresh();
  pay(s, 6000, { shortIds: ['env-savings'] });
  assert.deepEqual(['savings', 'rent', 'spending'].map((id) => bal(s, id)), [1000, 5000, 0]);
  checkBooks(s);
});

test('small check: one envelope may not be enough, so a second is needed', () => {
  const s = fresh();
  assert.throws(() => pay(s, 2500, { shortIds: ['env-rent'] }), B.BudgetError);
  pay(s, 2500, { shortIds: ['env-rent', 'env-savings'] });
  assert.deepEqual(['savings', 'rent'].map((id) => bal(s, id)), [2500, 0]);
});

test('small check: the cushion amount can cause it and can be the one cut', () => {
  const s = fresh();
  assert.throws(() => pay(s, 9500, { cushion: 2000 }), B.BudgetError);
  pay(s, 9500, { cushion: 2000, shortIds: ['env-cushion'] });
  assert.equal(bal(s, 'cushion'), 500);
});

test('small check: works when the rent share is overflowing', () => {
  const s = fresh();
  put(s, 'rent', 18000);
  pay(s, 7000, { shortIds: ['env-rent'] });
  assert.deepEqual(['savings', 'rent', 'business'].map((id) => bal(s, id)), [4000, 20000, 1000]);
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

test('sample data is labeled and balanced on every possible start day', () => {
  for (let i = 0, d = '2026-12-01'; i < 400; i++, d = addDays(d, 1)) {
    const s = sampleState(d);
    checkBooks(s);
    assert.ok(s.isSample && s.history.every((h) => h.sample && h.date <= d));
    assert.ok(s.envelopes.every((e) => e.balanceCents >= 0), d);
    assert.equal(B.runScheduledPayouts(s, d).length, 0);
  }
});

test('reset clears money and history but keeps the setup', () => {
  const s = sampleState(DAY);
  B.resetToEmpty(s, DAY);
  assert.equal(s.history.length, 0);
  assert.equal(s.isSample, false);
  assert.ok(s.envelopes.every((e) => e.balanceCents === 0));
  assert.equal(s.envelopes.length, 5);
  assert.equal(B.runScheduledPayouts(s, DAY).length, 0);
  assert.equal(B.runScheduledPayouts(s, '2027-01-01').length, 1);
});

test('first run: every built-in amount is $0.00 until setup is filled in', () => {
  const s = emptyState(DAY);
  checkBooks(s);
  assert.ok(s.envelopes.every((e) => e.balanceCents === 0 && e.targetCents === null && !e.rule?.amountCents));
  assert.ok(s.scheduledPayouts.every((p) => p.amountCents === 0));
  pay(s, 50000);
  assert.equal(bal(s, 'spending'), 50000);
  const mine = fresh();
  assert.equal(B.getEnvelope(mine, 'env-savings').rule.amountCents, 4000);
  assert.equal(B.getEnvelope(mine, 'env-rent').targetCents, 20000);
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
