// Quick-add, transfers, editing, deleting, undo, search, left to spend and "Can I afford this?".
import test from 'node:test';
import assert from 'node:assert/strict';
import * as B from '../js/engine.js';
import * as V from '../js/views.js';
import { newBudget } from '../js/seed.js';
import { findEntries, moveLabel } from '../js/search.js';
import { sampleState } from './sample.mjs';

const DAY = '2026-12-18';
const [SAVE, SPEND, FOOD] = ['env-savings', 'env-spending', 'env-food'];
function budget() {
  const s = newBudget('2026-12-01', { envelopes: ['savings', 'spending', 'food', 'business'].map((key) => ({ key })) });
  B.deposit(s, { envelopeId: SAVE, amountCents: 9000, date: '2026-12-01', today: DAY });
  B.deposit(s, { envelopeId: SPEND, amountCents: 4000, date: '2026-12-02', note: 'Birthday', today: DAY });
  return s;
}
const bal = (s) => s.envelopes.map((e) => e.balanceCents);
const buy = (s, changes = {}) => B.addPurchase(s, { envelopeId: SPEND, amountCents: 1250, date: DAY, note: 'Café lunch', categoryId: 'cat-food', today: DAY, ...changes });
const quick = { name: 'Coffee', amountCents: 450, envelopeId: SPEND, categoryId: 'cat-food', note: '' };

test('quick-add: one tap makes a normal purchase that can be undone', () => {
  const s = budget();
  const { id } = B.saveQuickAdd(s, null, quick);
  const entry = B.quickPurchase(s, id, DAY);
  assert.deepEqual([entry.type, entry.amountCents, entry.note, entry.categoryId, entry.date], ['purchase', -450, 'Coffee', 'cat-food', DAY]);
  assert.deepEqual(bal(s), [9000, 3550, 0, 0]);
  B.voidEntry(s, entry.id);
  assert.deepEqual(bal(s), [9000, 4000, 0, 0]);
  B.checkState(s);
});

test('quick-add: edit, reorder and delete never touch past purchases', () => {
  const s = budget();
  const [a, b] = [B.saveQuickAdd(s, null, quick), B.saveQuickAdd(s, null, { ...quick, name: 'Bus', note: 'Bus to work' })];
  assert.equal(B.quickPurchase(s, b.id, DAY).note, 'Bus to work');
  const history = JSON.stringify(s.history);
  B.saveQuickAdd(s, a.id, { ...quick, amountCents: 500 });
  B.moveQuickAdd(s, b.id, -1);
  B.moveQuickAdd(s, b.id, -1);
  assert.deepEqual(s.quickAdds.map((q) => [q.name, q.amountCents]), [['Bus', 450], ['Coffee', 500]]);
  B.deleteQuickAdd(s, b.id);
  assert.equal(s.quickAdds.length, 1);
  assert.equal(JSON.stringify(s.history), history);
  for (const bad of [{ name: ' ' }, { amountCents: 0 }, { envelopeId: 'x' }, { categoryId: 'x' }]) assert.throws(() => B.saveQuickAdd(s, null, { ...quick, ...bad }), B.BudgetError);
});

test('quick-add: a button waits in Settings while its envelope is archived', () => {
  const s = budget();
  const { id } = B.saveQuickAdd(s, null, { ...quick, envelopeId: FOOD });
  B.archiveEnvelope(s, FOOD);
  assert.deepEqual(B.readyQuickAdds(s), []);
  assert.throws(() => B.quickPurchase(s, id, DAY), B.BudgetError);
  assert.match(String(V.settingsPage(s, 'envelopes', DAY)), /Food is archived\. Tap to choose another/);
  assert.doesNotMatch(String(V.home(s, DAY)), /data-act="quick"/);
  B.checkState(s);
});

