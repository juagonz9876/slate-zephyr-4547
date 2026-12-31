// "I owe": debts, payments, payment dates, forgiven amounts, undo, and the check before every save. All names and amounts are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as B from '../js/engine.js';
import * as D from '../js/debts.js';
import * as V from '../js/views.js';
import * as W from '../js/debt-views.js';
import { newBudget } from '../js/seed.js';
import { findEntries } from '../js/search.js';

const DAY = '2026-12-18';
const [SAVE, SPEND, FUN] = ['env-savings', 'env-spending', 'env-fun'];
const DATES = ['2026-12-11', '2026-12-25', '2027-01-08', '2027-01-22'].map((date) => ({ date, cents: 2500 }));
const on = { date: DAY, today: DAY };
function budget(owing = true) {
  const s = newBudget('2026-12-01', { envelopes: ['savings', 'spending', 'fun'].map((key) => ({ key })) });
  B.setFeature(s, 'owing', owing, DAY);
  B.deposit(s, { envelopeId: SAVE, amountCents: 100000, date: '2026-12-01', today: DAY });
  B.deposit(s, { envelopeId: SPEND, amountCents: 20000, date: '2026-12-01', today: DAY });
  return s;
}
const debt = (s, changes = {}) => D.addDebt(s, { ...on, name: 'Phone', totalCents: 10000, ...changes });
const pay = (s, x, amountCents, envelopeId = SPEND, changes = {}) => D.payDebt(s, x.id, { ...on, amountCents, envelopeId, ...changes });
const forgive = (s, x, amountCents) => D.forgiveDebt(s, x.id, { ...on, amountCents });
const edit = (s, x, changes) => D.editDebt(s, x.id, { ...on, name: x.name, totalCents: x.totalCents, schedule: x.schedule, cash: x.cash, date: x.date, ...changes });
const bal = (s, id) => B.getEnvelope(s, id).balanceCents;
const lefts = (x) => D.datesOf(x).map((d) => d.left);
const good = (s) => B.checkState(JSON.parse(JSON.stringify(s)));
/** Everything that counts as money: balances, Left to spend, and what each debt says. */
const facts = (s) => JSON.stringify([s.envelopes.map((e) => e.balanceCents), B.leftToSpend(s).cents, D.totalIOwe(s), s.debts.map((x) => [!!x.voided, x.totalCents, D.sumsOf(x), D.datesOf(x)])]);
const refused = (s, change, message) => {
  const copy = structuredClone(s);
  assert.throws(() => change(copy), (e) => e instanceof B.BudgetError && message.test(e.message));
};

test('I owe: a payment covers the payment dates oldest first', () => {
  const s = budget();
  const x = debt(s, { schedule: [DATES[2], DATES[0], DATES[3], DATES[1]] });
  assert.deepEqual(x.schedule, DATES);
  assert.equal(D.suggestPayment(s, x).amountCents, 2500);
  pay(s, x, 4000);
  assert.deepEqual(lefts(x), [0, 1000, 2500, 2500]);
  assert.deepEqual(D.sumsOf(x), { paid: 4000, forgiven: 0, left: 6000 });
  assert.deepEqual(D.suggestPayment(s, x), { amountCents: 1000, envelopeId: SPEND });
  assert.equal(bal(s, SPEND), 16000);
  good(s);
});

test('I owe: part paid and part forgiven, and only the payment leaves an envelope', () => {
  const s = budget();
  const x = debt(s, { totalCents: 8000 });
  pay(s, x, 5000);
  forgive(s, x, 1000);
  assert.deepEqual([D.sumsOf(x), bal(s, SPEND)], [{ paid: 5000, forgiven: 1000, left: 2000 }, 15000]);
  assert.equal(forgive(s, x, null).amountCents, 2000);
  assert.deepEqual([D.sumsOf(x), bal(s, SPEND)], [{ paid: 5000, forgiven: 3000, left: 0 }, 15000]);
  good(s);
});

