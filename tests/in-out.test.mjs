// "Add or take out money": one envelope, several at once, and everything that can happen to those entries afterwards.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as B from '../js/engine.js';
import * as C from '../js/cash.js';
import * as D from '../js/debts.js';
import * as P from '../js/plans.js';
import * as T from '../js/tabs.js';
import * as V from '../js/views.js';
import * as IO from '../js/in-out.js';
import { newBudget } from '../js/seed.js';
import { releases } from '../tools/releases.mjs';

const DAY = '2026-12-18';
const on = { date: DAY, today: DAY };
const [WORK, FOOD, SAVE] = ['env-business', 'env-food', 'env-savings'];
const IDS = [WORK, FOOD, SAVE];
const bal = (s) => IDS.map((id) => B.getEnvelope(s, id).balanceCents);
const list = (...cents) => cents.map((amountCents, i) => ({ envelopeId: IDS[i], amountCents }));

/** Work has $500.00 and wants a reason, Food has $60.00, Savings has $100.00. Everything asked for is on, with something in it. */
function budget(features = []) {
  const s = newBudget('2026-12-01', { envelopes: [{ key: 'business' }, { key: 'food' }, { key: 'savings', payCents: 1000 }] });
  B.saveEnvelope(s, WORK, { ...B.getEnvelope(s, WORK), withdrawalNeeds: 'reason', rule: { type: 'remainder' } });
  B.setFeature(s, 'inout', true, DAY);
  for (const f of features) B.setFeature(s, f, true, DAY);
  if (features.includes('cash')) C.startCash(s, 'each', DAY, { [FOOD]: { kept: 'hand', handCents: null } });
  if (features.includes('protect')) B.saveEnvelope(s, SAVE, { ...B.getEnvelope(s, SAVE), protected: true });
  [50000, 6000, 10000].forEach((amountCents, i) => B.deposit(s, { ...on, envelopeId: IDS[i], amountCents }));
  if (features.includes('payday')) B.savePayday(s, { ...on, payCents: 4000 });
  if (features.includes('lending')) T.lend(s, { ...on, newName: 'Sam', envelopeId: WORK, amountCents: 300, note: 'Lunch' });
  if (features.includes('owing')) D.payDebt(s, D.addDebt(s, { ...on, name: 'Phone', totalCents: 2000, cash: null }).id, { ...on, amountCents: 200, envelopeId: WORK });
  if (features.includes('payoff')) {
    const plan = P.addPlan(s, { name: 'Sofa', totalCents: 6000, start: '2026-11-30', months: 6, deadline: '2027-05-30', every: 'monthly', target: '2027-04-30', first: '2026-12-30', today: DAY });
    P.payPlan(s, plan.id, { ...on, amountCents: 100, envelopeId: WORK });
  }
  B.checkState(s);
  return s;
}

/** Makes a change the way the app does: on a copy, checked before it counts. */
function commit(s, change) {
  const draft = structuredClone(s);
  const result = change(draft);
  assert.ok(B.balancesHold(s, draft), 'the balance check');
  B.checkState(draft);
  for (const e of draft.envelopes) assert.equal(draft.history.reduce((n, x) => n + (x.envelopeId === e.id ? x.amountCents : 0), 0), e.balanceCents);
  return [draft, result];
}
const warn = (s, change, how) => { const draft = structuredClone(s); change(draft); return V.warningFor(s, draft, how); };

