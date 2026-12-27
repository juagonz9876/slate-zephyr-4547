// Protected envelopes and "What's new". All names and amounts are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as B from '../js/engine.js';
import * as C from '../js/cash.js';
import * as D from '../js/debts.js';
import * as P from '../js/plans.js';
import * as T from '../js/tabs.js';
import * as V from '../js/views.js';
import { noteText, noteTitle } from '../js/cash-views.js';
import { formatMoney } from '../js/money.js';
import { newBudget } from '../js/seed.js';
import { TEXT } from '../js/text.js';
import { byVersion, releases } from '../tools/releases.mjs';

const DAY = '2026-12-18';
const on = { date: DAY, today: DAY };
const [WORK, FOOD] = ['env-business', 'env-food'];
const bal = (s, id = WORK) => B.getEnvelope(s, id).balanceCents;
const mark = (s, id, yes = true) => B.saveEnvelope(s, id, { ...B.getEnvelope(s, id), protected: yes });

/** Business is protected and needs a reason, with $500.00. Food isn't, with $60.00. */
function budget(protect = true) {
  const s = newBudget('2026-12-01', { envelopes: [{ key: 'business' }, { key: 'food' }], features: ['payouts', 'weekly', 'reset'] });
  B.deposit(s, { ...on, envelopeId: WORK, amountCents: 50000 });
  B.deposit(s, { ...on, envelopeId: FOOD, amountCents: 6000 });
  B.saveEnvelope(s, WORK, { ...B.getEnvelope(s, WORK), withdrawalNeeds: 'reason', protected: true });
  for (const f of ['lending', 'owing', 'payoff']) B.setFeature(s, f, true, DAY);
  B.setFeature(s, 'protect', protect, DAY);
  B.checkState(s);
  return s;
}
/** What the app would ask before saving, with nothing changed. */
function asked(s, change, how) {
  const draft = structuredClone(s);
  change(draft);
  return V.warningFor(s, draft, how);
}
const buy = (amountCents, envelopeId = WORK) => (s) => B.addPurchase(s, { ...on, envelopeId, amountCents, note: 'Printer paper', categoryId: 'cat-other' });

test('protected: the worked examples from the plan', () => {
  const s = budget();
  const text = JSON.stringify(s);
  assert.deepEqual(asked(s, buy(4000)), { title: 'Take money from Business Money?', message: 'Business Money is protected. $40.00 would leave it. It has $500.00 now and would end at $460.00.' });
  assert.equal(JSON.stringify(s), text); // 1. Go back: nothing is added
  const x = buy(4000)(s); // 2. Save anyway
  assert.equal(bal(s), 46000);
  const undo = (c) => B.voidEntry(c, x.id);
  assert.equal(asked(s, undo, { fixing: true }), null); // 3. Undo
  undo(s);
  assert.deepEqual([bal(s), x.voided, s.history.includes(x)], [50000, true, true]);
  const back = (c) => B.undoChange(c, x.id);
  assert.match(asked(s, back).message, /\$40\.00 would leave it/); // 4. Bring it back
  back(s);
  assert.equal(bal(s), 46000);
  const edit = (amountCents) => (c) => B.editEntry(c, x.id, { ...on, amountCents, note: x.note, categoryId: x.categoryId, envelopeId: WORK });
  assert.match(asked(s, edit(5500)).message, /\$15\.00 would leave it\. It has \$460\.00 now and would end at \$445\.00/); // 5
  edit(5500)(s);
  assert.equal(asked(s, edit(2500)), null); // 6
  edit(2500)(s);
  assert.equal(bal(s), 47500);
  const move = (note) => (c) => B.transfer(c, { ...on, fromId: WORK, toId: FOOD, amountCents: 10000, note });
  assert.throws(() => asked(s, move('')), /needs a reason/); // the reason comes first
  assert.match(asked(s, move('Paying myself')).message, /\$100\.00 would leave it/); // 7
  move('Paying myself')(s);
  assert.deepEqual([bal(s), bal(s, FOOD)], [37500, 16000]);
  B.savePayout(s, null, { name: 'Music', amountCents: 2000, dayOfMonth: 20, envelopeId: WORK }, DAY);
  assert.equal(B.runScheduledPayouts(s, '2026-12-21').length, 1); // 8. It runs by itself
  assert.equal(bal(s), 35500);
  const low = asked(s, buy(40000)); // 9. One question for both
  assert.deepEqual(low, { title: 'Business Money will go below zero', message: 'Business Money is protected. $400.00 would leave it. It has $355.00 now and would end at −$45.00.' });
  B.setFeature(s, 'protect', false, DAY); // 10
  assert.equal(asked(s, buy(4000)), null);
  buy(4000)(s);
  assert.equal(bal(s), 31500);
  B.checkState(s);
});