test('transfer: both envelopes change, edit and delete together', () => {
  const s = budget();
  const t = B.transfer(s, { fromId: SAVE, toId: SPEND, amountCents: 1000, date: DAY, today: DAY });
  assert.deepEqual(bal(s), [8000, 5000, 0, 0]);
  assert.deepEqual(s.history.slice(-2).map((h) => moveLabel(s, h)), ['Moved from Savings', 'Moved to Spending Power']);
  const input = { amountCents: 1600, date: DAY, note: '', fromId: SAVE, toId: FOOD, today: DAY };
  B.editMove(s, t.id, input);
  assert.deepEqual(bal(s), [7400, 4000, 1600, 0]);
  B.undoChange(s, t.id);
  assert.deepEqual(bal(s), [8000, 5000, 0, 0]);
  B.voidEntry(s, s.history.at(-2).id); // from either half
  assert.deepEqual(bal(s), [9000, 4000, 0, 0]);
  assert.throws(() => B.editMove(s, t.id, input), /Bring it back/);
  B.undoChange(s, t.id);
  assert.deepEqual(bal(s), [8000, 5000, 0, 0]);
  assert.throws(() => B.editEntry(s, t.id, input), B.BudgetError);
  assert.throws(() => B.editMove(s, t.id, { ...input, toId: SAVE }), /different/);
  assert.throws(() => B.transfer(s, { fromId: 'env-business', toId: SAVE, amountCents: 1, date: DAY, today: DAY }), /needs a note/);
  B.checkState(s);
});

test('transfer: changing only one side is undone from the other side too', () => {
  const s = budget();
  const t = B.transfer(s, { fromId: SAVE, toId: SPEND, amountCents: 1000, date: DAY, today: DAY });
  B.editMove(s, t.id, { amountCents: 1000, date: DAY, note: '', fromId: SAVE, toId: FOOD, today: DAY });
  assert.deepEqual(bal(s), [8000, 4000, 1000, 0]);
  B.undoChange(s, t.id);
  assert.deepEqual(bal(s), [8000, 5000, 0, 0]);
});

test('leftover: a move can be edited, keeps its date, and can be undone', () => {
  const s = newBudget('2026-12-14', { envelopes: ['savings', 'spending', 'food'].map((key) => ({ key })), features: ['weekly', 'reset'] });
  B.deposit(s, { envelopeId: SPEND, amountCents: 4000, date: '2026-12-15', today: DAY });
  B.settleLeftover(s, 4000, '2026-12-21', SAVE);
  const side = s.history.at(-1);
  B.editMove(s, side.id, { amountCents: 2500, date: '2026-12-01', note: 'x', fromId: SPEND, toId: FOOD, today: '2026-12-21' });
  assert.deepEqual(bal(s), [0, 1500, 2500]);
  assert.deepEqual([side.date, side.note], ['2026-12-19', 'Weekly leftover']);
  assert.ok(B.lastLeftover(s, '2026-12-21'));
  B.undoChange(s, side.id);
  assert.deepEqual(bal(s), [4000, 0, 0]);
  B.checkState(s);
});

test('editing: deposits and withdrawals can move to another envelope, with a record', () => {
  const s = budget();
  const d = s.history[1];
  B.editEntry(s, d.id, { amountCents: 3000, date: d.date, note: d.note, envelopeId: FOOD, today: DAY });
  assert.deepEqual(bal(s), [9000, 0, 3000, 0]);
  assert.deepEqual([d.edits[0].amountCents, d.edits[0].envelopeId], [4000, SPEND]);
  B.undoChange(s, d.id);
  assert.deepEqual(bal(s), [9000, 4000, 0, 0]);
  assert.equal(d.edits.length, 2);
  B.checkState(s);
});

test('editing: money can’t change in an archived envelope, where nobody would see it', () => {
  const s = budget();
  const p = buy(s, { envelopeId: FOOD, amountCents: 100 });
  const d = B.deposit(s, { envelopeId: FOOD, amountCents: 100, date: DAY, today: DAY });
  B.archiveEnvelope(s, FOOD);
  const same = { amountCents: 100, date: DAY, note: 'Better note', categoryId: 'cat-fun', today: DAY };
  assert.throws(() => B.voidEntry(s, p.id), /Bring Food back/);
  assert.throws(() => B.editEntry(s, d.id, { ...same, amountCents: 200 }), /Bring Food back/);
  B.editEntry(s, p.id, same); // words only are fine
  assert.equal(B.getEnvelope(s, FOOD).balanceCents, 0);
  B.checkState(s);
});