test('I owe: raising the total after payments, and lowering it no further than what is covered', () => {
  const s = budget();
  const x = debt(s, { schedule: DATES, cash: { envelopeId: SAVE, cents: 10000 } });
  pay(s, x, 6000);
  const before = s.envelopes.map((e) => e.balanceCents);
  edit(s, x, { totalCents: 11500 });
  assert.deepEqual([D.sumsOf(x).left, D.undated(x), lefts(x)], [5500, 1500, [0, 0, 1500, 2500]]);
  assert.deepEqual(s.envelopes.map((e) => e.balanceCents), before); // borrowed cash doesn't follow the total
  refused(s, (c) => edit(c, D.getDebt(c, x.id), { totalCents: 5999, schedule: [] }), /\$60\.00 is already paid or forgiven/);
  refused(s, (c) => edit(c, D.getDebt(c, x.id), { totalCents: 9000 }), /dates add up to \$100\.00, which is more than the total of \$90\.00/);
  D.undoDebt(s, x.id);
  assert.deepEqual([x.totalCents, D.sumsOf(x).left], [10000, 4000]);
  good(s);
});

test('I owe: overpaying is refused with a plain explanation, and changes nothing', () => {
  const s = budget();
  const x = debt(s, { totalCents: 5000 });
  const p = pay(s, x, 3000);
  refused(s, (c) => pay(c, x, 2001), /Only \$20\.00 is left on “Phone”, so \$20\.01 is too much/);
  refused(s, (c) => forgive(c, x, 2001), /too much/);
  refused(s, (c) => D.editDebtEntry(c, p.id, { ...on, amountCents: 5001, envelopeId: SPEND }), /Only \$50\.00 is left/);
  refused(s, (c) => debt(c, { totalCents: 100, alreadyPaidCents: 101 }), /too much/);
  pay(s, x, 2000);
  refused(s, (c) => pay(c, x, 1), /Nothing is left to pay/);
  refused(s, (c) => D.undoDebtEntry(c, p.id), /no earlier version/);
  // Deleting a payment, paying again, and bringing the first back can't pay it twice.
  D.voidDebtEntry(s, p.id);
  pay(s, x, 3000);
  refused(s, (c) => D.undoDebtEntry(c, p.id), /\$80\.00 would be paid or forgiven/);
  good(s);
});

test('I owe: a debt never changes Left to spend or an envelope by itself. Only payments and borrowed cash do', () => {
  const s = budget();
  const money = () => JSON.stringify([s.envelopes.map((e) => e.balanceCents), B.leftToSpend(s).cents, s.history.length]);
  const start = money();
  const same = (what) => assert.equal(money(), start, what);
  const x = debt(s, { schedule: DATES, alreadyPaidCents: 1000 }); same('adding');
  edit(s, x, { totalCents: 90000, name: 'Laptop' }); same('raising the total');
  edit(s, x, { schedule: [] }); same('changing the dates');
  const f = forgive(s, x, 2000); same('forgiving');
  D.editDebtEntry(s, f.id, { ...on, amountCents: 3000 }); same('editing what was forgiven');
  D.voidDebtEntry(s, f.id); D.undoDebtEntry(s, f.id); same('deleting it and bringing it back');
  const old = pay(s, x, 500, null); same('a payment from before using the app');
  D.voidDebtEntry(s, old.id); same('deleting that');
  D.voidDebt(s, x.id); same('deleting the debt');
  D.undoDebt(s, x.id); same('bringing it back');
  assert.equal(B.canAfford(s, SPEND, 20000).enough, true);
  pay(s, x, 4000);
  assert.deepEqual([bal(s, SPEND), B.leftToSpend(s).cents], [16000, 16000]);
  debt(s, { name: 'Riley', totalCents: 3000, cash: { envelopeId: SPEND, cents: 2500 } });
  assert.deepEqual([bal(s, SPEND), B.leftToSpend(s).cents, bal(s, SAVE)], [18500, 18500, 100000]);
  good(s);
});

