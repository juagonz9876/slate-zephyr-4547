// Tabs and lending: loans, payments, write-offs, gifts, undo, archiving, and the check before every save. All names are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as B from '../js/engine.js';
import * as T from '../js/tabs.js';
import * as V from '../js/views.js';
import * as W from '../js/tab-views.js';
import { newBudget } from '../js/seed.js';
import { findEntries } from '../js/search.js';
import { TEXT } from '../js/text.js';

const DAY = '2026-12-18';
const [SAVE, SPEND, FUN] = ['env-savings', 'env-spending', 'env-fun'];
function budget(lending = true) {
  const s = newBudget('2026-12-01', { envelopes: ['savings', 'spending', 'fun', 'business'].map((key) => ({ key })) });
  B.setFeature(s, 'lending', lending, DAY);
  B.deposit(s, { envelopeId: SAVE, amountCents: 100000, date: '2026-12-01', today: DAY });
  B.deposit(s, { envelopeId: SPEND, amountCents: 20000, date: '2026-12-01', today: DAY });
  return s;
}
const bal = (s, id) => B.getEnvelope(s, id).balanceCents;
const lend = (s, who, changes = {}) => T.lend(s, { ...(s.people.some((p) => p.name === who) ? { personId: s.people.find((p) => p.name === who).id } : { newName: who }),
  envelopeId: SAVE, amountCents: 40000, date: DAY, note: 'Car part', today: DAY, ...changes });
const pay = (s, personId, amountCents, changes = {}) => T.addPayment(s, { personId, amountCents, which: 'oldest', toId: 'source', fallbackId: SPEND, date: DAY, today: DAY, ...changes });
const off = (s, personId, amountCents, changes = {}) => T.writeOff(s, { personId, amountCents, which: 'oldest', date: DAY, today: DAY, ...changes });
const status = (s, x) => T.statusOf(T.openCharges(s).find((c) => c.charge.id === x.id));
const good = (s) => B.checkState(JSON.parse(JSON.stringify(s)));
/** Everything that counts as money: balances, lent out and what each person owes. */
const facts = (s) => JSON.stringify([s.envelopes.map((e) => [e.balanceCents, T.lentOut(s, e.id)]), s.people.map((p) => T.owedBy(s, p.id))]);
/** Works on a copy like the app does, so a refused change leaves nothing behind. */
const refused = (s, change, message) => {
  const copy = structuredClone(s);
  assert.throws(() => change(copy), (e) => e instanceof B.BudgetError && message.test(e.message));
};

test('tabs: the example from the plan, step by step', () => {
  const s = budget();
  const x = lend(s, 'Sam');
  const at = () => [bal(s, SAVE), T.lentOut(s, SAVE), T.owedBy(s, x.personId)];
  assert.deepEqual(at(), [60000, 40000, 40000]);
  assert.equal(status(s, x), 'open');
  pay(s, x.personId, 12000);
  assert.deepEqual(at(), [72000, 28000, 28000]);
  assert.equal(status(s, x), 'partly');
  off(s, x.personId, 8000);
  assert.deepEqual(at(), [72000, 20000, 20000]);
  pay(s, x.personId, 20000, { toId: FUN });
  assert.deepEqual([...at(), bal(s, FUN)], [72000, 0, 0, 20000]);
  assert.equal(status(s, x), 'written');
  good(s);
});

test('tabs: lent money is never in Left to spend or "Can I afford this?"', () => {
  const s = budget();
  assert.equal(B.leftToSpend(s).cents, 20000);
  lend(s, 'Sam', { envelopeId: SPEND, amountCents: 15000 });
  assert.equal(B.leftToSpend(s).cents, 5000);
  assert.equal(B.canAfford(s, SPEND, 6000).enough, false);
  assert.match(String(V.envelope(s, SPEND, DAY, 9)), /\$50\.00 available, \$150\.00 lent out/);
  assert.match(String(V.home(s, DAY)), /Owed to me<\/span><span class="muted">\$150\.00/);
});

