import test from 'node:test';
import assert from 'node:assert/strict';
import * as B from '../js/engine.js';
import { newBudget, PRESETS, SUGGESTED } from '../js/seed.js';
import { defaultLook } from '../js/theme.js';
import { fullBudget, sampleState } from './sample.mjs';
import { formatMoney, parseMoney, toInput } from '../js/money.js';
import { addDays, dayIn, describeSchedule, isDate, nextMonth, nextPayday, todayISO, weekOf, weekday, periodOf } from '../js/dates.js';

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
  assert.deepEqual(['savings', 'bills', 'cushion', 'spending', 'business'].map((id) => bal(s, id)),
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
  put(s, 'bills', 20000);
  pay(s, 50000);
  assert.equal(bal(s, 'bills'), 20000);
  assert.equal(bal(s, 'business'), 5000);
  assert.equal(bal(s, 'spending'), 41000);
  checkBooks(s);
});

test('target cap: a nearly full pool takes only what it needs', () => {
  const s = fresh();
  put(s, 'bills', 18000);
  pay(s, 50000);
  assert.equal(bal(s, 'bills'), 20000);
  assert.equal(bal(s, 'business'), 3000);
});

test('target cap: in a 5-payday month the fifth share goes to Business Money', () => {
  const s = fresh('2027-07-01');
  for (const d of ['2027-07-02', '2027-07-09', '2027-07-16', '2027-07-23', '2027-07-30']) pay(s, 40000, { date: d });
  assert.equal(bal(s, 'bills'), 20000);
  assert.equal(bal(s, 'business'), 5000);
  B.runScheduledPayouts(s, '2027-08-01');
  assert.equal(bal(s, 'bills'), 0);
  checkBooks(s);
});

test('target cap: a check entered late still sees the pool as full on its own date', () => {
  const s = fresh();
  put(s, 'bills', 20000, '2026-12-18');
  B.runScheduledPayouts(s, '2027-01-02');
  pay(s, 40000, { date: '2026-12-25' });
  assert.equal(bal(s, 'bills'), 0);
  assert.equal(bal(s, 'business'), 5000);
});

test('payout: posts on the 1st, once, including weekends', () => {
  const s = fresh('2027-04-20');
  put(s, 'bills', 20000);
  assert.equal(B.runScheduledPayouts(s, '2027-04-30').length, 0);
  assert.equal(weekday('2027-05-01'), 6); // a Saturday
  const [entry] = B.runScheduledPayouts(s, '2027-05-01');
  assert.deepEqual([entry.date, entry.amountCents, entry.note, entry.shortfallCents], ['2027-05-01', -20000, 'Rent', 0]);
  assert.equal(B.runScheduledPayouts(s, '2027-05-01').length, 0);
  assert.equal(B.runScheduledPayouts(s, '2027-05-31').length, 0);
  assert.equal(bal(s, 'bills'), 0);
});

test('payout: catches up each missed 1st, across a new year', () => {
  const s = fresh('2026-11-20');
  put(s, 'bills', 20000, '2026-11-20');
  const posted = B.runScheduledPayouts(s, '2027-02-10');
  assert.deepEqual(posted.map((e) => e.date), ['2026-12-01', '2027-01-01', '2027-02-01']);
  assert.deepEqual(posted.map((e) => e.shortfallCents), [0, 20000, 20000]);
  assert.equal(bal(s, 'bills'), -40000);
  checkBooks(s);
});

test('payout: a short pool still pays and reports the shortfall', () => {
  const s = fresh();
  put(s, 'bills', 15000);
  const [entry] = B.runScheduledPayouts(s, '2027-01-03');
  assert.equal(entry.date, '2027-01-01');
  assert.equal(entry.shortfallCents, 5000);
  assert.equal(bal(s, 'bills'), -5000);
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
  assert.deepEqual(plan.choices.map((c) => c.envelopeId), ['env-savings', 'env-bills']);
  assert.throws(() => pay(s, 6000), B.BudgetError);
  assert.equal(s.history.length, 0);
});