test('I owe: every change can be undone, and everything can be deleted and brought back', () => {
  const s = budget();
  const x = debt(s, { totalCents: 20000, schedule: DATES, cash: { envelopeId: SAVE, cents: 20000 }, alreadyPaidCents: 500 });
  const paid = pay(s, x, 3000);
  const f = forgive(s, x, 700);
  const round = (change, undo) => {
    const was = facts(s);
    change();
    assert.notEqual(facts(s), was);
    good(s);
    undo();
    assert.equal(facts(s), was);
    good(s);
  };
  round(() => D.editDebtEntry(s, paid.id, { ...on, amountCents: 4000, envelopeId: SAVE }), () => D.undoDebtEntry(s, paid.id));
  round(() => D.editDebtEntry(s, paid.id, { ...on, amountCents: 3000, envelopeId: null }), () => D.undoDebtEntry(s, paid.id));
  round(() => D.editDebtEntry(s, f.id, { ...on, amountCents: 900 }), () => D.undoDebtEntry(s, f.id));
  for (const e of x.entries) round(() => D.voidDebtEntry(s, e.id), () => D.undoDebtEntry(s, e.id));
  round(() => edit(s, x, { totalCents: 25000, cash: { envelopeId: SPEND, cents: 100 }, schedule: [] }), () => D.undoDebt(s, x.id));
  round(() => edit(s, x, { cash: null }), () => D.undoDebt(s, x.id));
  D.voidDebtEntry(s, f.id);
  round(() => D.voidDebt(s, x.id), () => D.undoDebt(s, x.id));
  assert.ok(f.voided && !paid.voided); // what was deleted before the debt stays deleted
  D.voidDebt(s, x.id);
  assert.deepEqual([bal(s, SAVE), bal(s, SPEND), D.totalIOwe(s)], [100000, 20000, 0]);
  refused(s, (c) => pay(c, x, 100), /deleted/);
  refused(s, (c) => D.undoDebtEntry(c, f.id), /deleted/);
});

test('I owe: its history changes only from I owe, and archived envelopes stay as they are', () => {
  const s = budget();
  const x = debt(s, { cash: { envelopeId: SAVE, cents: 4000 } });
  B.deposit(s, { envelopeId: FUN, amountCents: 500, ...on });
  const paid = pay(s, x, 500, FUN);
  for (const h of s.history.filter((e) => ['debt', 'borrowed'].includes(e.type))) {
    refused(s, (c) => B.voidEntry(c, h.id), /belongs to I owe/);
    refused(s, (c) => B.undoChange(c, h.id), /belongs to I owe/);
    refused(s, (c) => B.editEntry(c, h.id, { ...on, amountCents: 1, note: '' }), /belongs to I owe/);
  }
  B.archiveEnvelope(s, FUN);
  refused(s, (c) => D.voidDebtEntry(c, paid.id), /Bring Fun back/);
  refused(s, (c) => D.voidDebt(c, x.id), /Bring Fun back/);
  refused(s, (c) => pay(c, x, 100, FUN), /Choose which envelope/);
  assert.equal(D.suggestPayment(s, x).envelopeId, '');
  good(s);
});

test('I owe: mistakes in the form are explained', () => {
  const s = budget();
  refused(s, (c) => debt(c, { name: ' ' }), /who or what/);
  refused(s, (c) => debt(c, { totalCents: 0 }), /above/);
  refused(s, (c) => debt(c, { schedule: [{ date: '', cents: 100 }] }), /needs a date and an amount/);
  refused(s, (c) => debt(c, { schedule: [{ date: DAY, cents: null }] }), /needs a date and an amount/);
  refused(s, (c) => debt(c, { schedule: [...DATES, DATES[0]] }), /more than the total/);
  refused(s, (c) => debt(c, { cash: { envelopeId: 'nothing', cents: 1 } }), /cash goes into/);
  const x = debt(s);
  refused(s, (c) => pay(c, x, 100, ''), /Choose which envelope/);
  refused(s, (c) => pay(c, x, 100, SPEND, { date: '2026-12-19' }), /future/);
});

test('I owe: the switch starts off, and can’t hide what is still owed', () => {
  const s = budget(false);
  refused(s, (c) => debt(c), /Turn on I owe/);
  assert.doesNotMatch(String(V.home(s, DAY)), /i-owe|I owe/);
  B.setFeature(s, 'owing', true, DAY);
  const x = debt(s);
  assert.throws(() => B.setFeature(s, 'owing', false, DAY), (e) => /You still owe \$100\.00 on “Phone”/.test(e.message) && e.links[0].to === `debt/${x.id}`);
  const p = pay(s, x, 10000);
  B.setFeature(s, 'owing', false, DAY);
  good(s);
  refused(s, (c) => D.voidDebtEntry(c, p.id), /Turn on I owe/);
});