test('tabs: "just record it" owes money without touching an envelope', () => {
  const s = budget();
  const before = s.envelopes.map((e) => e.balanceCents);
  const x = lend(s, 'Riley', { envelopeId: null, amountCents: 5000 });
  assert.deepEqual(s.envelopes.map((e) => e.balanceCents), before);
  assert.equal(T.totalOwed(s), 5000);
  assert.equal(s.history.length, 2);
  refused(s, (c) => pay(c, x.personId, 1000, { fallbackId: null }), /which envelope the money goes into/);
  pay(s, x.personId, 5000);
  assert.equal(bal(s, SPEND), 25000);
  good(s);
});

test('gifts: leave the envelope and are never owed', () => {
  const s = budget();
  const g = lend(s, 'Sam', { kind: 'gift', amountCents: 2500, note: 'Birthday' });
  assert.deepEqual([bal(s, SAVE), T.totalOwed(s), T.lentOut(s, SAVE)], [97500, 0, 0]);
  refused(s, (c) => lend(c, 'Sam', { kind: 'gift', envelopeId: null }), /which envelope/);
  T.voidTabEntry(s, g.id);
  assert.equal(bal(s, SAVE), 100000);
  T.undoTabEntry(s, g.id);
  assert.equal(bal(s, SAVE), 97500);
  good(s);
});

test('payments: oldest first, one charge, or split, each back to its own envelope', () => {
  const s = budget();
  const late = lend(s, 'Sam', { note: 'Late', date: '2026-12-10', envelopeId: SPEND, amountCents: 5000 });
  const early = lend(s, 'Sam', { note: 'Early', date: '2026-12-05', amountCents: 4000 });
  const who = late.personId;
  const p = pay(s, who, 6000);
  assert.deepEqual(p.parts.map((x) => [x.chargeId, x.cents, x.envelopeId]), [[early.id, 4000, SAVE], [late.id, 2000, SPEND]]);
  assert.deepEqual([bal(s, SAVE), bal(s, SPEND)], [100000, 17000]);
  T.voidTabEntry(s, p.id);
  pay(s, who, 1000, { which: late.id });
  assert.equal(T.openCharges(s).find((c) => c.charge.id === late.id).open, 4000);
  const split = T.addPayment(s, { personId: who, which: 'split', split: { [early.id]: 100, [late.id]: 200 }, toId: FUN, date: DAY, today: DAY });
  assert.equal(split.amountCents, 300);
  assert.equal(bal(s, FUN), 300);
  refused(s, (c) => pay(c, who, 4001, { which: early.id }), /Only \$39\.00 is left on “Early”/);
  refused(s, (c) => pay(c, who, 99999), /only owes/);
  refused(s, (c) => pay(c, who, 100, { date: '2026-12-01' }), /dated after/);
  good(s);
});

test('payments: an extra amount can be added as normal money in, and both are undone', () => {
  const s = budget();
  const x = lend(s, 'Sam', { amountCents: 1000 });
  const before = facts(s);
  const input = { personId: x.personId, amountCents: 1500, which: 'oldest', toId: 'source', date: DAY, today: DAY };
  const { payment, extra } = T.addPaymentWithExtra(s, { ...input, extraToId: SAVE });
  assert.deepEqual([payment.amountCents, extra.amountCents, extra.type, bal(s, SAVE), T.totalOwed(s)], [1000, 500, 'deposit', 100500, 0]);
  B.voidEntry(s, extra.id);
  T.voidTabEntry(s, payment.id);
  assert.equal(facts(s), before);
  good(s);
});

test('undo: every kind of entry can be edited, undone, deleted and brought back, with both sides together', () => {
  const s = budget();
  const x = lend(s, 'Sam');
  const steps = [
    [x, (c) => T.editLend(c, x.id, { envelopeId: SPEND, amountCents: 1000, date: '2026-12-17', note: 'Tires', today: DAY })],
    [x, (c) => T.editLend(c, x.id, { envelopeId: null, amountCents: 1000, date: DAY, note: 'Tires', today: DAY })],
  ];
  const g = lend(s, 'Sam', { kind: 'gift', amountCents: 700 });
  steps.push([g, (c) => T.editLend(c, g.id, { envelopeId: FUN, amountCents: 900, date: DAY, note: 'Flowers', today: DAY })]);
  for (const [entry, edit] of steps) {
    const before = facts(s);
    edit(s);
    good(s);
    assert.notEqual(facts(s), before);
    T.undoTabEntry(s, entry.id);
    assert.equal(facts(s), before);
    T.voidTabEntry(s, entry.id);
    good(s);
    T.undoTabEntry(s, entry.id);
    assert.equal(facts(s), before);
  }
  const p = pay(s, x.personId, 5000);
  const w = off(s, x.personId, 2000, { reason: 'gift' });
  for (const [entry, edit] of [
    [p, () => T.editPayment(s, p.id, { amountCents: 9000, which: 'oldest', toId: FUN, date: DAY, today: DAY })],
    [w, () => T.editWriteOff(s, w.id, { amountCents: null, which: 'oldest', reason: 'forgiven', date: DAY, today: DAY })],
  ]) {
    const before = facts(s);
    edit();
    good(s);
    assert.notEqual(facts(s), before);
    T.undoTabEntry(s, entry.id);
    assert.equal(facts(s), before);
    T.voidTabEntry(s, entry.id);
    T.undoTabEntry(s, entry.id);
    assert.equal(facts(s), before);
    good(s);
  }
});