const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
test('protected: recurring payouts are saved without any question', () => {
  const posting = app.slice(app.indexOf('async function postPayouts'), app.indexOf('async function postPayouts') + 700);
  assert.match(posting, /commit\(\(s\) => B\.runScheduledPayouts/);
  assert.doesNotMatch(posting, /okBelowZero|warningFor|ask\(/);
});

/** Every way money leaves an envelope: how to do it, edit it, delete it and bring it back. */
const debt = (s) => D.addDebt(s, { ...on, name: 'Phone', totalCents: 9000 }).id;
const plan = (s) => P.addPlan(s, { name: 'Sofa', totalCents: 40000, start: '2026-12-11', months: 6, deadline: '2027-06-11', every: 'weekly', target: '2027-04-11', first: DAY, today: DAY }).id;
const tab = (kind) => ({
  make: () => (s) => T.lend(s, { ...on, kind, newName: 'Sam', envelopeId: WORK, amountCents: 3000, note: 'x' }),
  edit: (id, amountCents) => (s) => T.editLend(s, id, { ...on, envelopeId: WORK, amountCents, note: 'x' }), remove: (id) => (s) => T.voidTabEntry(s, id), back: (id) => (s) => T.undoTabEntry(s, id),
});
const entry = (make) => ({
  make, edit: (id, amountCents) => (s) => B.editEntry(s, id, { ...on, amountCents, note: 'x', categoryId: 'cat-other', envelopeId: WORK }), remove: (id) => (s) => B.voidEntry(s, id), back: (id) => (s) => B.undoChange(s, id),
});
const WAYS = {
  purchase: entry(() => buy(3000)),
  'quick-add': entry((s) => { const { id } = B.saveQuickAdd(s, null, { name: 'Ink', amountCents: 3000, envelopeId: WORK, categoryId: 'cat-other' }); return (c) => B.quickPurchase(c, id, DAY); }),
  'taking money out': entry(() => (s) => B.withdraw(s, { ...on, envelopeId: WORK, amountCents: 3000, note: 'x' })),
  'moving money': { ...entry(() => (s) => B.transfer(s, { ...on, fromId: WORK, toId: FOOD, amountCents: 3000, note: 'x' })), edit: (id, amountCents) => (s) => B.editMove(s, id, { ...on, amountCents, fromId: WORK, toId: FOOD, note: 'x' }) },
  lending: tab('charge'),
  gift: tab('gift'),
  'debt payment': { make: (s) => { const id = debt(s); return (c) => D.payDebt(c, id, { ...on, amountCents: 3000, envelopeId: WORK }); },
    edit: (id, amountCents) => (s) => D.editDebtEntry(s, id, { ...on, amountCents, envelopeId: WORK }), remove: (id) => (s) => D.voidDebtEntry(s, id), back: (id) => (s) => D.undoDebtEntry(s, id) },
  'plan payment': { make: (s) => { const id = plan(s); return (c) => P.payPlan(c, id, { ...on, amountCents: 3000, envelopeId: WORK }); },
    edit: (id, amountCents) => (s) => P.editPlanEntry(s, id, { ...on, amountCents, envelopeId: WORK }), remove: (id) => (s) => P.voidPlanEntry(s, id), back: (id) => (s) => P.undoPlanEntry(s, id) },
};

for (const [name, way] of Object.entries(WAYS)) {
  test(`protected: ${name} warns when more leaves, and undo, edit, delete and bring back all work`, () => {
    const s = budget();
    const make = way.make(s);
    const does = (change, end, warns, how) => {
      const q = asked(s, change, how);
      assert.equal(!!q && /is protected/.test(q.message), warns);
      const result = change(s);
      B.checkState(s);
      assert.equal(bal(s), end);
      return result;
    };
    const { id } = does(make, 47000, true);
    does(way.edit(id, 4000), 46000, true);
    does(way.edit(id, 1000), 49000, false);
    does(way.back(id), 46000, false, { fixing: true }); // Undo of the last edit
    does(way.remove(id), 50000, false, { fixing: true });
    does(way.back(id), 46000, true);
    // Money that comes back in, or moves in an envelope without a mark, never warns
    mark(s, WORK, false);
    assert.equal(asked(s, way.edit(id, 4500)), null);
  });
}

test('protected: leftover money warns, money coming in and cash moves do not, and one question covers it all', () => {
  const s = budget();
  s.settings.spendingEnvelopeId = WORK;
  B.setFeature(s, 'reset', true, DAY);
  assert.match(asked(s, (c) => B.settleLeftover(c, 3000, '2027-01-08', FOOD)).message, /Business Money is protected/);
  assert.equal(asked(s, (c) => B.deposit(c, { ...on, envelopeId: WORK, amountCents: 100 })), null);
  assert.equal(asked(s, (c) => B.transfer(c, { ...on, fromId: FOOD, toId: WORK, amountCents: 100 })), null);
  B.setFeature(s, 'cash', true, DAY);
  C.startCash(s, 'bank', DAY);
  assert.equal(asked(s, (c) => C.moveCash(c, { ...on, envelopeId: WORK, to: 'hand', amountCents: 2000 })), null);
  C.moveCash(s, { ...on, envelopeId: WORK, to: 'hand', amountCents: 2000 });
  const change = (c) => B.addPurchase(c, { ...on, envelopeId: WORK, amountCents: 5000, note: 'x', categoryId: 'cat-other', place: 'hand' });
  const draft = structuredClone(s);
  change(draft);
  const [note] = C.notesOf(draft);
  assert.ok(note);
  const both = asked(s, change);
  assert.ok(both.message.startsWith('Business Money is protected.') && both.message.endsWith(noteText(s, note)));
});

/** The question 1.15.0 asked, copied from it. Keep it as it is. */
function questionIn115(s, draft) {
  const [first, ...more] = draft.envelopes.map((e) => ({ name: e.name, after: e.balanceCents, before: s.envelopes.find((x) => x.id === e.id)?.balanceCents ?? 0 })).filter((e) => e.after < 0 && e.after < e.before);
  const notes = C.notesOf(draft);
  if (!first) return notes.length ? { title: noteTitle(notes[0]), message: notes.map((n) => noteText(s, n)).join(' ') } : null;
  const says = (e) => `has ${formatMoney(e.before)} now and would end at ${formatMoney(e.after)}.`;
  return { title: more.length ? 'Envelopes will go below zero' : `${first.name} will go below zero`, message: [`${more.length ? first.name : 'It'} ${says(first)}`, ...more.map((e) => `${e.name} ${says(e)}`)].join(' ') };
}

test('switch off: the same questions as 1.15.0 and the same results, also for an envelope that still has its mark', () => {
  for (const cash of [false, true]) {
    for (const [name, way] of Object.entries({ ...WAYS, 'too much': entry(() => buy(60000)) })) {
      const s = budget(false);
      if (cash) { B.setFeature(s, 'cash', true, DAY); C.startCash(s, 'each', DAY, { [WORK]: { kept: 'hand', handCents: 2000 } }); }
      const plain = structuredClone(s);
      delete B.getEnvelope(plain, WORK).protected;
      const make = way.make(s);
      way.make(plain);
      if (['debt payment', 'plan payment', 'quick-add'].includes(name)) { // the same ids in both
        for (const list of ['debts', 'plans', 'quickAdds']) plain[list] = structuredClone(s[list]);
      }
      let id = null;
      for (const step of [() => make, () => way.edit(id, 4000), () => way.edit(id, 100), () => way.remove(id), () => way.back(id)]) {
        const change = step();
        const draft = structuredClone(s);
        const made = change(draft);
        assert.deepEqual(V.warningFor(s, draft), questionIn115(s, draft), name);
        id ??= made.id;
        assert.ok(B.getEnvelope(draft, WORK).protected);
        const other = structuredClone(plain);
        change(other);
        assert.deepEqual(other.envelopes.map((e) => e.balanceCents), draft.envelopes.map((e) => e.balanceCents), name);
        assert.equal(B.leftToSpend(other).cents, B.leftToSpend(draft).cents);
        assert.equal(other.history.length, draft.history.length);
        // Go on from the marked budget, with the same entries in both
        Object.assign(s, draft);
        Object.assign(plain, structuredClone(draft));
        delete B.getEnvelope(plain, WORK).protected;
      }
    }
  }
});

test('switch off: a mark never shows, and saving the envelope keeps it for later', () => {
  const s = budget(false);
  const plain = structuredClone(s);
  delete B.getEnvelope(plain, WORK).protected;
  const screens = (x) => [V.home(x, DAY), V.envelope(x, WORK, DAY, 9), V.envelopeSheet(x, B.getEnvelope(x, WORK), [], []), V.settingsPage(x, 'envelopes', DAY), V.settingsPage(x, 'features', DAY)].join('');
  assert.equal(screens(s), screens(plain));
  const { protected: _, ...fields } = B.getEnvelope(s, WORK); // what the form gives while the switch is off
  B.saveEnvelope(s, WORK, { ...fields, name: 'Work' });
  assert.equal(B.getEnvelope(s, WORK).protected, true);
  B.setFeature(s, 'protect', true, DAY);
  assert.match(asked(s, buy(100)).message, /^Work is protected/);
  assert.match(String(V.envelope(s, WORK, DAY, 9)), /Protected\./);
  assert.doesNotMatch(String(V.envelope(s, FOOD, DAY, 9)), /Protected/);
  assert.match(String(V.envelopeSheet(s, B.getEnvelope(s, WORK), [], [])), /name="protected" checked/);
  assert.doesNotMatch(String(V.envelopeSheet(s, B.getEnvelope(s, FOOD), [], [])), /name="protected" checked/);
  mark(s, WORK, false);
  assert.ok(!('protected' in B.getEnvelope(s, WORK)));
  assert.equal(newBudget(DAY, { envelopes: [{ key: 'savings' }] }).settings.features.protect, false);
});

test('protected: damaged marks and switches are refused', () => {
  for (const damage of [(s) => { s.envelopes[0].protected = 'yes'; }, (s) => { s.envelopes[0].protected = false; }, (s) => { delete s.settings.features.protect; }, (s) => { s.settings.features.protect = 1; }]) {
    const s = budget();
    damage(s);
    assert.throws(() => B.readState(JSON.stringify(s)), B.BudgetError);
  }
  assert.ok(B.readState(JSON.stringify(budget())));
});

test('What’s new: the current version and every release have an entry, newest first, with no dates', () => {
  const [, current] = app.match(/VERSION = '([^']+)'/);
  for (const [language, { whatsNew }] of Object.entries(TEXT)) {
    const versions = whatsNew.versions.map(([v]) => v);
    assert.equal(versions[0], current, `${language}: add an entry for ${current} to whatsNew in js/text.js`);
    assert.deepEqual(versions, [...new Set([current, ...releases.map((r) => r.version)])].sort(byVersion).reverse());
    for (const [v, changes] of whatsNew.versions) {
      assert.ok(changes.length && changes.every((c) => /^[A-Z].*\.$/.test(c)), v);
      assert.doesNotMatch(changes.join(' '), /\b20\d\d\b|\d+\/\d+|January|February|March|April|June|July|August|September|October|November|December/);
    }
  }
});

test('What’s new: opens from Settings, only reads, and shows every line', () => {
  const s = budget();
  const text = JSON.stringify(s);
  const menu = String(V.settings(s, DAY, '9.9.9'));
  assert.match(menu, /<button class="row" data-act="go" data-to="settings\/whats-new">[\s\S]*Version 9\.9\.9 · What’s new[\s\S]*›/);
  const page = String(V.settingsPage(s, 'whats-new', DAY));
  for (const [v, changes] of TEXT.en.whatsNew.versions) for (const words of [`Version ${v}`, ...changes]) assert.ok(page.includes(words), words);
  assert.doesNotMatch(page, /<input|<select|<form/);
  assert.deepEqual([...page.matchAll(/data-act="([^"]+)"/g)].map((m) => m[1]), ['go']); // only the way back
  assert.equal(JSON.stringify(s), text);
});