test('small check: the chosen envelope gets less and nothing goes negative', () => {
  const s = fresh();
  pay(s, 6000, { shortIds: ['env-savings'] });
  assert.deepEqual(['savings', 'bills', 'spending'].map((id) => bal(s, id)), [1000, 5000, 0]);
  checkBooks(s);
});

test('small check: one envelope may not be enough, so a second is needed', () => {
  const s = fresh();
  assert.throws(() => pay(s, 2500, { shortIds: ['env-bills'] }), B.BudgetError);
  pay(s, 2500, { shortIds: ['env-bills', 'env-savings'] });
  assert.deepEqual(['savings', 'bills'].map((id) => bal(s, id)), [2500, 0]);
});

test('small check: the cushion amount can cause it and can be the one cut', () => {
  const s = fresh();
  assert.throws(() => pay(s, 9500, { cushion: 2000 }), B.BudgetError);
  pay(s, 9500, { cushion: 2000, shortIds: ['env-cushion'] });
  assert.equal(bal(s, 'cushion'), 500);
});

test('small check: works when the capped share is overflowing', () => {
  const s = fresh();
  put(s, 'bills', 18000);
  pay(s, 7000, { shortIds: ['env-bills'] });
  assert.deepEqual(['savings', 'bills', 'business'].map((id) => bal(s, id)), [4000, 20000, 1000]);
});

test('payday: undo puts balances back and keeps the record', () => {
  const s = fresh();
  pay(s, 50000);
  const [p] = B.listPaydays(s);
  assert.equal(p.totalCents, 50000);
  B.voidGroup(s, p.groupId);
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
  assert.equal(B.leftToSpend(s).cents, 1000 + 40000);
  assert.throws(() => B.saveEnvelope(s, null, { ...base, rule: { type: 'remainder' } }), /already gets/);
  assert.throws(() => B.archiveEnvelope(s, trip.id), /\$0\.00/);
  B.withdraw(s, { envelopeId: trip.id, amountCents: 1000, date: DAY, today: DAY });
  B.archiveEnvelope(s, trip.id);
  assert.equal(B.activeEnvelopes(s).length, 5);
  assert.throws(() => B.archiveEnvelope(s, 'env-business'), /sends its extra/);
  B.moveEnvelope(s, 'env-savings', -1);
  assert.equal(s.envelopes[0].id, 'env-savings');
});

