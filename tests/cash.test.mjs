// "Cash and bank", the payday checklist and "Total money": the split, running short, undo, and the check before every save. All names and amounts are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as B from '../js/engine.js';
import * as C from '../js/cash.js';
import * as D from '../js/debts.js';
import * as P from '../js/plans.js';
import * as T from '../js/tabs.js';
import * as V from '../js/views.js';
import * as W from '../js/cash-views.js';
import { newBudget } from '../js/seed.js';
import { sampleState } from './sample.mjs';

const DAY = '2026-12-18';
const on = { date: DAY, today: DAY };
const [RENT, FOOD, FUN, SAVE] = ['env-bills', 'env-food', 'env-fun', 'env-savings'];
const env = (s, id) => B.getEnvelope(s, id);
const split = (s, id) => { const { hand, bank } = C.placesOf(s, id); return [hand / 100, bank / 100, env(s, id).balanceCents / 100]; };
const left = (s) => B.leftToSpend(s).cents / 100;
const good = (s) => { B.checkState(JSON.parse(JSON.stringify(s))); for (const e of s.envelopes) { const p = C.placesOf(s, e.id); assert.equal(p.hand + p.bank, e.balanceCents, e.name); } };
const picture = (s) => JSON.stringify([s.envelopes.map((e) => split(s, e.id)), left(s)]);
const refused = (s, change, message) => {
  const copy = structuredClone(s);
  assert.throws(() => change(copy), (e) => e instanceof B.BudgetError && message.test(e.message), String(message));
};
/** What a change would say first. The budget isn't touched. */
const said = (s, change) => { const copy = structuredClone(s); change(copy); return C.notesOf(copy).map((n) => W.noteText(copy, n)); };
const buy = (s, envelopeId, amountCents, place) => B.addPurchase(s, { ...on, envelopeId, amountCents, note: 'Something', categoryId: 'cat-food', place });

/** Rent gets 600, Food 250 and Fun the rest of each paycheck. Food starts with 20 in hand and Fun with 10. */
function example() {
  const s = newBudget('2026-12-01', { envelopes: [{ key: 'bills', payCents: 60000 }, { key: 'food', payCents: 25000 }, { key: 'fun' }, { key: 'savings' }], features: ['payday'], leftoverKey: 'fun' });
  B.deposit(s, { ...on, envelopeId: FOOD, amountCents: 2000 });
  B.deposit(s, { ...on, envelopeId: FUN, amountCents: 1000 });
  B.setFeature(s, 'checklist', true, DAY);
  C.startCash(s, 'each', DAY, { [FOOD]: { kept: 'hand' }, [FUN]: { kept: 'hand' } });
  return s;
}
function paid(s = example()) {
  const [{ groupId }] = B.savePayday(s, { payCents: 100000, ...on });
  return [s, groupId];
}
const tick = (s, list, id) => C.tickEnvelope(s, list, id, { today: DAY });

// ---------- The four examples from the plan ----------

test('example 1: a paycheck with one envelope kept in the bank', () => {
  const s = example();
  assert.equal(left(s), 30);
  const [, list] = paid(s);
  assert.deepEqual([split(s, RENT), split(s, FOOD), split(s, FUN)], [[0, 600, 600], [20, 250, 270], [10, 150, 160]]);
  const { dueCents, rows } = C.checklistOf(s, list);
  assert.equal(dueCents, 40000);
  assert.deepEqual(rows.filter((r) => !r.cash).map((r) => r.envelope.id), [RENT]);
  assert.equal(left(s), 430);
  tick(s, list, FOOD);
  assert.equal(C.checklistOf(s, list).dueCents, 15000);
  tick(s, list, FUN);
  const { handCents, bankCents } = C.totalMoney(s, DAY);
  assert.deepEqual([handCents, bankCents, left(s)], [43000, 60000, 430]);
  assert.ok(C.checklistOf(s, list).done);
  assert.equal(C.unfinished(s).length, 0);
  good(s);
});

test('example 2: a purchase paid from cash with too little in hand', () => {
  const [s, list] = paid();
  assert.deepEqual(said(s, (c) => buy(c, FOOD, 3500, 'hand')), ['Only $20.00 of Food is in hand. The other $15.00 would come from the bank.']);
  const before = picture(s);
  const x = buy(s, FOOD, 3500, 'hand');
  assert.deepEqual(split(s, FOOD), [0, 235, 235]);
  assert.equal(left(s), 395);
  assert.equal(C.checklistOf(s, list).rows.find((r) => r.envelope.id === FOOD).dueCents, 23500);
  assert.deepEqual(said(s, (c) => buy(c, FOOD, 3500, 'hand')), ['No cash in hand for Food. $35.00 would come from the bank.']);
  B.voidEntry(s, x.id);
  assert.equal(picture(s), before);
  good(s);
});