test('editing: hundreds of random changes, and every balance still equals its history', () => {
  let seed = 7;
  const pick = (list) => { seed = (seed * 1103515245 + 12345) % 2147483648; return list[Math.floor(seed / 65536) % list.length]; };
  const s = sampleState(DAY);
  const quickId = B.saveQuickAdd(s, null, quick).id;
  let done = 0;
  for (let i = 0; i < 900; i++) {
    const h = pick(s.history);
    const [a, b] = [pick(s.envelopes).id, pick(s.envelopes).id];
    const input = { amountCents: 1 + (seed % 5000), date: DAY, note: 'Random', categoryId: 'cat-fun', envelopeId: a, fromId: a, toId: b, today: DAY };
    const draft = structuredClone(s);
    try {
      pick([
        () => (B.isMove(h) ? B.editMove : B.editEntry)(draft, h.id, input), () => B.voidEntry(draft, h.id), () => B.undoChange(draft, h.id),
        () => B.transfer(draft, input), () => B.quickPurchase(draft, quickId, DAY), () => B.withdraw(draft, input),
      ])();
    } catch (error) { if (!(error instanceof B.BudgetError)) throw error; continue; }
    assert.ok(B.balancesHold(s, draft));
    Object.assign(s, draft);
    done += 1;
  }
  B.checkState(s);
  assert.ok(done > 500, String(done));
  for (const h of s.history.filter((x) => B.isMove(x))) {
    assert.equal(s.history.filter((x) => x.groupId === h.groupId).reduce((sum, x) => sum + x.amountCents, 0), 0);
  }
});

test('saving: a change that breaks a balance is caught', () => {
  const s = budget();
  const draft = structuredClone(s);
  draft.envelopes[0].balanceCents += 1;
  assert.equal(B.balancesHold(s, draft), false);
  assert.equal(B.balancesHold(draft, draft), true); // an older problem doesn't stop new entries
});

test('search: notes, amounts, envelopes, categories, kinds and dates', () => {
  const s = budget();
  buy(s);
  buy(s, { amountCents: 123450, note: 'Desk', categoryId: 'cat-other', date: '2026-12-10' });
  buy(s, { amountCents: 1800, note: 'iPhone 12 case', categoryId: 'cat-fun', date: '2026-12-05', envelopeId: SAVE });
  const notes = (search, filters = {}) => findEntries(s, { search, ...filters }, DAY).map((h) => h.note);
  const cases = {
    cafe: ['Café lunch'], CAFÉ: ['Café lunch'], 'lunch food': ['Café lunch'], '12.50': ['Café lunch'], '$12.5': ['Café lunch'], '1,234.50': ['Desk'], 1234: ['Desk'],
    12: ['Café lunch', 'iPhone 12 case'], 'dec 18': ['Café lunch'], 'December 18, 2026': ['Café lunch'], '12/18': ['Café lunch'], '12/18/26': ['Café lunch'], '2026-12-18': ['Café lunch'],
    today: ['Café lunch'], 'dec 1': [''], 'savings case': ['iPhone 12 case'], 'money in': ['Birthday', ''], birthday: ['Birthday'], day: ['Birthday'], zebra: [], other: ['Desk'],
    'spending power': ['Café lunch', 'Desk', 'Birthday'], 'fun 18': ['iPhone 12 case'], '': ['Café lunch', 'Desk', 'iPhone 12 case', 'Birthday', ''],
  };
  for (const [search, expected] of Object.entries(cases)) assert.deepEqual(notes(search), expected, search);
  assert.deepEqual(notes('', { from: '2026-12-05', to: '2026-12-10' }), ['Desk', 'iPhone 12 case']);
  assert.deepEqual(notes('', { envelopeId: SAVE, from: '2026-12-02' }), ['iPhone 12 case']);
  assert.deepEqual(notes('12', { envelopeId: SAVE }), ['iPhone 12 case']);
  B.voidEntry(s, s.history.find((h) => h.note === 'Desk').id);
  assert.deepEqual(notes('1234.50 deleted'), ['Desk']);
});

test('left to spend: adds up the chosen envelopes', () => {
  const s = budget();
  assert.equal(B.leftToSpend(s).cents, 4000);
  B.deposit(s, { envelopeId: SAVE, amountCents: 111, date: DAY, today: DAY });
  B.setCounted(s, [SAVE, SPEND]);
  assert.equal(B.leftToSpend(s).cents, 13111);
  assert.match(String(V.home(s, DAY)), /Left to spend<\/h1>\s*<span class="big num "[^>]*><span class="whole">\$131\.11<\/span><span aria-hidden="true">\$131<span class="cents">\.11</);
  s.envelopes.forEach((e) => { e.countsTowardSpendable = false; });
  assert.deepEqual(B.leftToSpend(s).envelopes.map((e) => e.id), [SPEND]);
  assert.throws(() => B.setCounted(s, []), /at least one/);
});