test('spending list: week, category and totals', () => {
  const s = fresh();
  const buy = (amountCents, date, note, categoryId) => B.addPurchase(s, { amountCents, date, note, categoryId, today: DAY });
  buy(500, '2026-12-17', 'Protein bar at gym', 'cat-food');
  buy(700, '2026-12-18', 'Snacks', 'cat-food');
  buy(3100, '2026-12-18', 'Gas', 'cat-gas');
  const period = weekOf(DAY, 5);
  assert.equal(B.findPurchases(s, { period }).length, 2);
  assert.equal(B.findPurchases(s, { period, categoryId: 'cat-gas' }).length, 1);
  const sum = B.summarize(s, B.findPurchases(s, { period }));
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

const ALL = ['payday', 'payouts', 'weekly', 'reset'];
const KEYS = Object.keys(SUGGESTED);
const pick = (...keys) => keys.map((key) => ({ key }));
const subsets = (list) => Array.from({ length: 2 ** list.length }, (_, n) => list.filter((_, i) => n & (1 << i)));

test('setup: every mix of suggested envelopes works, with and without the extras', () => {
  for (const keys of subsets(KEYS)) {
    if (!keys.length) continue;
    for (const features of [[], ALL]) {
      const s = newBudget(DAY, { envelopes: pick(...keys), features });
      assert.deepEqual(s.envelopes.map((e) => e.name), keys.map((k) => SUGGESTED[k].name));
      assert.ok(s.envelopes.every((e) => e.balanceCents === 0 && e.targetCents === null && !e.rule?.amountCents));
      assert.equal(s.settings.spendingEnvelopeId, keys.includes('spending') ? 'env-spending' : null);
      assert.equal(B.hasFeature(s, 'cushion'), keys.includes('cushion'));
      B.checkState(s);
      assert.equal(B.pendingLeftover(s, DAY), null);
      assert.equal(B.runScheduledPayouts(s, '2028-01-01').length, 0);
    }
  }
});

test('setup: every mix of extras works, and the weekly reset needs weekly spending', () => {
  for (const features of subsets(ALL)) {
    const s = newBudget(DAY, { envelopes: pick('savings'), features });
    for (const f of ['payday', 'payouts', 'weekly']) assert.equal(B.hasFeature(s, f), features.includes(f));
    assert.equal(B.hasFeature(s, 'reset'), features.includes('reset') && features.includes('weekly'));
    B.checkState(s);
  }
});

test('setup: at least one envelope is required, and no particular one', () => {
  assert.throws(() => newBudget(DAY), /at least one envelope/);
  for (const key of KEYS) assert.equal(newBudget(DAY, { envelopes: pick(key) }).envelopes.length, 1);
  assert.throws(() => newBudget(DAY, { envelopes: [{ key: 'own0', name: ' ', color: '#123456' }] }), /name/);
});

test('setup: presets', () => {
  assert.deepEqual(PRESETS.empty.envelopes, []);
  assert.deepEqual(PRESETS.simple, { title: 'Simple starter', envelopes: ['savings', 'spending'], features: [] });
  assert.ok(ALL.every((f) => PRESETS.full.features.includes(f)));
  for (const p of Object.values(PRESETS)) assert.ok(p.envelopes.every((k) => SUGGESTED[k]));
});

test('setup: only one envelope, of your own, can take a whole paycheck and a purchase', () => {
  const s = newBudget(DAY, {
    envelopes: [{ key: 'own0', name: ' Trip ', color: '#123456', targetCents: 90000 }], features: ['payday'], leftoverKey: 'own0',
  });
  const [env] = s.envelopes;
  assert.deepEqual([env.name, env.targetCents, env.rule.type], ['Trip', 90000, 'remainder']);
  B.savePayday(s, { payCents: 10000, date: DAY, today: DAY });
  const buy = () => B.addPurchase(s, { amountCents: 500, date: DAY, note: 'Tea', categoryId: 'cat-food', today: DAY });
  buy();
  assert.equal(env.balanceCents, 9500);
  checkBooks(s);
});

test('setup: no Spending Power, so another envelope can get what is left', () => {
  const s = newBudget(DAY, {
    envelopes: [{ key: 'savings', payCents: 1100 }, { key: 'food' }], features: ['payday'], leftoverKey: 'food',
  });
  B.savePayday(s, { payCents: 10000, date: DAY, today: DAY });
  assert.deepEqual([bal(s, 'savings'), bal(s, 'food')], [1100, 8900]);
  const undecided = newBudget(DAY, { envelopes: pick('savings', 'food'), features: ['payday'] });
  assert.throws(() => B.savePayday(undecided, { payCents: 100, date: DAY, today: DAY }), /No envelope is set/);
});

test('setup: limits and overflow go where the person chose', () => {
  const s = newBudget(DAY, {
    envelopes: [{ key: 'fun', payCents: 3000, stopCents: 2000 }, { key: 'gas' }, { key: 'food' }], features: ['payday'], leftoverKey: 'food', overflowKey: 'gas',
  });
  B.savePayday(s, { payCents: 10000, date: DAY, today: DAY });
  assert.deepEqual([bal(s, 'fun'), bal(s, 'gas'), bal(s, 'food')], [2000, 1000, 7000]);
});

// ---------- Weekly reset ----------
// Weeks here run Friday to Thursday: Dec 18 to 24, 2026, then a new one from Dec 25.

const resetBudget = (cents = 5000, changes = {}) => {
  const s = newBudget(DAY, { envelopes: pick('spending', 'cushion'), features: ['weekly', 'reset'], weekStartsOn: 5, reset: { to: 'cushion' }, ...changes });
  if (cents) put(s, 'spending', cents, '2026-12-19');
  return s;
};
const total = (s) => s.envelopes.reduce((n, e) => n + e.balanceCents, 0);

test('weekly reset: asks only after the week ends, and moves nothing by itself', () => {
  const s = resetBudget();
  assert.equal(B.pendingLeftover(s, '2026-12-24'), null);
  const before = JSON.stringify(s);
  const p = B.pendingLeftover(s, '2026-12-25');
  assert.deepEqual(p, {
    period: { start: '2026-12-18', end: '2026-12-24' }, fromId: 'env-spending', toId: s.envelopes[1].id, leftoverCents: 5000, latePayCents: 0, suggestedCents: 5000,
  });
  assert.equal(JSON.stringify(s), before);
});

test('weekly reset: moves the money, logs it as Weekly leftover, asks once', () => {
  const s = resetBudget();
  B.settleLeftover(s, 5000, '2026-12-26');
  assert.deepEqual(s.envelopes.map((e) => e.balanceCents), [0, 5000]);
  const moved = s.history.filter((x) => x.type === 'leftover');
  assert.deepEqual(moved.map((x) => [x.note, x.date, x.amountCents]), [['Weekly leftover', '2026-12-24', -5000], ['Weekly leftover', '2026-12-24', 5000]]);
  assert.equal(B.pendingLeftover(s, '2026-12-31'), null);
  assert.throws(() => B.settleLeftover(s, 1, '2026-12-26'), /already taken care of/);
  assert.equal(B.lastLeftover(s, '2026-12-26').amountCents, 5000);
  checkBooks(s);
});

test('weekly reset: declining leaves the money and does not ask again that week', () => {
  const s = resetBudget();
  assert.equal(B.settleLeftover(s, 0, '2026-12-25'), null);
  assert.equal(s.history.length, 1);
  assert.equal(B.pendingLeftover(s, '2026-12-28'), null);
  assert.equal(B.pendingLeftover(s, '2027-01-01').leftoverCents, 5000); // asks again next week
});

test('weekly reset: a set amount, or any smaller amount, but never more than is left', () => {
  const s = resetBudget();
  B.setReset(s, { mode: 'fixed', amountCents: 2000 });
  assert.equal(B.pendingLeftover(s, '2026-12-25').suggestedCents, 2000);
  B.setReset(s, { mode: 'fixed', amountCents: 9000 });
  assert.equal(B.pendingLeftover(s, '2026-12-25').suggestedCents, 5000);
  assert.throws(() => B.settleLeftover(s, 5001, '2026-12-25'), /more than/);
  assert.throws(() => B.settleLeftover(s, -1, '2026-12-25'), B.BudgetError);
  assert.throws(() => B.setReset(s, { mode: 'fixed', amountCents: 0 }), /above/);
  B.settleLeftover(s, 1500, '2026-12-25');
  assert.deepEqual(s.envelopes.map((e) => e.balanceCents), [3500, 1500]);
});

test('weekly reset: a new paycheck is not leftover, and later spending is respected', () => {
  const s = resetBudget();
  put(s, 'spending', 40000, '2026-12-25');
  assert.equal(B.pendingLeftover(s, '2026-12-25').leftoverCents, 5000);
  B.withdraw(s, { envelopeId: 'env-spending', amountCents: 42000, date: '2026-12-25', today: '2026-12-25' });
  assert.equal(B.pendingLeftover(s, '2026-12-25').leftoverCents, 3000);
  B.withdraw(s, { envelopeId: 'env-spending', amountCents: 4000, date: '2026-12-25', today: '2026-12-25' });
  assert.equal(B.pendingLeftover(s, '2026-12-25').leftoverCents, 0); // overspent: nothing to move
});

test('weekly reset: several missed weeks are asked about once', () => {
  const s = resetBudget();
  assert.deepEqual(B.pendingLeftover(s, '2027-01-20').period, { start: '2027-01-08', end: '2027-01-14' });
  B.settleLeftover(s, 5000, '2027-01-20');
  assert.equal(B.pendingLeftover(s, '2027-01-20'), null);
  assert.equal(total(s), 5000);
});

test('weekly reset: undo puts both sides back and keeps the record', () => {
  for (const undo of [(s, g) => B.voidGroup(s, g), (s, g) => B.voidEntry(s, s.history.find((x) => x.groupId === g).id)]) {
    const s = resetBudget();
    const group = B.settleLeftover(s, 5000, '2026-12-25');
    const side = s.history.at(-1);
    assert.throws(() => B.editEntry(s, side.id, { amountCents: 1, date: DAY, note: 'x', today: '2026-12-25' }), /change together/);
    undo(s, group);
    assert.deepEqual(s.envelopes.map((e) => e.balanceCents), [5000, 0]);
    assert.ok(s.history.filter((x) => x.groupId === group).every((x) => x.voided));
    assert.equal(B.lastLeftover(s, '2026-12-25'), null);
    assert.equal(B.pendingLeftover(s, '2026-12-25'), null);
    checkBooks(s);
  }
});

test('weekly reset: with no cushion or no Spending Power, money can only stay', () => {
  const noCushion = resetBudget(5000, { envelopes: pick('spending') });
  assert.equal(B.pendingLeftover(noCushion, '2026-12-25').toId, null);
  assert.throws(() => B.settleLeftover(noCushion, 100, '2026-12-25'), /Choose which envelope/);
  B.settleLeftover(noCushion, 0, '2026-12-25');
  assert.equal(total(noCushion), 5000);

  const noSpending = resetBudget(0, { envelopes: pick('savings', 'cushion') });
  put(noSpending, 'savings', 5000, '2026-12-19');
  const p = B.pendingLeftover(noSpending, '2026-12-25');
  assert.deepEqual([p.fromId, p.leftoverCents], [null, 0]);
  B.settleLeftover(noSpending, 0, '2026-12-25');
  assert.equal(bal(noSpending, 'savings'), 5000);
  assert.equal(B.pendingLeftover(noSpending, '2026-12-25'), null);

  const same = resetBudget();
  same.settings.spendingEnvelopeId = same.envelopes[1].id; // spending straight from the cushion
  assert.equal(B.pendingLeftover(same, '2026-12-25').toId, null);
});

test('weekly reset: turning it on or moving the week start never sweeps an earlier week', () => {
  const s = resetBudget(5000, { features: [] });
  assert.equal(B.pendingLeftover(s, '2027-01-20'), null);
  B.setFeature(s, 'reset', true, '2027-01-20');
  assert.ok(B.hasFeature(s, 'weekly'));
  assert.equal(B.pendingLeftover(s, '2027-01-20'), null);
  B.setWeekStart(s, 1, '2027-01-20');
  assert.equal(B.pendingLeftover(s, '2027-01-24'), null);
  assert.equal(B.pendingLeftover(s, '2027-01-25').leftoverCents, 5000);
  B.setFeature(s, 'weekly', false, '2027-01-25');
  assert.equal(B.hasFeature(s, 'reset'), false);
});

// ---------- Where leftovers go ----------

test('leftover: goes to any envelope, asks each time, or stays', () => {
  for (const to of ['savings', 'fun', 'cushion', 'ask', 'leave']) {
    const s = resetBudget(5000, { envelopes: pick('spending', 'savings', 'fun', 'cushion'), reset: { to } });
    const p = B.pendingLeftover(s, '2026-12-25');
    if (to === 'leave') { assert.equal(p, null); continue; }
    if (to === 'ask') {
      assert.equal(p.toId, null);
      assert.throws(() => B.settleLeftover(s, 5000, '2026-12-25'), /Choose which envelope/);
      assert.throws(() => B.settleLeftover(s, 5000, '2026-12-25', 'env-spending'), /Choose which envelope/);
      B.settleLeftover(s, 5000, '2026-12-25', 'env-fun');
      assert.equal(bal(s, 'fun'), 5000);
    } else {
      B.settleLeftover(s, 5000, '2026-12-25');
      assert.equal(bal(s, to), 5000);
    }
    assert.equal(total(s), 5000);
    B.voidGroup(s, B.lastLeftover(s, '2026-12-25').groupId);
    assert.equal(bal(s, 'spending'), 5000);
    B.checkState(s);
  }
});

test('leftover: the choice can be changed for one move, and an archived choice falls back to asking', () => {
  const s = resetBudget(5000, { envelopes: pick('spending', 'savings', 'fun'), reset: { to: 'savings' } });
  B.settleLeftover(s, 1000, '2026-12-25', 'env-fun');
  assert.equal(bal(s, 'fun'), 1000);
  B.archiveEnvelope(s, 'env-savings');
  assert.equal(B.pendingLeftover(s, '2027-01-01').toId, null);
  assert.throws(() => B.settleLeftover(s, 1000, '2027-01-01'), /Choose which envelope/);
  B.checkState(s);
});

test('leftover: switching from "leave it" never sweeps earlier periods', () => {
  const s = resetBudget(5000, { reset: { to: 'leave' } });
  B.setLeftoverTo(s, 'ask', '2027-01-20');
  assert.equal(B.pendingLeftover(s, '2027-01-20'), null);
  assert.equal(B.pendingLeftover(s, '2027-01-22').leftoverCents, 5000);
  assert.throws(() => B.setLeftoverTo(s, 'env-nope', '2027-01-22'), B.BudgetError);
});

test('leftover: one envelope only, or no cushion, never breaks', () => {
  const one = resetBudget(5000, { envelopes: pick('spending') });
  assert.equal(one.settings.reset.to, 'ask');
  assert.equal(B.leftoverChoices(one).length, 0);
  B.settleLeftover(one, 0, '2026-12-25');
  assert.equal(bal(one, 'spending'), 5000);
  const noCushion = resetBudget(5000, { envelopes: pick('spending', 'food'), reset: {} });
  assert.deepEqual(B.leftoverChoices(noCushion).map((e) => e.id), ['env-food']);
});

test('leftover: only the Full example picks a destination', () => {
  assert.deepEqual(Object.values(PRESETS).map((p) => p.resetTo), [undefined, undefined, 'cushion']);
  assert.equal(newBudget(DAY, { envelopes: pick('spending', 'cushion'), features: ALL }).settings.reset.to, 'ask');
});

// ---------- Budget periods ----------

const SCHEDULES = {
  weekly: [{ frequency: 'weekly', weekday: 5 }, '2026-12-18', '2026-12-24'],
  biweekly: [{ frequency: 'biweekly', anchor: '2026-12-04' }, '2026-12-18', '2026-12-31'],
  semimonthly: [{ frequency: 'semimonthly', days: [15, 1] }, '2026-12-15', '2026-12-31'],
  monthly: [{ frequency: 'monthly', days: [10] }, '2026-12-10', '2027-01-09'],
};

test('periods: every schedule covers each day once, with no gaps', () => {
  const more = [[{ frequency: 'monthly', days: [31] }], [{ frequency: 'semimonthly', days: [30, 31] }], [{ frequency: 'biweekly', anchor: '2030-05-06' }]];
  for (const [schedule] of [...Object.values(SCHEDULES), ...more]) {
    for (let startsOn = 0; startsOn < 7; startsOn++) {
      let p = periodOf(schedule, startsOn, '2026-01-01');
      for (let d = '2026-01-01'; d < '2028-04-01'; d = addDays(d, 1)) {
        const now = periodOf(schedule, startsOn, d);
        assert.ok(now.start <= d && d <= now.end);
        if (now.start !== p.start) { assert.equal(now.start, addDays(p.end, 1)); p = now; }
        assert.deepEqual(now, p);
      }
    }
  }
});

test('periods: leftovers follow each pay schedule, and pay after the end is not leftover', () => {
  for (const [name, [paySchedule, start, end]] of Object.entries(SCHEDULES)) {
    const s = resetBudget(0, { features: ALL, paySchedule, leftoverKey: 'spending' });
    assert.deepEqual(B.budgetPeriod(s, DAY), { start, end }, name);
    put(s, 'spending', 5000, DAY);
    assert.equal(B.pendingLeftover(s, end), null, name);
    const next = addDays(end, 1);
    B.savePayday(s, { payCents: 28000, date: next, today: next });
    const p = B.pendingLeftover(s, next);
    assert.deepEqual([p.period, p.leftoverCents, p.latePayCents], [{ start, end }, 5000, 0], name);
    B.settleLeftover(s, 5000, next);
    assert.deepEqual([bal(s, 'spending'), s.history.at(-1).date, s.history.at(-1).note], [28000, end, 'Weekly leftover'], name);
    assert.equal(B.pendingLeftover(s, next), null);
  }
});

test('periods: pay in the last days of a period is pointed out', () => {
  const s = resetBudget(1000, { features: ALL, paySchedule: SCHEDULES.monthly[0], leftoverKey: 'spending' });
  B.savePayday(s, { payCents: 28000, date: '2027-01-08', today: '2027-01-08' });
  const p = B.pendingLeftover(s, '2027-01-10');
  assert.deepEqual([p.leftoverCents, p.latePayCents], [29000, 28000]);
});

test('periods: changing the schedule never sweeps an earlier period, saving the same one keeps the question', () => {
  const s = resetBudget();
  B.setPaySchedule(s, structuredClone(s.settings.paySchedule), '2026-12-25');
  assert.ok(B.pendingLeftover(s, '2026-12-25'));
  B.setPaySchedule(s, SCHEDULES.monthly[0], '2026-12-25');
  assert.equal(B.pendingLeftover(s, '2027-01-09'), null);
  assert.ok(B.pendingLeftover(s, '2027-01-10'));
});

// ---------- An envelope for each purchase ----------

test('purchases: each one picks its envelope, starting on the last one used', () => {
  const s = newBudget(DAY, { envelopes: pick('savings', 'spending', 'food') });
  assert.equal(B.defaultPurchaseEnvelope(s), 'env-spending');
  const buy = (envelopeId, amountCents) => B.addPurchase(s, { envelopeId, amountCents, date: DAY, note: 'Detailed note', categoryId: 'cat-food', today: DAY });
  const first = buy('env-food', 700);
  assert.deepEqual([bal(s, 'food'), bal(s, 'spending')], [-700, 0]);
  assert.equal(B.defaultPurchaseEnvelope(s), 'env-food');
  buy('env-savings', 300);
  assert.equal(B.findPurchases(s, { envelopeId: 'env-food' }).length, 1);
  assert.equal(B.findPurchases(s, { envelopeId: 'env-savings', categoryId: 'cat-gas' }).length, 0);
  assert.throws(() => buy('env-nope', 100), /Choose which envelope/);

  const edit = (changes) => B.editEntry(s, first.id, { amountCents: 700, date: DAY, note: 'Detailed note', categoryId: 'cat-food', today: DAY, ...changes });
  edit({ envelopeId: 'env-spending', amountCents: 900 });
  assert.deepEqual([bal(s, 'food'), bal(s, 'spending'), first.edits[0].envelopeId], [0, -900, 'env-food']);
  edit({ amountCents: 900 }); // no envelope given: it stays
  assert.equal(first.envelopeId, 'env-spending');
  B.archiveEnvelope(s, 'env-food');
  assert.throws(() => edit({ envelopeId: 'env-food' }), /Choose which envelope/);
  B.voidEntry(s, first.id);
  assert.equal(bal(s, 'spending'), 0);
  B.checkState(s);
});

test('purchases: a default never points at an archived envelope', () => {
  const s = newBudget(DAY, { envelopes: pick('savings', 'food') });
  assert.equal(B.defaultPurchaseEnvelope(s), 'env-savings');
  const x = B.addPurchase(s, { envelopeId: 'env-food', amountCents: 100, date: DAY, note: 'x', categoryId: 'cat-food', today: DAY });
  put(s, 'food', 100, DAY);
  B.archiveEnvelope(s, 'env-food');
  assert.equal(B.defaultPurchaseEnvelope(s), 'env-savings');
  assert.throws(() => B.editEntry(s, x.id, { envelopeId: 'env-savings', amountCents: 100, date: DAY, note: 'x', categoryId: 'cat-food', today: DAY }), /Bring Food back/);
});

// ---------- Optional features ----------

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
  const simple = newBudget(DAY, { envelopes: pick('savings', 'spending') });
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
  const s = newBudget('2026-12-18', { envelopes: pick('savings', 'spending'), features: ['payouts'] });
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
  const s = newBudget('2027-01-05', { envelopes: pick('savings', 'spending'), features: ['payouts'], payout: { name: 'X', amountCents: 100, dayOfMonth: 31, envelopeKey: 'savings' } });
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
  for (const list of ['people', 'tabEntries']) delete now[list]; // added in version 7
  delete now.settings.features.statements; // added in version 8
  delete now.settings.features.interest; // added in version 9
  delete now.debts; // added in version 10, with its switch
  delete now.settings.features.owing;
  delete now.plans; // added in version 11, with its switch
  delete now.settings.features.payoff;
  delete now.cash; // added in version 12, with its switches
  for (const f of ['cash', 'checklist', 'totals']) delete now.settings.features[f];
  delete now.settings.features.protect; // added in version 13
  delete now.settings.features.inout; // added in version 14, with its amounts
  delete now.settings.quickAmounts;
  const old = structuredClone(now);
  old.schemaVersion = 1;
  old.settings = { spendingEnvelopeId: 'env-spending', weekStartsOn: 2, paydayWeekday: 2, lastBackupAt: null };
  old.envelopes.forEach((e) => { delete e.cushion; });
  const s = B.readState(JSON.stringify(old));
  assert.equal(s.schemaVersion, B.SCHEMA_VERSION);
  assert.equal(s.settings.reset.to, 'ask');
  assert.equal(B.hasFeature(s, 'reset'), false); // an update never switches this on
  assert.deepEqual(s.history, now.history);
  assert.deepEqual(s.envelopes, now.envelopes);
  assert.deepEqual(s.settings.paySchedule, { frequency: 'weekly', weekday: 2 });
  assert.ok(['payday', 'payouts', 'weekly', 'cushion'].every((f) => B.hasFeature(s, f)));
  assert.equal(s.settings.weekStartsOn, 2);
  const two = structuredClone(now);
  two.schemaVersion = 2;
  delete two.settings.features.reset;
  delete two.settings.reset;
  assert.deepEqual(B.readState(JSON.stringify(two)).envelopes, now.envelopes);
  assert.equal(B.upgrade(s), s); // doing it again changes nothing
  assert.throws(() => B.upgrade({ ...now, schemaVersion: 99 }), /newer version/);
});