test('undo: works the same from the envelope’s history as from the tab', () => {
  const s = budget();
  const x = lend(s, 'Sam');
  const h = s.history.at(-1);
  assert.deepEqual([h.type, h.amountCents, h.groupId], ['lend', -40000, x.id]);
  B.voidEntry(s, h.id);
  assert.deepEqual([x.voided, bal(s, SAVE), T.totalOwed(s)], [true, 100000, 0]);
  B.undoChange(s, h.id);
  assert.deepEqual([x.voided, bal(s, SAVE), T.totalOwed(s)], [undefined, 60000, 40000]);
  assert.throws(() => B.editEntry(s, h.id, { amountCents: 1, date: DAY, note: 'x', today: DAY }), /belongs to Owed to me/);
  good(s);
});

test('deleting: a charge with a payment or write-off is refused and says what to remove', () => {
  const s = budget();
  const x = lend(s, 'Sam');
  const p = pay(s, x.personId, 5000);
  refused(s, (c) => T.voidTabEntry(c, x.id), /“Car part” already has a payment or write-off of \$50\.00 from .*Dec 18/);
  refused(s, (c) => T.editLend(c, x.id, { envelopeId: SAVE, amountCents: 4999, date: DAY, note: 'x', today: DAY }), /already has a payment/);
  T.editLend(s, x.id, { envelopeId: SAVE, amountCents: 40000, date: '2026-12-10', note: 'Car part', today: DAY });
  T.editPayment(s, p.id, { amountCents: 5000, which: 'oldest', toId: 'source', date: '2026-12-12', today: DAY });
  refused(s, (c) => T.editLend(c, x.id, { envelopeId: SAVE, amountCents: 40000, date: '2026-12-15', note: 'x', today: DAY }), /charge comes first/);
  T.voidTabEntry(s, p.id);
  T.voidTabEntry(s, x.id);
  refused(s, (c) => T.undoTabEntry(c, p.id), /“Car part” was deleted\. Bring that charge back first/);
  T.undoTabEntry(s, x.id);
  T.undoTabEntry(s, p.id);
  good(s);
});

test('deleting: bringing back a payment can’t pay a charge twice', () => {
  const s = budget();
  const x = lend(s, 'Sam', { amountCents: 1000 });
  const p = pay(s, x.personId, 1000);
  T.voidTabEntry(s, p.id);
  pay(s, x.personId, 800);
  refused(s, (c) => T.undoTabEntry(c, p.id), /Only \$2\.00 is left/);
});

test('archiving: refused while money is lent out, naming who owes what with a link to each tab', () => {
  const s = budget();
  const a = lend(s, 'Sam', { amountCents: 60000 });
  const b = lend(s, 'Riley', { amountCents: 40000 });
  assert.equal(bal(s, SAVE), 0);
  assert.throws(() => B.archiveEnvelope(s, SAVE), (e) => {
    assert.match(e.message, /Sam still owes \$600\.00 and Riley still owes \$400\.00 from Savings/);
    assert.deepEqual(e.links.map((l) => l.to), [`person/${a.personId}`, `person/${b.personId}`]);
    return e instanceof B.BudgetError;
  });
  const p = pay(s, a.personId, 60000, { toId: FUN });
  const w = off(s, b.personId, null);
  B.archiveEnvelope(s, SAVE);
  good(s);
  // Nothing may reopen a loan where nobody would see it, even when the money went to another envelope.
  for (const id of [p.id, w.id]) refused(s, (c) => T.voidTabEntry(c, id), /Savings, which is archived\. Bring Savings back/);
  refused(s, (c) => T.editPayment(c, p.id, { amountCents: 100, which: 'oldest', toId: FUN, date: DAY, today: DAY }), /archived/);
  refused(s, (c) => T.voidTabEntry(c, a.id), /Bring Savings back/);
  B.unarchiveEnvelope(s, SAVE);
  T.voidTabEntry(s, p.id);
  assert.equal(T.lentOut(s, SAVE), 60000);
  good(s);
});

