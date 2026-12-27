// Run this for every released version: node tools/save-release.mjs
// It saves made-up data exactly as that version writes it. The tests then prove that every later version can still open it.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = process.argv[2] ? pathToFileURL(`${process.argv[2]}/`) : new URL('../', import.meta.url);
const load = (path) => import(new URL(path, root));
const [B, { createKey, seal }, { sampleState }] = await Promise.all(['js/engine.js', 'js/vault.js', 'tests/sample.mjs'].map(load));
const version = readFileSync(new URL('js/app.js', root), 'utf8').match(/VERSION = '([^']+)'/)[1];

const DAY = '2026-12-18';
const PASSCODE = '481592637'; // for this test file only
const s = sampleState(DAY);
const [first, second] = s.history.filter((h) => h.type === 'purchase');
B.editEntry(s, first.id, { amountCents: 1234, date: first.date, note: 'Edited, with ünïcode ⚡️', categoryId: 'cat-other', today: DAY });
B.voidEntry(s, second.id);
B.saveEnvelope(s, null, { name: 'Old trip', color: '#123456', icon: '✈️', targetCents: 5000, countsTowardSpendable: false, withdrawalNeeds: null, rule: null });
B.archiveEnvelope(s, s.envelopes.at(-1).id);
B.savePayout(s, null, { name: 'Music', amountCents: 999, dayOfMonth: 31, envelopeId: 'env-spending' }, DAY);
B.setPaySchedule(s, { frequency: 'biweekly', anchor: DAY }, DAY);
s.settings.lastBackupAt = '2026-12-10';
if (B.setReset) {
  B.setFeature(s, 'reset', true, '2026-12-10');
  B.setReset(s, { mode: 'fixed', amountCents: 500 });
}
B.setLeftoverTo?.(s, 'env-savings', '2026-12-10');
B.setLook?.(s, { theme: 'ocean', mode: 'light', accent: '#345678', dim: 45 });
if (B.pendingLeftover?.(s, '2027-01-08')?.leftoverCents) B.settleLeftover(s, 500, '2027-01-08');
B.transfer?.(s, { fromId: 'env-savings', toId: 'env-spending', amountCents: 700, date: DAY, note: 'Moved over', today: DAY });
B.saveQuickAdd?.(s, null, { name: 'Coffee', amountCents: 450, envelopeId: 'env-spending', categoryId: 'cat-food', note: '' });
const T = await load('js/tabs.js').catch(() => null); // tabs exist since 1.9.0
if (T) {
  B.setFeature(s, 'lending', true, DAY);
  const all = { date: DAY, today: DAY };
  const cover = { ...all, which: 'oldest', toId: 'source', fallbackId: 'env-spending' };
  const loan = T.lend(s, { ...all, newName: 'Sam', envelopeId: 'env-savings', amountCents: 3000, note: 'Car part' });
  const { personId } = loan;
  T.lend(s, { ...all, personId, envelopeId: null, amountCents: 5000, note: 'Owed from before' });
  const gift = T.lend(s, { ...all, newName: 'Zoë', kind: 'gift', envelopeId: 'env-savings', amountCents: 200, note: 'Flowers' });
  const paid = T.addPayment(s, { ...cover, personId, amountCents: 3500 });
  T.editPayment(s, paid.id, { ...cover, amountCents: 3200, note: 'Cash' });
  T.voidTabEntry(s, T.addPayment(s, { ...cover, personId, amountCents: 100 }).id);
  T.writeOff(s, { ...cover, personId, amountCents: 300 });
  T.voidTabEntry(s, gift.id);
  if (T.addTerms) { // statements exist since 1.10.0
    B.setFeature(s, 'statements', true, DAY);
    const terms = { text: 'Pays back $10 a month', date: '2026-12-10', dueDate: '2027-06-01', today: DAY };
    T.addTerms(s, personId, terms);
    T.editTerms(s, personId, { ...terms, text: 'Pays back $10 a month\nin cash' });
    T.addTerms(s, gift.personId, { ...terms, dueDate: null });
    T.voidTerms(s, gift.personId);
  }
  if (T.addRate) { // interest exists since 1.11.0
    B.setFeature(s, 'interest', true, DAY);
    const old = T.lend(s, { ...all, personId: gift.personId, envelopeId: 'env-savings', amountCents: 1000, note: 'Lamp', date: '2026-10-31' });
    const rate = { kind: 'simple', percent: '10', per: 'year', from: '2026-10-31' };
    const { id } = T.addRate(s, old.personId, rate);
    T.editRate(s, old.personId, id, { ...rate, kind: 'compound', percent: '0.797', per: 'month' });
    T.voidRate(s, old.personId, T.addRate(s, old.personId, { ...rate, percent: '3', from: '2026-12-01' }).id);
    T.addRate(s, personId, { ...rate, percent: '5', from: DAY });
    const both = T.addPayment(s, { ...cover, personId: old.personId, amountCents: 110 });
    T.editPayment(s, both.id, { ...cover, amountCents: 100, note: 'With interest' });
    T.writeOff(s, { ...cover, personId: old.personId, which: 'lent', amountCents: 50 });
  }
}
const D = await load('js/debts.js').catch(() => null); // "I owe" exists since 1.13.0
if (D) {
  B.setFeature(s, 'owing', true, DAY);
  const all = { date: DAY, today: DAY };
  const phone = D.addDebt(s, { ...all, name: 'Phone', totalCents: 10000, alreadyPaidCents: 1000, cash: null,
    schedule: ['2026-12-10', '2026-12-24', '2027-01-07', '2027-01-21'].map((date) => ({ date, cents: 2500 })) });
  const paid = D.payDebt(s, phone.id, { ...all, amountCents: 1500, envelopeId: 'env-savings' });
  D.editDebtEntry(s, paid.id, { ...all, amountCents: 1600, envelopeId: 'env-spending' });
  D.voidDebtEntry(s, D.payDebt(s, phone.id, { ...all, amountCents: 100, envelopeId: 'env-savings' }).id);
  D.forgiveDebt(s, phone.id, { ...all, amountCents: 400 });
  D.editDebt(s, phone.id, { ...all, name: 'Phone', totalCents: 11000, schedule: phone.schedule, cash: null });
  const cash = D.addDebt(s, { ...all, name: 'Zoë', totalCents: 2000, cash: { envelopeId: 'env-savings', cents: 2000 } });
  D.payDebt(s, cash.id, { ...all, amountCents: 500, envelopeId: 'env-savings' });
  D.voidDebt(s, D.addDebt(s, { ...all, name: 'Old one', totalCents: 700, cash: { envelopeId: 'env-savings', cents: 700 } }).id);
}
const P = await load('js/plans.js').catch(() => null); // payoff plans exist since 1.14.0
if (P) {
  B.setFeature(s, 'payoff', true, DAY);
  const pay = { date: DAY, today: DAY, envelopeId: 'env-savings' };
  const frame = { start: '2026-11-30', months: 6, deadline: '2027-05-30', every: 'monthly', target: '2027-04-30', first: '2026-12-30', today: DAY };
  const sofa = P.addPlan(s, { ...frame, name: 'Sofa', totalCents: 10000, alreadyPaidCents: 1000 });
  P.editPlanEntry(s, P.payPlan(s, sofa.id, { ...pay, amountCents: 700 }).id, { ...pay, amountCents: 800, envelopeId: 'env-spending' });
  P.voidPlanEntry(s, P.payPlan(s, sofa.id, { ...pay, amountCents: 100 }).id);
  P.movePlanDate(s, sofa.id, 2, '2027-02-03', DAY);
  P.editPlan(s, sofa.id, { ...frame, name: 'Sofa bed', again: true, totalCents: 11000, every: 'biweekly' });
  const old = P.addPlan(s, { ...frame, name: 'Lamp, café', totalCents: 500 });
  P.payPlan(s, old.id, { ...pay, amountCents: 200 });
  P.voidPlan(s, old.id);
}
const C = await load('js/cash.js').catch(() => null); // cash and bank exists since 1.15.0
if (C) {
  const on = { date: DAY, today: DAY };
  B.setFeature(s, 'totals', true, DAY);
  B.setFeature(s, 'checklist', true, DAY);
  C.startCash(s, 'each', DAY, { 'env-savings': { kept: 'hand', handCents: 1500 }, 'env-spending': { kept: 'hand', handCents: null } });
  const [{ groupId }] = B.savePayday(s, { payCents: 22000, ...on });
  const tick = C.tickEnvelope(s, groupId, 'env-savings', { today: DAY });
  C.editCash(s, tick.id, { ...on, amountCents: 3000 });
  C.voidCash(s, C.moveCash(s, { ...on, envelopeId: 'env-business', to: 'hand', amountCents: 500 }).id);
  const x = B.addPurchase(s, { ...on, envelopeId: 'env-savings', amountCents: 5000, note: 'Paid from both', categoryId: 'cat-other', place: 'hand' });
  B.editEntry(s, x.id, { ...on, amountCents: 5100, note: 'Paid from both', categoryId: 'cat-other', place: 'hand' });
}
if (B.leavingProtected) { // protected envelopes exist since 1.16.0
  B.setFeature(s, 'protect', true, DAY);
  B.saveEnvelope(s, 'env-business', { ...B.getEnvelope(s, 'env-business'), protected: true });
}
if (B.moveSeveral) { // "Add or take out money" exists since 1.19.0
  B.setFeature(s, 'inout', true, DAY);
  B.setQuickAmounts(s, [700, 2500]);
  const list = (cents) => ['env-savings', 'env-spending', 'env-bills'].map((envelopeId) => ({ envelopeId, amountCents: cents }));
  const [a, b] = B.moveSeveral(s, { dir: 'in', amounts: list(900), date: DAY, today: DAY, note: 'Together' });
  B.editEntry(s, a.id, { amountCents: 800, date: DAY, note: 'Together', envelopeId: a.envelopeId, today: DAY });
  B.voidEntry(s, b.id);
  B.moveSeveral(s, { dir: 'out', amounts: list(100), date: DAY, today: DAY });
}
B.setLockAfter?.(s, 'now');
B.setBackupEvery?.(s, 14);
B.checkState(s);

const commit = execFileSync('git', ['-C', fileURLToPath(root), 'log', '-1', '--format=%h']).toString().trim();
const backup = await seal(JSON.stringify(s), await createKey(PASSCODE));
writeFileSync(new URL(`../tests/saved/${version}.json`, import.meta.url), `${JSON.stringify({ version, commit, passcode: PASSCODE, state: s, backup })}\n`);
console.log(`tests/saved/${version}.json, from commit ${commit}`);