test('upgrade: version 3 keeps balances, and leftovers keep going to the cushion only if they did before', () => {
  const now = JSON.parse(JSON.stringify(sampleState(DAY)));
  for (const list of ['people', 'tabEntries']) delete now[list]; // added in version 7
  delete now.settings.features.statements; // added in version 8
  delete now.settings.features.interest; // added in version 9
  delete now.debts; // added in version 10, with its switch
  delete now.settings.features.owing;
  delete now.plans; // added in version 11, with its switch
  delete now.settings.features.payoff;
  delete now.cash; // added in version 12, with its switches
  for (const f of ['cash', 'checklist', 'totals']) delete now.settings.features[f];
  delete now.settings.features.protect; // added in version 13
  delete now.settings.features.inout; // added in version 14, with its amounts
  delete now.settings.quickAmounts;
  const three = (change = () => {}) => {
    const old = structuredClone(now);
    old.schemaVersion = 3;
    delete old.settings.appearance;
    delete old.settings.reset.to;
    change(old);
    return B.readState(JSON.stringify(old));
  };
  const cushion = now.envelopes.find((e) => e.cushion).id;
  const off = three();
  assert.deepEqual([off.history, off.envelopes, off.scheduledPayouts], [now.history, now.envelopes, now.scheduledPayouts]);
  assert.equal(off.settings.reset.to, 'ask');
  assert.deepEqual(off.settings.appearance, defaultLook());
  assert.equal(three((x) => { x.settings.features.reset = true; }).settings.reset.to, cushion);
  assert.equal(three((x) => { x.settings.features.reset = true; x.settings.spendingEnvelopeId = cushion; }).settings.reset.to, 'ask');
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
  broken((x) => { x.settings.reset.to = 'env-nope'; });
  broken((x) => { x.settings.appearance.accent = 'red;} body{'; });
  broken((x) => { x.settings.appearance.dim = 500; });
  broken((x) => { delete x.settings.appearance; });
});