test('archiving: a payment’s envelope can’t change while archived either', () => {
  const s = budget();
  const x = lend(s, 'Sam', { amountCents: 1000 });
  const p = pay(s, x.personId, 1000, { toId: FUN });
  B.transfer(s, { fromId: FUN, toId: SPEND, amountCents: 1000, date: DAY, today: DAY });
  B.archiveEnvelope(s, FUN);
  refused(s, (c) => T.voidTabEntry(c, p.id), /Bring Fun back/);
  T.editPayment(s, p.id, { amountCents: 1000, which: 'oldest', toId: FUN, note: 'Cash', date: DAY, today: DAY }); // only the note
  good(s);
});

test('a person’s page: two main buttons, and the rest behind More', () => {
  const s = budget();
  const x = lend(s, 'Sam');
  const page = () => String(W.personTab(s, x.personId, DAY));
  const acts = (html) => [...String(html).matchAll(/data-act="([^"]+)"/g)].map((m) => m[1]).filter((a) => !['go', 'tab-entry'].includes(a));
  assert.deepEqual(acts(page()), ['pay', 'lend', 'person-more']);
  assert.match(page(), /Lend more[\s\S]*More<\/span><span class="muted">Write off, Change name/);
  assert.deepEqual(acts(W.moreSheet(s, x.personId, DAY)), ['write-off', 'rename-person']);
  B.setFeature(s, 'statements', true, DAY);
  B.setFeature(s, 'interest', true, DAY);
  assert.match(page(), /data-to="statement\/[\s\S]*data-to="interest\/[^>]*><span>Interest<\/span><span class="muted">No interest[\s\S]*data-act="person-more"/);
  pay(s, x.personId, x.amountCents);
  assert.deepEqual(acts(page()), ['lend', 'person-more']);
  assert.deepEqual(acts(W.moreSheet(s, x.personId, DAY)), ['rename-person']);
});

test('words: the old names for this feature are gone', () => {
  const all = [];
  const collect = (v) => { if (typeof v === 'string') all.push(v); else if (typeof v === 'function') all.push(String(v)); else Object.values(v).forEach(collect); };
  collect(TEXT.en);
  const browserTabs = /another tab|only one tab|private tab|Payday tab/i; // other kinds of tabs
  for (const words of all) assert.doesNotMatch(words.replace(browserTabs, ''), /\btabs?\b|lend from this/i);
});

test('switch: starts off, changes nothing while off, and can’t hide open loans', () => {
  const s = budget(false);
  assert.equal(newBudget(DAY, { envelopes: [{ key: 'fun' }] }).settings.features.lending, false);
  refused(s, (c) => lend(c, 'Sam'), /Turn on Owed to me/);
  assert.doesNotMatch(String(V.home(s, DAY)), /owed-to-me|lent out/);
  B.setFeature(s, 'lending', true, DAY);
  const x = lend(s, 'Sam');
  assert.throws(() => B.setFeature(s, 'lending', false, DAY), (e) => /Sam still owes \$400\.00/.test(e.message) && e.links.length === 1);
  const p = pay(s, x.personId, 40000);
  B.setFeature(s, 'lending', false, DAY);
  good(s);
  refused(s, (c) => T.voidTabEntry(c, p.id), /Turn on Owed to me/);
});

test('people: names are required and not repeated', () => {
  const s = budget();
  lend(s, 'Sam');
  refused(s, (c) => T.lend(c, { newName: ' sam ', envelopeId: SAVE, amountCents: 1, date: DAY, note: 'x', today: DAY }), /Sam is already in Owed to me/);
  refused(s, (c) => lend(c, ' '), /Enter the person/);
  refused(s, (c) => lend(c, 'Riley', { note: ' ' }), /short note/);
  refused(s, (c) => lend(c, 'Riley', { amountCents: 0 }), /above \$0\.00/);
  refused(s, (c) => lend(c, 'Riley', { date: '2026-12-19' }), /future/);
  T.renamePerson(s, s.people[0].id, 'Samuel');
  assert.equal(s.people[0].name, 'Samuel');
});