// Each of these is turned on and off with every combination of the others.
const SETS = [['cash'], ['payday'], ['protect'], ['weekly', 'reset'], ['lending', 'owing', 'payoff']];
test('A and B: add, take out, edit, delete, undo, Undo all and Bring it back, with every mix of the other features', () => {
  for (let mix = 0; mix < 2 ** SETS.length; mix++) {
    const features = SETS.flatMap((set, i) => (mix & (1 << i) ? set : []));
    let s = budget(features);
    const start = bal(s);
    const others = JSON.stringify([s.people, s.tabEntries, s.debts, s.plans, B.listPaydays(s)]);
    const spent = B.summarize(s, B.findPurchases(s)).totalCents;
    const step = (change, want) => { let result; [s, result] = commit(s, change); assert.deepEqual(bal(s), want.map((n, i) => start[i] + n), `${features}`); return result; };
    const entry = (id) => s.history.find((x) => x.id === id);

    // A: one envelope
    const added = step((d) => B.deposit(d, { ...on, envelopeId: FOOD, amountCents: 2000, note: '' }), [0, 2000, 0]);
    assert.ok(!('groupId' in added));
    const out = step((d) => B.withdraw(d, { ...on, envelopeId: WORK, amountCents: 500, note: 'Stamps' }), [-500, 2000, 0]);
    step((d) => B.editEntry(d, added.id, { ...on, amountCents: 2500, note: 'More', envelopeId: FOOD }), [-500, 2500, 0]);
    step((d) => B.undoChange(d, added.id), [-500, 2000, 0]);
    step((d) => B.voidEntry(d, out.id), [0, 2000, 0]);
    step((d) => B.undoChange(d, out.id), [-500, 2000, 0]);
    step((d) => { B.voidEntry(d, out.id); B.voidEntry(d, added.id); }, [0, 0, 0]);

    // B: several, both ways
    for (const [dir, sign] of [['in', 1], ['out', -1]]) {
      const before = s.history.length;
      const made = step((d) => B.moveSeveral(d, { ...on, dir, amounts: list(1000, 2000, 3000), note: 'Together' }), [1000 * sign, 2000 * sign, 3000 * sign]);
      assert.equal(s.history.length, before + 3);
      assert.deepEqual(made.map((x) => [x.type, x.amountCents, x.note]), [1000, 2000, 3000].map((n) => [dir === 'in' ? 'deposit' : 'withdrawal', n * sign, 'Together']));
      assert.equal(new Set(made.map((x) => x.groupId)).size, 1);
      const [a, b, c] = made.map((x) => x.id);
      step((d) => B.editEntry(d, a, { ...on, amountCents: 1500, note: 'Changed', envelopeId: WORK }), [1500 * sign, 2000 * sign, 3000 * sign]);
      step((d) => B.voidEntry(d, b), [1500 * sign, 0, 3000 * sign]);
      const live = B.batchOf(s, entry(a)).filter((x) => !x.voided).map((x) => x.id);
      assert.deepEqual(live, [a, c]);
      step((d) => live.forEach((id) => B.voidEntry(d, id)), [0, 0, 0]); // Undo all
      step((d) => live.forEach((id) => B.undoChange(d, id)), [1500 * sign, 0, 3000 * sign]); // Undo, in the message after it
      step((d) => B.undoChange(d, b), [1500 * sign, 2000 * sign, 3000 * sign]); // Bring it back
      step((d) => B.editEntry(d, c, { ...on, amountCents: 3000, note: 'Reason', envelopeId: FOOD }), [1500 * sign, 5000 * sign, 0]);
      step((d) => [a, b, c].forEach((id) => B.voidEntry(d, id)), [0, 0, 0]);
      assert.equal(s.history.length, before + 3); // never removed
    }
    assert.equal(JSON.stringify([s.people, s.tabEntries, s.debts, s.plans, B.listPaydays(s)]), others);
    assert.equal(B.summarize(s, B.findPurchases(s)).totalCents, spent); // never a purchase
    if (!features.includes('cash')) assert.doesNotMatch(JSON.stringify(s.history), /"(hand|bank|place)"/);
    assert.equal(JSON.stringify(B.readState(JSON.stringify(s))), JSON.stringify(s)); // and it opens again from a backup
  }
});