test('example 3: undoing a tick, also after some of the cash was spent', () => {
  const [s, list] = paid();
  const before = picture(s);
  const m = tick(s, list, FOOD);
  assert.deepEqual(split(s, FOOD), [270, 0, 270]);
  assert.deepEqual(said(s, (c) => C.voidCash(c, m.id)), []);
  C.voidCash(s, m.id);
  assert.equal(picture(s), before);
  assert.equal(C.checklistOf(s, list).dueCents, 40000);
  C.undoCash(s, m.id);
  buy(s, FOOD, 3500, 'hand');
  assert.deepEqual(split(s, FOOD), [235, 0, 235]);
  assert.deepEqual(said(s, (c) => C.voidCash(c, m.id)), ['You put $250.00 in hand for Food, but $15.00 of it is already spent. Only $235.00 goes back to the bank.']);
  C.voidCash(s, m.id);
  assert.deepEqual(split(s, FOOD), [0, 235, 235]);
  C.undoCash(s, m.id);
  assert.deepEqual(split(s, FOOD), [235, 0, 235]);
  C.voidCash(s, m.id);
  tick(s, list, FOOD); // ticking again is the same as bringing it back
  assert.deepEqual(split(s, FOOD), [235, 0, 235]);
  assert.equal(s.cash.moves.filter((x) => x.kind === 'tick').length, 1);
  good(s);
});

test('example 4: Total money', () => {
  const [s, list] = paid();
  tick(s, list, FOOD);
  tick(s, list, FUN);
  assert.equal(C.totalMoney(s, DAY).owedCents, null);
  assert.doesNotMatch(String(W.totalPage(s, DAY)), /owed/i);
  B.setFeature(s, 'lending', true, DAY);
  const { personId } = T.lend(s, { ...on, newName: 'Sam', envelopeId: null, amountCents: 7500, note: 'From before' });
  assert.deepEqual(C.totalMoney(s, DAY), { handCents: 43000, bankCents: 60000, owedCents: 7500, allCents: 110500 });
  assert.equal(left(s), 430);
  T.addPayment(s, { ...on, personId, which: 'oldest', amountCents: 2500, toId: FUN, place: 'hand' });
  assert.deepEqual(C.totalMoney(s, DAY), { handCents: 45500, bankCents: 60000, owedCents: 5000, allCents: 110500 });
  assert.equal(left(s), 455);
  B.setFeature(s, 'owing', true, DAY);
  D.addDebt(s, { ...on, name: 'Zoë', totalCents: 99900 });
  const page = String(W.totalPage(s, DAY));
  assert.match(page, /\$1,105\.00[\s\S]*Cash in hand[\s\S]*\$455\.00[\s\S]*In the bank[\s\S]*\$600\.00[\s\S]*Owed to me[\s\S]*\$50\.00/);
  assert.doesNotMatch(page, /I owe|999/);
  good(s);
});

// ---------- Left to spend ----------

test('Left to spend is decided only by the envelope settings, never by cash or bank', () => {
  const [s, list] = paid();
  assert.equal(env(s, RENT).countsTowardSpendable, false);
  assert.equal(left(s), 430);
  // Rent stays out when it is kept in cash and in hand, because of its own setting.
  C.startCash(s, 'hand', DAY);
  assert.deepEqual([split(s, RENT), left(s)], [[600, 0, 600], 430]);
  // Food stays in when it is kept in the bank and all of it is there.
  C.startCash(s, 'bank', DAY);
  assert.deepEqual([split(s, FOOD), left(s)], [[0, 270, 270], 430]);
  env(s, FUN).kept = 'hand';
  tick(s, list, FUN);
  C.moveCash(s, { ...on, envelopeId: FOOD, to: 'hand', amountCents: 5000 });
  assert.equal(left(s), 430);
  // Only the existing setting moves it, and it works the same for bank money.
  B.setCounted(s, [FOOD, FUN, RENT]);
  assert.equal(left(s), 1030);
  B.setCounted(s, [RENT]);
  assert.equal(left(s), 600);
  // Every mix of settings gives the same answer whichever way each envelope is kept.
  for (let mask = 1; mask < 16; mask++) {
    const ids = s.envelopes.filter((_, i) => mask & (1 << i)).map((e) => e.id);
    B.setCounted(s, ids);
    const should = ids.reduce((n, id) => n + env(s, id).balanceCents, 0) / 100;
    for (const choice of ['hand', 'bank']) { C.startCash(s, choice, DAY); assert.equal(left(s), should); }
  }
  good(s);
});