test('$10,000 warning: starts at $8,000, is stronger above $10,000, and adds up everything one person owes', () => {
  assert.deepEqual([799999, 800000, 1000000, 1000001].map(T.limitLevel), [0, 1, 1, 2]);
  const s = budget();
  const x = lend(s, 'Sam', { envelopeId: null, amountCents: 790000 });
  assert.doesNotMatch(String(W.personTab(s, x.personId, DAY)), /10,000/);
  lend(s, 'Sam', { amountCents: 10000 });
  assert.match(String(W.personTab(s, x.personId, DAY)), /close to \$10,000/);
  assert.match(String(W.owedToMe(s, DAY)), /close to \$10,000/);
  lend(s, 'Sam', { envelopeId: null, amountCents: 250000 });
  assert.match(String(W.personTab(s, x.personId, DAY)), /more than \$10,000[\s\S]*not tax advice/);
});

test('Owed to me: the total, each person, the envelope and the status of every charge', () => {
  const s = budget();
  const a = lend(s, 'Sam');
  lend(s, 'Riley', { amountCents: 1000, note: 'Lunch', envelopeId: null });
  const c = lend(s, 'Kim', { amountCents: 2000, note: 'Ticket' });
  lend(s, 'Kim', { amountCents: 500, note: 'Snack', kind: 'gift' });
  pay(s, a.personId, 100);
  off(s, c.personId, null);
  const text = String(W.owedToMe(s, DAY)).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  assert.match(text, /Owed to me In total \$409\.00/);
  assert.match(text, /Sam \$399\.00 Car part .*Savings Partly paid \$400\.00 \$399\.00 left/);
  assert.match(text, /Riley \$10\.00 Lunch .*No envelope Open/);
  assert.match(text, /Nothing owed Kim \$0\.00 Ticket .*Savings Written off/);
});

test('one tab: the running balance follows the dates', () => {
  const s = budget();
  const a = lend(s, 'Sam', { date: '2026-12-02', amountCents: 20000 });
  const b = lend(s, 'Sam', { date: '2026-12-10', amountCents: 5000, note: 'Lunch' });
  const p = pay(s, a.personId, 8000, { date: '2026-12-05' });
  assert.deepEqual([...T.runningBalances(s, a.personId)], [[a.id, 20000], [p.id, 12000], [b.id, 17000]]);
  const page = String(W.personTab(s, a.personId, DAY));
  for (const after of ['Dec 2 · Savings · Sam owed $200.00 after this', 'Dec 10 · Savings · Sam owed $170.00 after this', 'Into Savings · Sam owed $120.00 after this']) assert.ok(page.includes(after), after);
  assert.doesNotMatch(page, /Balance/);
});

test('written off: charges are crossed out like deleted entries, but only once nothing is left', () => {
  const s = budget();
  const a = lend(s, 'Sam');
  const crossed = (x) => [W.personTab(s, a.personId, DAY), W.owedToMe(s, DAY)].map((page) => new RegExp(`class="row void" data-act="tab-entry" data-id="${x.id}"`).test(page));
  const w = off(s, a.personId, 100);
  assert.deepEqual(crossed(a), [false, false]);
  const rest = off(s, a.personId, null);
  assert.deepEqual(crossed(a), [true, true]);
  T.voidTabEntry(s, rest.id);
  assert.deepEqual(crossed(a), [false, false]);
  T.undoTabEntry(s, rest.id);
  assert.deepEqual(crossed(a), [true, true]);
  T.voidTabEntry(s, w.id);
  T.voidTabEntry(s, rest.id);
  pay(s, a.personId, 40000);
  assert.deepEqual(crossed(a), [false, false]); // paid back is not crossed out
});

