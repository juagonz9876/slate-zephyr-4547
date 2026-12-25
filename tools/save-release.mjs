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
B.setLockAfter?.(s, 'now');
B.setBackupEvery?.(s, 14);
B.checkState(s);

const commit = execFileSync('git', ['-C', fileURLToPath(root), 'log', '-1', '--format=%h']).toString().trim();
const backup = await seal(JSON.stringify(s), await createKey(PASSCODE));
writeFileSync(new URL(`../tests/saved/${version}.json`, import.meta.url), `${JSON.stringify({ version, commit, passcode: PASSCODE, state: s, backup })}\n`);
console.log(`tests/saved/${version}.json, from commit ${commit}`);