// ---------- The switches and the quick start ----------

test('switches: each is off at first, turns on what it needs, and goes off with it', () => {
  const s = sampleState(DAY);
  const now = () => ['payday', ...C.CASH_SWITCHES].map((f) => B.hasFeature(s, f));
  B.setFeature(s, 'payday', false, DAY);
  assert.deepEqual(now(), [false, false, false, false]);
  B.setFeature(s, 'totals', true, DAY);
  assert.deepEqual(now(), [false, true, false, true]);
  B.setFeature(s, 'checklist', true, DAY);
  assert.deepEqual(now(), [true, true, true, true]);
  B.setFeature(s, 'payday', false, DAY);
  assert.deepEqual(now(), [false, true, false, true]);
  B.setFeature(s, 'checklist', true, DAY);
  B.setFeature(s, 'cash', false, DAY);
  assert.deepEqual(now(), [true, false, false, false]);
  good(s);
});

test('quick start: all in hand, all in bank, each one, or closed; new envelopes start the same way', () => {
  const fields = { name: 'Trip', color: '#123456', icon: '✈️', targetCents: null, countsTowardSpendable: false, withdrawalNeeds: null, rule: null };
  const start = (choice, each) => {
    const s = sampleState(DAY);
    B.setFeature(s, 'cash', true, DAY);
    if (choice) C.startCash(s, choice, DAY, each);
    good(s);
    return s;
  };
  for (const [choice, kept] of [['hand', 'hand'], ['bank', 'bank'], [null, 'bank'], ['each', 'bank']]) {
    const s = start(choice);
    assert.ok(s.envelopes.every((e) => C.keptIn(e) === kept && C.placesOf(s, e.id)[kept] === e.balanceCents), String(choice));
    assert.equal(C.keptIn(B.saveEnvelope(s, null, fields)), kept, `a new envelope after ${choice}`);
    assert.match(String(W.keptField(C.newKept(s))), new RegExp(`value="${kept}" selected`));
    assert.equal(C.keptIn(B.saveEnvelope(s, null, { ...fields, kept: 'bank' })), 'bank'); // it can still be changed on the form
    assert.equal(C.keptIn(B.saveEnvelope(s, null, { ...fields, kept: 'hand' })), 'hand');
  }
  const off = sampleState(DAY);
  assert.ok(!('kept' in B.saveEnvelope(off, null, fields)));
  const s = start('each', { 'env-savings': { kept: 'hand', handCents: 700 }, 'env-spending': { kept: 'bank', handCents: 300 } });
  assert.deepEqual([C.placesOf(s, 'env-savings').hand, C.placesOf(s, 'env-spending').hand], [700, 300]);
  refused(s, (c) => C.startCash(c, 'each', DAY, { 'env-savings': { kept: 'hand', handCents: 99999999 } }), /can’t be more than that/);
  // Off and on again asks again, so everything is in the bank until there is an answer.
  B.setFeature(s, 'cash', false, DAY);
  B.addPurchase(s, { ...on, envelopeId: 'env-savings', amountCents: 500, note: 'Meanwhile', categoryId: 'cat-food' });
  assert.ok(!('hand' in s.history.at(-1)));
  good(s);
  B.setFeature(s, 'cash', true, DAY);
  assert.ok(s.envelopes.every((e) => C.placesOf(s, e.id).hand === 0));
  good(s);
});

test('with every switch off, nothing about cash is saved or shown', () => {
  const s = sampleState(DAY);
  const text = JSON.stringify([s.history, s.envelopes]);
  assert.doesNotMatch(text, /"(place|hand|bank|kept)"/);
  assert.deepEqual(s.cash, { start: 'bank', moves: [], checklists: [] });
  const [e] = s.envelopes;
  const screens = [V.home(s, DAY), V.envelope(s, e.id, DAY, 99), V.purchaseSheet(s, DAY), V.moveSheet(s, e, 'in', DAY), V.moveSheet(s, e, 'out', DAY), V.transferSheet(s, e.id, DAY),
    V.envelopeSheet(s, e, [], []), ...s.history.map((x) => V.entrySheet(s, x, DAY))].join('');
  assert.doesNotMatch(screens, /name="(place|kept)"|in hand|in the bank|Total money|checklist/i);
  assert.deepEqual(C.notesOf(s), []);
});