test('B: all or nothing, also when it fails halfway', () => {
  const s = budget(['cash']);
  const text = JSON.stringify(s);
  const go = (amounts, more = {}) => (d) => B.moveSeveral(d, { ...on, dir: 'in', amounts, ...more });
  const refused = [
    [go(list(1000, 2000, 0)), /Savings/], [go(list(1000, -5, 100)), /Food/], [go(list(1, 2.5, 3)), /Food/], [go([]), /at least one/],
    [go([...list(1, 2), list(3)[0]]), /only once/], [go(list(1, 2), { date: '2026-12-19' }), /future/], [go(list(1, 2, 3), { dir: 'out' }), /needs a reason/],
    [go([...list(1, 2), { envelopeId: 'gone', amountCents: 1 }]), /no longer exists/], [go(list(1), { dir: 'both' }), B.BudgetError],
  ];
  for (const [change, message] of refused) { // checked before the first entry, so not even a copy is half done
    const d = structuredClone(s);
    assert.throws(() => change(d), message);
    assert.equal(JSON.stringify(d), text);
  }
  const archived = structuredClone(s);
  B.withdraw(archived, { ...on, envelopeId: SAVE, amountCents: 10000 });
  B.archiveEnvelope(archived, SAVE);
  assert.throws(() => go(list(1, 2, 3))(archived), /Choose an envelope/);
  // The third envelope breaks after the first two were already written: only the copy is half done, and it is thrown away.
  let half;
  assert.throws(() => commit(s, (d) => { half = d; Object.freeze(d.envelopes.find((e) => e.id === SAVE)); go(list(1000, 2000, 3000))(d); }), TypeError);
  assert.deepEqual(bal(half), [51000, 8000, 10000]);
  assert.equal(JSON.stringify(s), text);
  const quiet = console.error;
  console.error = () => {};
  try { assert.equal(B.balancesHold(s, Object.assign(structuredClone(s), { envelopes: half.envelopes })), false); } finally { console.error = quiet; } // the balance check would refuse it too
});

test('B: one box is an ordinary entry, and transfers and paychecks are never a batch', () => {
  const s = budget(['payday']);
  const [one] = B.moveSeveral(s, { ...on, dir: 'in', amounts: list(700) });
  assert.ok(!('groupId' in one));
  const half = B.transfer(s, { ...on, fromId: FOOD, toId: SAVE, amountCents: 100 });
  for (const x of [one, half, s.history.find((h) => h.type === 'payday')]) assert.deepEqual([B.batchOf(s, x), String(IO.undoAllPart(s, x))], [[], '']);
});

test('warnings: one question for every envelope below zero, protected or short of cash', () => {
  const s = budget(['cash', 'protect']);
  const out = (...cents) => (d) => B.moveSeveral(d, { ...on, dir: 'out', amounts: list(...cents), note: 'x' });
  const both = warn(s, out(60000, 7000));
  assert.equal(both.title, 'Envelopes will go below zero');
  assert.match(both.message, /Business Money has \$500\.00 now and would end at −\$100\.00\. Food has \$60\.00 now and would end at −\$10\.00/);
  const all = warn(s, out(60000, 100, 200));
  assert.match(all.message, /Savings is protected\. \$2\.00 would leave it/);
  assert.match(all.message, /Business Money has \$500\.00 now and would end at −\$100\.00/);
  assert.equal(warn(s, out(100, 100)), null);
  assert.equal(warn(s, (d) => B.moveSeveral(d, { ...on, dir: 'in', amounts: list(1, 2, 3) })), null);
  assert.match(warn(s, (d) => B.withdraw(d, { ...on, envelopeId: FOOD, amountCents: 100, place: 'bank' })).message, /bank/i); // Food is kept in cash
  // Undoing an addition after the money was spent
  const made = B.moveSeveral(s, { ...on, dir: 'in', amounts: list(100, 200) });
  B.withdraw(s, { ...on, envelopeId: FOOD, amountCents: 6100 });
  assert.match(warn(s, (d) => made.forEach((x) => B.voidEntry(d, x.id)), { fixing: true }).title, /Food will go below zero/);
});

test('cash and bank: each envelope in B uses its normal place, and A can choose', () => {
  const s = budget(['cash']);
  const made = B.moveSeveral(s, { ...on, dir: 'in', amounts: list(1000, 2000) });
  assert.deepEqual(made.map((x) => [x.hand, x.bank]), [[0, 1000], [2000, 0]]);
  const x = B.deposit(s, { ...on, envelopeId: WORK, amountCents: 300, place: 'hand' });
  assert.deepEqual([x.hand, x.bank], [300, 0]);
  B.checkState(s);
});