test('left to spend: names the period and what it has used', () => {
  const s = budget();
  s.settings.features.weekly = true;
  buy(s);
  buy(s, { envelopeId: SAVE, note: 'Not counted' });
  buy(s, { date: '2026-12-08', note: 'Last week' });
  const page = String(V.home(s, DAY));
  assert.match(page, /Left to spend this week/);
  assert.match(page, /Spent so far<\/span> <strong>\$12\.50</);
  assert.match(page, /Day 6 of 7, until Sat, Dec 19</);
});

test('can I afford this: says what would be left and who has enough, and changes nothing', () => {
  const s = budget();
  B.deposit(s, { envelopeId: FOOD, amountCents: 6000, date: DAY, today: DAY });
  const before = JSON.stringify(s);
  assert.deepEqual([B.canAfford(s, SPEND, 4000).afterCents, B.canAfford(s, SPEND, 4000).enough], [0, true]);
  const no = B.canAfford(s, SPEND, 5000);
  assert.deepEqual([no.afterCents, no.enough, no.others.map((e) => e.id)], [-1000, false, [FOOD, SAVE]]); // spending envelopes first
  assert.match(String(V.affordResult(s, SPEND, 5000)), /below \$0\.00[\s\S]*Food[\s\S]*\$10\.00 left after/);
  assert.match(String(V.affordResult(s, SPEND, 99999)), /No single envelope has enough/);
  assert.match(String(V.affordResult(s, SPEND, 1000)), /Yes[\s\S]*\$30\.00/);
  assert.equal(JSON.stringify(s), before);
});

const rows = (s) => [...String(V.historyResults(s, {}, DAY, 99)).matchAll(/<li>[\s\S]*?<\/li>/g)].map(([row]) => row);
const words = (row) => row.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

test('rows: an envelope, category or kind is never named twice', () => {
  const s = budget();
  buy(s, { envelopeId: FOOD, note: 'Bagel' });
  buy(s, { note: 'Bagel' });
  buy(s, { envelopeId: FOOD, note: 'food' });
  const [same, other, lunch] = rows(s).map(words);
  assert.match(same, /^🍔 food Today −/);
  assert.match(other, /^\S+ Bagel Today · Spending Power · Food −/);
  assert.match(lunch, /^\S+ Bagel Today · Food −/);
  assert.match(words(rows(s).at(-1)), /^Money in Tue, Dec 1 · Savings \+/);
});

test('rows: money in has a plus icon, everything else its envelope', () => {
  const s = budget();
  buy(s);
  B.withdraw(s, { envelopeId: SPEND, amountCents: 100, date: DAY, today: DAY });
  B.transfer(s, { fromId: SAVE, toId: SPEND, amountCents: 100, date: DAY, today: DAY });
  assert.deepEqual(rows(s).map((r) => r.includes('icon plus')), [false, false, false, false, true, true]);
  assert.ok(rows(sampleState(DAY)).some((r) => r.includes('icon plus') && /Payday/.test(r)));
});

test('quick-add: Home shows four, and More has the rest', () => {
  const s = budget();
  const count = (page) => String(page).match(/data-act="quick"/g)?.length ?? 0;
  for (let i = 1; i <= 4; i++) B.saveQuickAdd(s, null, { ...quick, name: `Item ${i}` });
  assert.equal(count(V.home(s, DAY)), 4);
  assert.doesNotMatch(String(V.home(s, DAY)), /quick-more/);
  for (let i = 5; i <= 6; i++) B.saveQuickAdd(s, null, { ...quick, name: `Item ${i}` });
  assert.equal(count(V.home(s, DAY)), 4);
  assert.match(String(V.home(s, DAY)), /More quick-adds \(2\)/);
  assert.match(String(V.quickMoreSheet(s)), /Item 5[\s\S]*Item 6/);
  assert.equal(count(V.quickMoreSheet(s)), 2);
});