// ---------- Every kind of money movement ----------

/** A budget with every feature on, some cash and some bank money. Each action changes money one way, and gives back how to undo it. */
function full() {
  const [s, list] = paid();
  for (const f of ['lending', 'interest', 'owing', 'payoff', 'payouts', 'reset', 'totals']) B.setFeature(s, f, true, DAY);
  s.settings.spendingEnvelopeId = FOOD;
  B.deposit(s, { ...on, envelopeId: SAVE, amountCents: 50000, place: 'bank' });
  B.deposit(s, { ...on, envelopeId: SAVE, amountCents: 3000, place: 'hand' });
  return [s, list];
}
const other = { hand: 'bank', bank: 'hand' };
function movements(place) {
  const loan = (s) => T.lend(s, { ...on, date: '2026-12-01', newName: 'Sam', envelopeId: SAVE, amountCents: 4000, note: 'Loan', place });
  const pay = (s, x, extra = {}) => T.addPayment(s, { ...on, personId: x.personId, which: 'oldest', amountCents: 1500, toId: 'source', place, ...extra });
  const debt = (s, extra = {}) => D.addDebt(s, { ...on, name: 'Zoë', totalCents: 9000, ...extra });
  const plan = (s) => P.addPlan(s, { name: 'Sofa', totalCents: 40000, start: '2026-12-11', months: 6, deadline: '2027-06-11', every: 'weekly', target: '2027-04-11', first: DAY, today: DAY });
  const entry = (make, edit) => ({ make, edit, remove: (s, x) => B.voidEntry(s, x.id), back: (s, x) => B.undoChange(s, x.id) });
  const tab = (make, edit) => ({ make, edit, remove: (s, x) => T.voidTabEntry(s, x.id), back: (s, x) => T.undoTabEntry(s, x.id) });
  const change = { ...on, note: 'Changed', categoryId: 'cat-food', place: other[place] };
  return {
    purchase: entry((s) => buy(s, SAVE, 4500, place), (s, x) => B.editEntry(s, x.id, { ...change, amountCents: 7000, envelopeId: FUN })),
    'a purchase, only its place changed': entry((s) => buy(s, SAVE, 4500, place), (s, x) => B.editEntry(s, x.id, { ...change, note: x.note, amountCents: 4500 })),
    'money added': entry((s) => B.deposit(s, { ...on, envelopeId: SAVE, amountCents: 800, place }), (s, x) => B.editEntry(s, x.id, { ...change, amountCents: 900 })),
    'money taken out': entry((s) => B.withdraw(s, { ...on, envelopeId: SAVE, amountCents: 5000, note: 'x', place }), (s, x) => B.editEntry(s, x.id, { ...change, amountCents: 100 })),
    transfer: entry((s) => B.transfer(s, { ...on, fromId: SAVE, toId: FOOD, amountCents: 4000, note: 'x', place }), (s, x) => B.editMove(s, x.id, { ...change, amountCents: 2000, fromId: FOOD, toId: RENT })),
    loan: tab(loan, (s, x) => T.editLend(s, x.id, { ...on, date: '2026-12-01', envelopeId: FUN, amountCents: 3500, note: 'y', place: other[place] })),
    gift: tab((s) => T.lend(s, { ...on, kind: 'gift', newName: 'Zoë', envelopeId: SAVE, amountCents: 3500, note: 'Flowers', place }), (s, x) => T.editLend(s, x.id, { ...on, envelopeId: SAVE, amountCents: 3500, note: 'Flowers', place: other[place] })),
    'a payment back': tab((s) => pay(s, loan(s)), (s, x) => T.editPayment(s, x.id, { ...on, which: 'oldest', amountCents: 1000, toId: FOOD, place: other[place] })),
    'a payment with interest': tab((s) => {
      const x = loan(s);
      T.addRate(s, x.personId, { kind: 'simple', percent: '10', per: 'year', from: '2026-12-01' });
      return pay(s, x);
    }, (s, x) => T.editPayment(s, x.id, { ...on, which: 'lent', amountCents: 1200, toId: FUN, place: other[place] })),
    'a payment with extra': { make: (s) => T.addPaymentWithExtra(s, { ...on, personId: loan(s).personId, which: 'oldest', amountCents: 6000, toId: 'source', extraToId: SAVE, place }),
      remove: (s, { payment, extra }) => { B.voidEntry(s, extra.id); T.voidTabEntry(s, payment.id); }, back: (s, { payment, extra }) => { B.undoChange(s, extra.id); T.undoTabEntry(s, payment.id); } },
    'a debt payment': { make: (s) => D.payDebt(s, debt(s).id, { ...on, amountCents: 5000, envelopeId: SAVE, place }), edit: (s, x) => D.editDebtEntry(s, x.id, { ...on, amountCents: 4000, envelopeId: FOOD, place: other[place] }),
      remove: (s, x) => D.voidDebtEntry(s, x.id), back: (s, x) => D.undoDebtEntry(s, x.id) },
    'borrowed cash': { make: (s) => debt(s, { cash: { envelopeId: SAVE, cents: 9000, place } }), edit: (s, x) => D.editDebt(s, x.id, { ...on, name: 'Zoë', totalCents: 9000, cash: { envelopeId: FOOD, cents: 8000, place: other[place] } }),
      remove: (s, x) => D.voidDebt(s, x.id), back: (s, x) => D.undoDebt(s, x.id) },
    'a plan payment': { make: (s) => P.payPlan(s, plan(s).id, { ...on, amountCents: 5000, envelopeId: SAVE, place }), edit: (s, x) => P.editPlanEntry(s, x.id, { ...on, amountCents: 5000, envelopeId: SAVE, place: other[place] }),
      remove: (s, x) => P.voidPlanEntry(s, x.id), back: (s, x) => P.undoPlanEntry(s, x.id) },
    'a cash move': { make: (s) => C.moveCash(s, { ...on, envelopeId: SAVE, to: place, amountCents: 2500 }), edit: (s, x) => C.editCash(s, x.id, { ...on, amountCents: 1000 }), remove: (s, x) => C.voidCash(s, x.id), back: (s, x) => C.undoCash(s, x.id) },
    'a tick': { make: (s) => tick(s, s.cash.checklists[0].paycheckId, FOOD), edit: (s, x) => C.editCash(s, x.id, { ...on, amountCents: 20000 }), remove: (s, x) => C.voidCash(s, x.id), back: (s, x) => C.undoCash(s, x.id) },
    'a recurring payout': entry((s) => { B.savePayout(s, null, { name: 'Music', amountCents: 5000, dayOfMonth: 20, envelopeId: SAVE }, DAY); return B.runScheduledPayouts(s, '2026-12-21')[0]; }, (s, x) => B.editEntry(s, x.id, { amountCents: 6000, note: 'z', date: '2026-12-20', today: '2026-12-21' })),
    'leftover money': entry((s) => { B.settleLeftover(s, 3000, '2027-01-08', SAVE); return s.history.at(-1); }, (s, x) => B.editMove(s, x.id, { amountCents: 2000, fromId: FOOD, toId: SAVE, today: '2027-01-08' })),
    'a paycheck': { make: (s) => B.savePayday(s, { payCents: 90000, ...on })[0], remove: (s, x) => B.voidGroup(s, x.groupId),
      back: (s, x) => s.history.filter((h) => h.groupId === x.groupId).forEach((h) => B.undoChange(s, h.id)) },
  };
}