test('I owe: in History and search, but never in Spending totals', () => {
  const s = budget();
  B.addPurchase(s, { ...on, envelopeId: SPEND, amountCents: 700, note: 'Lunch', categoryId: 'cat-food' });
  const x = debt(s, { name: 'Riley', cash: { envelopeId: SAVE, cents: 9000 } });
  pay(s, x, 2500);
  forgive(s, x, 100);
  const found = (search) => findEntries(s, { search }, DAY).map((h) => h.type);
  assert.deepEqual(found('riley'), ['debt', 'borrowed']);
  assert.deepEqual([found('debt'), found('borrowed'), found('25.00')], [['debt'], ['borrowed'], ['debt']]);
  assert.equal(B.summarize(s, B.findPurchases(s)).totalCents, 700);
  const home = String(V.home(s, DAY));
  assert.match(home, /Debt payment: Riley/);
  assert.match(home, /data-to="i-owe">\s*<span class="grow">I owe<\/span><span class="muted">\$74\.00/);
  B.setFeature(s, 'lending', true, DAY);
  assert.match(String(V.home(s, DAY)), /<h2>Debts and totals<\/h2><ul class="rows"><li><button[^>]*data-to="owed-to-me"[\s\S]*?data-to="i-owe"/);
});

test('I owe: the screens and forms show what matters, and names never run as code', () => {
  const s = budget();
  const x = debt(s, { name: '<img src=x>', schedule: DATES });
  assert.match(String(W.iOwe(s, DAY)), /\$25\.00 for [^<]* is not marked paid/);
  pay(s, x, 2500);
  forgive(s, x, 100);
  assert.match(String(W.iOwe(s, DAY)), /Next: \$24\.00/);
  const done = debt(s, { name: 'Done', totalCents: 100, alreadyPaidCents: 100 });
  const old = debt(s, { name: 'Old', cash: { envelopeId: SAVE, cents: 1 } });
  D.voidDebt(s, old.id);
  const list = String(W.iOwe(s, DAY));
  assert.match(list, /Finished or deleted \(2\)/);
  assert.equal(list.match(/data-act="debt-pay"/g).length, 1);
  const pages = [list, ...s.debts.map((d) => W.debtPage(s, d.id, DAY)), W.debtSheet(s, null, DAY), W.debtSheet(s, x, DAY), W.paySheet(s, x, DAY), W.forgiveSheet(DAY),
    ...x.entries.map((e) => W.debtEntrySheet(s, x, e, DAY)), W.debtEntrySheet(s, x, { ...x.entries[0], voided: true }, DAY)].join('');
  assert.doesNotMatch(pages, /<img|undefined|NaN|\[object/);
  assert.match(String(W.debtPage(s, old.id, DAY)), /data-act="debt-back"/);
  assert.doesNotMatch(String(W.debtPage(s, done.id, DAY)), /data-act="debt-pay"/);
});

test('I owe: a reset clears the debts with their history', () => {
  const s = budget();
  pay(s, debt(s), 100);
  B.resetToEmpty(s, DAY);
  assert.deepEqual(s.debts, []);
  good(s);
});

test('I owe: anything that doesn’t add up is never saved', () => {
  const s = budget();
  const x = debt(s, { schedule: DATES, cash: { envelopeId: SAVE, cents: 5000 } });
  pay(s, x, 3000);
  forgive(s, x, 1000);
  const damages = {
    'paid past the total': (c) => { c.debts[0].schedule = []; c.debts[0].totalCents = 3999; },
    'payment changed on one side': (c) => { c.debts[0].entries[0].amountCents += 1; },
    'history changed on one side': (c) => { const h = c.history.find((e) => e.type === 'debt'); h.amountCents -= 1; B.getEnvelope(c, h.envelopeId).balanceCents -= 1; },
    'payment date changed on one side': (c) => { c.debts[0].entries[0].date = '2026-12-02'; },
    'payment removed': (c) => { c.debts[0].entries.shift(); },
    'debt removed': (c) => { c.debts = []; },
    'history removed': (c) => { const i = c.history.findIndex((e) => e.type === 'debt'); B.getEnvelope(c, SPEND).balanceCents += 3000; c.history.splice(i, 1); },
    'history twice': (c) => { c.history.push({ ...c.history.find((e) => e.type === 'debt'), id: 'h-twice' }); B.getEnvelope(c, SPEND).balanceCents -= 3000; },
    'history of another kind': (c) => { c.history.find((e) => e.type === 'debt').type = 'withdrawal'; },
    'borrowed cash changed': (c) => { c.debts[0].cash.cents = 1; },
    'borrowed cash forgotten': (c) => { c.debts[0].cash = null; },
    'deleted on one side': (c) => { c.debts[0].voided = true; },
    'dates past the total': (c) => { c.debts[0].schedule[0].cents = 99999; },
    'half a cent': (c) => { c.debts[0].entries[1].amountCents = 0.5; },
    'nothing forgiven': (c) => { c.debts[0].entries[1].amountCents = 0; },
    'forgiven from an envelope': (c) => { c.debts[0].entries[1].envelopeId = SPEND; },
    'unknown kind': (c) => { c.debts[0].entries[1].kind = 'other'; },
    'an unknown envelope': (c) => { c.debts[0].entries[0].envelopeId = 'gone'; },
    'the same id twice': (c) => { c.debts[0].entries[1].id = c.debts[0].entries[0].id; },
    'switched off while owing': (c) => { c.settings.features.owing = false; },
    'no list': (c) => { delete c.debts; },
    'a damaged earlier version': (c) => { c.debts[0].edits = [{ at: 'x', name: 'Phone' }]; },
  };
  const quiet = console.error;
  console.error = () => {};
  try {
    assert.ok(B.balancesHold(s, structuredClone(s)));
    for (const [name, damage] of Object.entries(damages)) {
      const c = structuredClone(s);
      damage(c);
      assert.equal(B.balancesHold(s, c), false, name);
      assert.throws(() => B.readState(JSON.stringify(c)), /damaged/, name);
    }
  } finally { console.error = quiet; }
});

test('I owe: thousands of random changes, and everything still adds up', () => {
  let seed = 11;
  const random = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n; };
  const pick = (list) => list[random(list.length)];
  let [done, undone] = [0, 0];
  const kinds = new Set();
  for (let round = 0; round < 10; round++) {
    let s = budget();
    for (let i = 0; i < 300; i++) {
      const next = structuredClone(s);
      const x = s.debts.length ? pick(s.debts) : null;
      const e = x?.entries.length ? pick(x.entries) : null;
      const envs = [SAVE, SPEND, FUN];
      const fields = () => ({ ...on, date: pick(['2026-12-01', '2026-12-10', DAY]), name: pick(['Phone', 'Riley', 'Sofa']), totalCents: 1 + random(20000),
        schedule: random(2) ? [] : DATES.slice(random(4)), cash: random(3) ? null : { envelopeId: pick(envs), cents: 1 + random(9000) } });
      const entry = () => ({ ...on, date: pick(['2026-12-01', DAY]), amountCents: 1 + random(6000), envelopeId: pick([...envs, null]) });
      const [name, change] = pick([
        ['add', () => D.addDebt(next, { ...fields(), alreadyPaidCents: random(2) * random(3000) })],
        ['pay', () => x && D.payDebt(next, x.id, entry())], ['pay', () => x && D.payDebt(next, x.id, entry())],
        ['forgive', () => x && D.forgiveDebt(next, x.id, { ...entry(), amountCents: random(5) ? 1 + random(3000) : null })],
        ['edit debt', () => x && D.editDebt(next, x.id, fields())], ['delete debt', () => x && D.voidDebt(next, x.id)], ['undo debt', () => x && D.undoDebt(next, x.id)],
        ['edit entry', () => e && D.editDebtEntry(next, e.id, entry())], ['delete entry', () => e && D.voidDebtEntry(next, e.id)], ['undo entry', () => e && D.undoDebtEntry(next, e.id)],
        ['archive', () => { const v = B.getEnvelope(next, FUN); if (v.archived) B.unarchiveEnvelope(next, FUN); else { if (v.balanceCents > 0) B.withdraw(next, { ...on, envelopeId: FUN, amountCents: v.balanceCents, note: 'x' }); B.archiveEnvelope(next, FUN); } }],
      ]);
      try { change(); } catch (error) { assert.ok(error instanceof B.BudgetError, String(error.stack)); continue; }
      assert.ok(B.balancesHold(s, next), name);
      if (/^(edit|delete)/.test(name) && JSON.stringify(next.debts) !== JSON.stringify(s.debts)) {
        const back = structuredClone(next);
        if (name.endsWith('debt')) D.undoDebt(back, x.id); else D.undoDebtEntry(back, e.id);
        assert.equal(facts(back), facts(s), name);
        assert.ok(B.balancesHold(next, back));
        undone += 1;
      }
      kinds.add(name);
      done += 1;
      s = next;
    }
    good(s);
  }
  assert.ok(done > 1000 && undone > 150 && kinds.size === 10, `${done} ${undone} ${[...kinds]}`);
});