test('quick amounts: start fixed, can be changed, and damaged ones are refused', () => {
  const s = budget();
  assert.deepEqual(s.settings.quickAmounts, [500, 1000, 2000, 5000, 10000]);
  B.setQuickAmounts(s, [2500, 700]);
  assert.deepEqual(s.settings.quickAmounts, [700, 2500]);
  B.checkState(s);
  for (const bad of [[], [0], [-5], [NaN], [1.5], [500, 500], [1, 2, 3, 4, 5, 6, 7]]) assert.throws(() => B.setQuickAmounts(s, bad), B.BudgetError);
  assert.deepEqual(s.settings.quickAmounts, [700, 2500]);
  for (const damage of [(x) => { x.quickAmounts = []; }, (x) => { x.quickAmounts = ['5']; }, (x) => { delete x.quickAmounts; }, (x) => { x.features.inout = 'yes'; }]) {
    const d = structuredClone(s);
    damage(d.settings);
    assert.throws(() => B.checkState(d));
  }
  assert.match(String(IO.quickAmountRow(s)), /\$7, \$25</);
  assert.equal(String(IO.quickAmountsSheet(s)).match(/name="quick"/g).length, 6);
});

test('screens: A and B say which way the money goes, and what will happen', () => {
  const s = budget(['cash']);
  const draft = { ...IO.newDraft(), envelopeId: FOOD, amount: '20' };
  assert.deepEqual(IO.oneSays(s, draft), { button: 'Add $20.00 to Food', after: 'Food goes to $80.00.' });
  assert.deepEqual(IO.oneSays(s, { ...draft, dir: 'out' }), { button: 'Take $20.00 from Food', after: 'Food goes to $40.00.' });
  assert.equal(IO.oneSays(s, { ...draft, amount: 'abc' }).button, 'Add money');
  const one = String(IO.onePage(s, draft, DAY));
  assert.match(one, /value="env-food" checked/);
  assert.match(one, /data-cents="2000" aria-pressed="true">\$20</);
  assert.match(one, /Goes to/);
  assert.match(String(IO.onePage(s, IO.newDraft(), DAY)), /id="in-out-place" hidden/);
  const several = (dir, amounts) => ({ ...IO.newDraft(dir), amounts });
  assert.match(String(IO.severalPage(s, several('in', {}), DAY)), /Every box adds money\.[\s\S]*cash or bank/);
  const out = String(IO.severalPage(s, several('out', { [WORK]: '5', [FOOD]: '1.50' }), DAY));
  for (const words of [/Every box takes money out\./, /\$500\.00 → \$495\.00/, />Reason</, /Take \$6\.50 from 2 envelopes/, /won’t count in Spending/, /<details class="fold" open/]) assert.match(out, words);
  const { good, bad } = IO.readSeveral(s, several('in', { [WORK]: ' ', [FOOD]: '0', [SAVE]: 'x' }));
  assert.deepEqual([good.length, bad.map((x) => x.env.name)], [0, ['Food', 'Savings']]);
  // With one envelope there is nothing to pick.
  const single = newBudget(DAY, { envelopes: [{ key: 'food' }] });
  assert.equal(IO.oneSays(single, { ...IO.newDraft(), amount: '5' }).button, 'Add $5.00 to Food');
  assert.doesNotMatch(String(IO.onePage(single, IO.newDraft(), DAY)), /several-at-once/);
  const odd = budget();
  odd.envelopes[1].name = '"><img src=x>';
  assert.doesNotMatch(String(IO.onePage(odd, { ...draft, note: '"><img src=x>' }, DAY)) + IO.severalPage(odd, several('in', { [FOOD]: '"><img' }), DAY), /<img/);
});

test('switched off: no button, no quick amounts and no Undo all, and nothing saved is lost', () => {
  const s = budget();
  const [x] = B.moveSeveral(s, { ...on, dir: 'in', amounts: list(100, 200) });
  const seen = () => [V.home(s, DAY), V.settingsPage(s, 'envelopes', DAY), V.entrySheet(s, x, DAY)].map((p) => /in-out|quick-amounts|undo-all/.test(String(p)));
  assert.deepEqual(seen(), [true, true, true]);
  const before = JSON.stringify([s.history, s.envelopes, s.settings.quickAmounts]);
  B.setFeature(s, 'inout', false, DAY);
  assert.deepEqual(seen(), [false, false, false]);
  assert.equal(JSON.stringify([s.history, s.envelopes, s.settings.quickAmounts]), before);
  for (const { state } of releases) assert.doesNotMatch(String(V.home(B.openSaved(JSON.stringify(state)), DAY)), state.settings.features.inout ? /^$/ : /in-out/);
  const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  for (const page of ['add-or-take-out', 'several-at-once']) assert.match(app, new RegExp(`'${page}': \\(\\) => B\\.hasFeature\\(state, 'inout'\\)`));
});