test('in hand plus in bank is the balance after every kind of movement, edit, delete, undo and bring back', () => {
  for (const place of C.PLACES) {
    for (const [name, { make, edit, remove, back }] of Object.entries(movements(place))) {
      const [s] = full();
      const step = (what, act) => {
        const before = structuredClone(s);
        const result = act();
        assert.doesNotThrow(() => good(s), `${name}, ${place}: ${what}`);
        assert.ok(B.balancesHold(before, s), `${name}, ${place}: ${what}`);
        return result;
      };
      const x = step('make', () => make(s));
      const made = picture(s);
      step('delete', () => remove(s, x));
      step('bring back', () => back(s, x));
      assert.equal(picture(s), made, `${name}, ${place}: comes back the same`);
      if (!edit) continue;
      step('edit', () => edit(s, x));
      const edited = picture(s);
      step('undo the edit', () => back(s, x));
      assert.equal(picture(s), made, `${name}, ${place}: the edit is undone`);
      step('undo the undo', () => back(s, x));
      assert.equal(picture(s), edited, `${name}, ${place}: and done again`);
    }
  }
});

test('forced failures: a save is refused when any movement leaves cash and bank wrong', () => {
  const quiet = console.error;
  console.error = () => {};
  try {
    for (const [name, { make, edit, remove }] of Object.entries(movements('hand'))) {
      for (const act of [make, (s) => remove(s, make(s)), ...(edit ? [(s) => edit(s, make(s))] : [])]) {
        const [before] = full();
        const s = structuredClone(before);
        act(s);
        assert.ok(B.balancesHold(before, s), name);
        const changed = s.history.find((x) => x.hand !== undefined && JSON.stringify(x) !== JSON.stringify(before.history.find((o) => o.id === x.id)));
        const target = changed ?? s.cash.moves.at(-1);
        for (const key of ['hand', 'bank']) {
          const broken = structuredClone(s);
          [...broken.history, ...broken.cash.moves].find((x) => x.id === target.id)[key] += 1;
          assert.equal(B.balancesHold(before, broken), false, `${name}: ${key} is wrong by a cent`);
          assert.throws(() => B.readState(JSON.stringify(broken)), B.BudgetError);
        }
      }
    }
  } finally { console.error = quiet; }
});