test('search: finds loans, payments and gifts by person, kind and note', () => {
  const s = budget();
  const x = lend(s, 'Zoë');
  pay(s, x.personId, 100);
  lend(s, 'Zoë', { kind: 'gift', note: 'Flowers', amountCents: 100 });
  const found = (search) => findEntries(s, { search }, DAY).length;
  assert.deepEqual([found('zoe'), found('lent'), found('paid'), found('gift'), found('car part')], [3, 1, 1, 1, 1]);
  assert.match(String(V.home(s, DAY)), /Paid back by Zoë/);
});

test('forms: every form shows up and names can never run as code', () => {
  const s = budget();
  const x = lend(s, '<img src=x>', { note: '<b>hi' });
  lend(s, '<img src=x>', { note: '"><script>', envelopeId: null });
  const p = pay(s, x.personId, 100);
  const w = off(s, x.personId, 100);
  const g = lend(s, '<img src=x>', { kind: 'gift', amountCents: 5 });
  const input = { amountCents: 500, which: 'oldest', toId: 'source', fallbackId: SPEND, date: DAY };
  const pages = [W.owedToMe(s, DAY), W.personTab(s, x.personId, DAY), W.lendSheet(s, {}, DAY), W.paymentSheet(s, x.personId, DAY), W.writeOffSheet(s, x.personId, DAY),
    W.renameSheet(s.people[0]), W.paymentPreview(s, x.personId, input), ...[x, p, w, g].map((e) => W.tabEntrySheet(s, e, DAY))];
  T.voidTabEntry(s, g.id);
  pages.push(W.tabEntrySheet(s, g, DAY), V.home(s, DAY), V.envelope(s, SAVE, DAY, 9));
  for (const page of pages) assert.doesNotMatch(String(page), /<img|<script|<b>|undefined|\[object|NaN/);
});

test('reset: clears tabs too, so no loan is left without its history', () => {
  const s = budget();
  lend(s, 'Sam');
  B.resetToEmpty(s, DAY);
  assert.deepEqual([s.people, s.tabEntries, s.history], [[], [], []]);
  good(s);
});

test('saving: anything that doesn’t add up is refused', () => {
  const s = budget();
  const x = lend(s, 'Sam');
  const p = pay(s, x.personId, 5000);
  const w = off(s, x.personId, 1000);
  assert.ok(B.balancesHold(s, structuredClone(s)));
  const last = (c, type) => c.history.findLast((h) => h.type === type);
  const one = (c, id) => c.tabEntries.find((e) => e.id === id);
  const both = (c, h, by) => { h.amountCents += by; B.getEnvelope(c, h.envelopeId).balanceCents += by; };
  const damages = {
    'loan changed on the tab only': (c) => { one(c, x.id).amountCents += 1; },
    'loan changed in the envelope only': (c) => both(c, last(c, 'lend'), -1),
    'loan lost its history': (c) => { const h = last(c, 'lend'); both(c, h, 40000); c.history = c.history.filter((y) => y !== h); },
    'history lost its loan': (c) => { c.tabEntries = c.tabEntries.filter((y) => y.id !== x.id); },
    'payment changed in the envelope only': (c) => both(c, last(c, 'repaid'), 1),
    'payment went elsewhere': (c) => { one(c, p.id).parts[0].envelopeId = FUN; },
    'parts don’t add up': (c) => { one(c, p.id).parts[0].cents -= 1; },
    'paid past what is owed': (c) => { const y = one(c, w.id); y.amountCents = y.parts[0].cents = 35001; },
    'write-off of nothing': (c) => { const y = one(c, w.id); y.amountCents = y.parts[0].cents = 0; },
    'half a cent': (c) => { const y = one(c, w.id); y.amountCents = y.parts[0].cents = 10.5; },
    'deleted on one side': (c) => { one(c, p.id).voided = true; },
    'charge deleted under a payment': (c) => { one(c, x.id).voided = true; const h = last(c, 'lend'); both(c, h, 40000); h.voided = true; },
    'wrong person': (c) => { c.people.push({ id: 'person-2', name: 'Riley' }); one(c, w.id).personId = 'person-2'; },
    'no such person': (c) => { c.people = []; },
    'different dates': (c) => { last(c, 'repaid').date = '2026-12-17'; },
    'archived with a loan': (c) => { B.getEnvelope(c, SAVE).archived = true; },
    'switched off with a loan': (c) => { c.settings.features.lending = false; },
    'missing list': (c) => { delete c.tabEntries; },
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

test('saving: thousands of random changes in random order, and everything still adds up', () => {
  let seed = 7;
  const random = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n; };
  const pick = (list) => list[random(list.length)];
  const days = ['2026-12-01', '2026-12-05', '2026-12-10', '2026-12-14', DAY];
  let done = 0;
  let undone = 0;
  const kinds = new Set();
  for (let round = 0; round < 12; round++) {
    let s = budget();
    B.deposit(s, { envelopeId: FUN, amountCents: 50000, date: '2026-12-01', today: DAY });
    for (let i = 0; i < 400; i++) {
      const next = structuredClone(s);
      const envs = [...s.envelopes.map((e) => e.id), null];
      const x = s.tabEntries.length ? pick(s.tabEntries) : null;
      const person = s.people.length ? pick(s.people).id : null;
      const cover = () => ({ which: random(3) ? 'oldest' : pick(s.tabEntries).id, amountCents: 1 + random(9000), toId: pick(['source', 'keep', ...envs.slice(0, -1)]), fallbackId: SPEND, date: pick(days), note: 'n', today: DAY });
      const loan = () => ({ envelopeId: pick(envs), amountCents: 1 + random(20000), date: pick(days), note: `Thing ${i}`, today: DAY });
      const edit = () => (x.kind === 'payment' ? T.editPayment(next, x.id, cover()) : x.kind === 'writeoff' ? T.editWriteOff(next, x.id, cover()) : T.editLend(next, x.id, loan()));
      const [name, change] = pick([
        ['lend', () => lend(next, pick(['Sam', 'Riley', 'Kim']), { ...loan(), kind: random(5) ? 'charge' : 'gift' })],
        ['pay', () => person && T.addPayment(next, { personId: person, ...cover() })],
        ['pay', () => person && T.addPayment(next, { personId: person, ...cover() })],
        ['write off', () => person && T.writeOff(next, { personId: person, ...cover() })],
        ['edit', () => x && edit()],
        ['delete', () => x && T.voidTabEntry(next, x.id)],
        ['undo', () => x && T.undoTabEntry(next, x.id)],
        ['from history', () => { const h = pick(s.history); (h.voided ? B.undoChange : B.voidEntry)(next, h.id); }],
        ['archive', () => { const e = pick(next.envelopes); if (e.archived) B.unarchiveEnvelope(next, e.id); else { if (e.balanceCents > 0) B.withdraw(next, { envelopeId: e.id, amountCents: e.balanceCents, date: DAY, note: 'x', today: DAY }); B.archiveEnvelope(next, e.id); } }],
      ]);
      const was = facts(s);
      try { change(); } catch (error) {
        assert.ok(error instanceof B.BudgetError, String(error.stack));
        assert.equal(facts(s), was);
        continue;
      }
      assert.ok(B.balancesHold(s, next), name);
      // Whatever was just changed on a tab can be taken back, and the money is exactly as before.
      if (['edit', 'delete'].includes(name) && x && JSON.stringify(next.tabEntries) !== JSON.stringify(s.tabEntries)) {
        const back = structuredClone(next);
        T.undoTabEntry(back, x.id);
        assert.equal(facts(back), was, name);
        assert.ok(B.balancesHold(next, back));
        undone += 1;
      }
      kinds.add(name);
      done += 1;
      s = next;
    }
    good(s);
  }
  assert.ok(done > 1500 && undone > 200 && kinds.size === 8, `${done} ${undone} ${[...kinds]}`);
});

test('words: new screens take every word from text.js, and every language has all of them', () => {
  for (const f of ['tabs', 'tab-views', 'tab-actions', 'interest', 'interest-views', 'debts', 'debt-views', 'debt-actions', 'plans', 'plan-views', 'plan-actions', 'cash', 'cash-views', 'cash-actions', 'in-out']) {
    const code = readFileSync(new URL(`../js/${f}.js`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$|\s\/\/ .*$/gm, '');
    const typed = [...code.matchAll(/>\s*([A-Za-z][a-z]+[^<>$`()]*)<\//g)].map((m) => m[1]);
    assert.deepEqual(typed, [], f);
    assert.doesNotMatch(code, /fail\((['"`])/, f);
  }
  const shape = (v) => (v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shape(x)])) : typeof v);
  for (const [language, words] of Object.entries(TEXT)) assert.deepEqual(shape(words), shape(TEXT.en), language);
});