test('the same steps give the same balances and Left to spend with the split on and off', () => {
  for (const place of C.PLACES) {
    for (const [name, { make, edit }] of Object.entries(movements(place))) {
      if (['a cash move', 'a tick'].includes(name)) continue;
      const results = [true, false].map((split_) => {
        const [s] = full();
        if (!split_) B.setFeature(s, 'cash', false, DAY);
        const x = make(s);
        edit?.(s, x);
        good(s);
        return JSON.stringify([s.envelopes.map((e) => e.balanceCents), left(s), s.history.map((h) => [h.type, h.envelopeId, h.amountCents, h.date])]);
      });
      assert.equal(results[0], results[1], `${name}, ${place}`);
    }
  }
});

// ---------- Many steps in a row, against a second calculator written on its own. Never make js/cash.js use it, or the other way around. ----------

test('4,000 random steps match a second calculator, and undoing the last one always goes back', () => {
  let seed = 7;
  const random = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  const ids = [RENT, FOOD, FUN, SAVE];
  const s = example();
  const cash = new Map(ids.map((id) => [id, C.placesOf(s, id).hand]));
  const bank = new Map(ids.map((id) => [id, C.placesOf(s, id).bank]));
  /** Pays from one pile, then the other, and lets the chosen pile go below zero only when both are empty. */
  const spend = (id, cents, place) => {
    const [mine, rest] = place === 'hand' ? [cash, bank] : [bank, cash];
    const first = Math.min(cents, Math.max(0, mine.get(id)));
    const second = Math.min(cents - first, Math.max(0, rest.get(id)));
    mine.set(id, mine.get(id) - (cents - second));
    rest.set(id, rest.get(id) - second);
    return place === 'hand' ? [cents - second, second] : [second, cents - second];
  };
  /** Money that comes in first fills whichever pile is below zero. */
  const gain = (id, h, b) => {
    cash.set(id, cash.get(id) + h);
    bank.set(id, bank.get(id) + b);
    if (cash.get(id) < 0 && bank.get(id) > 0) { const n = Math.min(-cash.get(id), bank.get(id)); cash.set(id, cash.get(id) + n); bank.set(id, bank.get(id) - n); }
    if (bank.get(id) < 0 && cash.get(id) > 0) { const n = Math.min(-bank.get(id), cash.get(id)); bank.set(id, bank.get(id) + n); cash.set(id, cash.get(id) - n); }
  };
  for (let i = 0; i < 4000; i++) {
    const [id, place, cents] = [ids[random(4)], C.PLACES[random(2)], 1 + random(9000)];
    const before = picture(s);
    let x;
    const kind = random(5);
    if (kind === 0) { x = buy(s, id, cents, place); spend(id, cents, place); }
    if (kind === 1) { x = B.deposit(s, { ...on, envelopeId: id, amountCents: cents, place }); gain(id, place === 'hand' ? cents : 0, place === 'bank' ? cents : 0); }
    if (kind === 2) {
      const to = ids[(ids.indexOf(id) + 1 + random(3)) % 4];
      x = B.transfer(s, { ...on, fromId: id, toId: to, amountCents: cents, place });
      gain(to, ...spend(id, cents, place));
    }
    if (kind >= 3) {
      const have = (place === 'hand' ? bank : cash).get(id);
      if (have <= 0) continue;
      const n = Math.min(have, cents);
      x = C.moveCash(s, { ...on, envelopeId: id, to: place, amountCents: n });
      const way = place === 'hand' ? n : -n;
      cash.set(id, cash.get(id) + way);
      bank.set(id, bank.get(id) - way);
    }
    for (const e of ids) assert.deepEqual(C.placesOf(s, e), { hand: cash.get(e), bank: bank.get(e) }, `step ${i}`);
    const after = picture(s);
    if (kind >= 3) { C.voidCash(s, x.id); assert.equal(picture(s), before); C.undoCash(s, x.id); } else { B.voidEntry(s, x.id); assert.equal(picture(s), before, `step ${i}`); B.undoChange(s, x.id); }
    assert.equal(picture(s), after);
    if (i % 50 === 49) { // keep it quick: start again from the same numbers
      good(s);
      const fresh = example();
      Object.assign(s, fresh);
      ids.forEach((e) => { cash.set(e, C.placesOf(s, e).hand); bank.set(e, C.placesOf(s, e).bank); });
    }
  }
});

// ---------- Paychecks and the checklist ----------

test('undoing a paycheck takes its ticks back, and undoing that brings both back', () => {
  const [s, list] = paid();
  const before = structuredClone(s);
  tick(s, list, FOOD);
  buy(s, FOOD, 3500, 'hand');
  const was = picture(s);
  const ids = s.history.filter((x) => x.groupId === list && !x.voided).map((x) => x.id);
  B.voidGroup(s, list);
  good(s);
  assert.deepEqual(split(s, FOOD), [0, -15, -15]);
  assert.equal(C.unfinished(s).length, 0);
  assert.equal(C.checklistOf(s, list), null);
  refused(s, (c) => C.undoCash(c, c.cash.moves.at(-1).id), /paycheck was deleted/);
  ids.forEach((id) => B.undoChange(s, id));
  good(s);
  assert.equal(picture(s), was);
  assert.equal(C.checklistOf(s, list).dueCents, 15000);
  // It also works while the switches are off, so nothing is left hanging.
  tick(before, list, FOOD);
  B.setFeature(before, 'cash', false, DAY);
  B.voidGroup(before, list);
  good(before);
});

test('the checklist: another amount, closing it, two paychecks, a changed envelope, and only new paychecks', () => {
  const [s, list] = paid();
  const m = C.tickEnvelope(s, list, FOOD, { amountCents: 20000, today: DAY });
  assert.deepEqual(split(s, FOOD), [220, 50, 270]);
  C.editCash(s, m.id, { ...on, amountCents: 25000 });
  assert.deepEqual(split(s, FOOD), [270, 0, 270]);
  refused(s, (c) => C.editCash(c, m.id, { ...on, amountCents: 25001 }), /only has \$250\.00 in the bank/);
  C.undoCash(s, m.id);
  assert.deepEqual(split(s, FOOD), [220, 50, 270]);
  assert.equal(C.unfinished(s)[0].dueCents, 15000);
  C.closeChecklist(s, list, true);
  assert.equal(C.unfinished(s).length, 0);
  good(s);
  C.closeChecklist(s, list, false);
  assert.equal(C.unfinished(s).length, 1);
  const [, second] = paid(s);
  assert.deepEqual(C.unfinished(s).map((x) => x.dueCents), [15000, 40000]);
  buy(s, FUN, 20000, 'bank'); // Fun has 300 in the bank, for two checklists of 150
  assert.deepEqual(C.unfinished(s).map((x) => x.rows.find((r) => r.envelope.id === FUN).dueCents), [10000, 0]);
  delete env(s, FUN).kept;
  assert.equal(C.checklistOf(s, second).rows.find((r) => r.envelope.id === FUN).cash, false);
  B.setFeature(s, 'checklist', false, DAY);
  paid(s);
  assert.equal(s.cash.checklists.length, 2);
  good(s);
  const page = String(W.checklistPage(s, second, DAY));
  assert.match(page, /Stays in the bank[\s\S]*Bills/);
  assert.equal(page.match(/type="checkbox"/g).length, 1);
});

test('forms: "Paid from" starts on how the envelope is kept, and only the shown amounts can move', () => {
  const [s] = paid();
  const chosen = (html) => String(html).match(/<select name="place"[\s\S]*?value="(\w+)" selected/)[1];
  assert.equal(chosen(W.placeField(s, FOOD)), 'hand');
  assert.equal(chosen(W.placeField(s, RENT)), 'bank');
  const x = buy(s, FOOD, 100, 'bank');
  assert.equal(chosen(V.entrySheet(s, x, DAY)), 'bank');
  assert.equal(chosen(V.entrySheet(s, s.history[0], DAY)), 'bank'); // from before the split
  B.saveQuickAdd(s, null, { name: 'Coffee', amountCents: 450, envelopeId: FOOD, categoryId: 'cat-food', note: '' });
  assert.equal(B.quickPurchase(s, s.quickAdds[0].id, DAY).place, 'hand');
  refused(s, (c) => C.moveCash(c, { ...on, envelopeId: RENT, to: 'bank', amountCents: 1 }), /only has \$0\.00 in hand/);
  refused(s, (c) => C.moveCash(c, { ...on, envelopeId: FOOD, to: 'hand', amountCents: 0 }), /above \$0\.00/);
  refused(s, (c) => C.moveCash(c, { ...on, date: '2026-12-19', envelopeId: FOOD, to: 'hand', amountCents: 1 }), /future/);
  good(s);
});

test('a reset clears the moves and checklists', () => {
  const [s, list] = paid();
  tick(s, list, FOOD);
  B.resetToEmpty(s, DAY);
  assert.deepEqual([s.cash.moves, s.cash.checklists], [[], []]);
  good(s);
});

test('damaged cash and bank data is never saved or restored', () => {
  const [s, list] = paid();
  const m = tick(s, list, FOOD);
  const x = buy(s, FOOD, 500, 'hand');
  B.editEntry(s, x.id, { ...on, amountCents: 600, note: 'y', categoryId: 'cat-food', place: 'bank' });
  C.editCash(s, m.id, { ...on, amountCents: 100 });
  good(s);
  const move = (c) => c.cash.moves.find((v) => v.id === m.id);
  const entry = (c) => c.history.find((v) => v.id === x.id);
  const damages = {
    'no record': (c) => { delete c.cash; },
    'a switch missing': (c) => { delete c.settings.features.totals; },
    'a checklist without the split': (c) => { c.settings.features.cash = false; },
    'a checklist without paydays': (c) => { c.settings.features.payday = false; },
    'a wrong start': (c) => { c.cash.start = 'sofa'; },
    'a wrong kept': (c) => { c.envelopes[0].kept = 'sofa'; },
    'an uneven move': (c) => { move(c).hand += 1; },
    'half a cent': (c) => { move(c).hand += 0.5; move(c).bank -= 0.5; },
    'a move without an envelope': (c) => { move(c).envelopeId = 'gone'; },
    'a move of nothing': (c) => { move(c).cents = 0; },
    'a move of an unknown kind': (c) => { move(c).kind = 'x'; },
    'a wrong date': (c) => { move(c).date = 'x'; },
    'a wrong earlier version': (c) => { move(c).edits[0].hand += 1; },
    'a tick twice': (c) => { c.cash.moves.push({ ...move(c), id: 'copy' }); },
    'the same move twice': (c) => { c.cash.moves.push({ ...move(c) }); },
    'a tick without its paycheck': (c) => { move(c).paycheckId = 'gone'; },
    'a checklist without its paycheck': (c) => { c.cash.checklists.push({ paycheckId: 'gone' }); },
    'a tick without its checklist': (c) => { c.cash.checklists = []; },
    'parts that don’t make the amount': (c) => { entry(c).hand += 1; },
    'half the parts': (c) => { delete entry(c).bank; },
    'an unknown place': (c) => { entry(c).place = 'sofa'; },
    'a place without parts': (c) => { delete entry(c).hand; delete entry(c).bank; },
    'wrong parts in an earlier version': (c) => { entry(c).edits[0].bank += 1; },
    'a wrong balance': (c) => { c.envelopes[0].balanceCents += 1; },
  };
  const quiet = console.error;
  console.error = () => {};
  try {
    for (const [name, damage] of Object.entries(damages)) {
      const c = structuredClone(s);
      damage(c);
      assert.equal(B.balancesHold(s, c), false, name);
      assert.throws(() => B.readState(JSON.stringify(c)), B.BudgetError, name);
    }
  } finally { console.error = quiet; }
});
