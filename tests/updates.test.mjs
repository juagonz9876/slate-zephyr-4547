// The data safety rule: every version ever released can be updated without losing or changing anything.
// tests/saved has data exactly as each release wrote it. Add a file per release with tools/save-release.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as B from '../js/engine.js';
import { openWithPasscode, readBox } from '../js/vault.js';
import { sampleState } from './sample.mjs';

const dir = new URL('saved/', import.meta.url);
const releases = readdirSync(dir).map((f) => JSON.parse(readFileSync(new URL(f, dir), 'utf8')));

/** Everything the person entered or chose. New settings may be added, but nothing old may change. */
function sameBudget(now, old) {
  for (const list of ['history', 'envelopes', 'categories', 'scheduledPayouts', 'isSample']) assert.deepEqual(now[list], old[list], list);
  const { features, reset, ...rest } = old.settings;
  for (const [key, value] of Object.entries(rest)) assert.deepEqual(now.settings[key], value, key);
  for (const [key, value] of Object.entries(features)) assert.equal(now.settings.features[key], value, key);
  for (const [key, value] of Object.entries(reset ?? {})) assert.deepEqual(now.settings.reset[key], value, key);
}

test('updates: every release since 1.2.0 has saved data to test with', () => {
  assert.deepEqual(releases.map((r) => r.version).slice(0, 3), ['1.2.0', '1.3.0', '1.4.0']);
  for (const r of releases) assert.ok(r.state.history.some((h) => h.voided) && r.state.history.some((h) => h.edits) && r.state.envelopes.some((e) => e.archived), r.version);
});

for (const { version, state, backup, passcode } of releases) {
  test(`updates: ${version} keeps balances, history and settings`, () => {
    const text = JSON.stringify(state);
    const next = B.openSaved(text);
    B.checkState(next);
    sameBudget(next, state);
    assert.equal(next.schemaVersion, B.SCHEMA_VERSION);
    assert.deepEqual(B.openSaved(JSON.stringify(next)), next); // opening again changes nothing
    if (state.schemaVersion < 5) assert.equal(next.settings.lockAfter, 'old'); // the lock works as it did
  });
  test(`updates: a backup file made in ${version} opens`, async () => {
    const { text } = await openWithPasscode(readBox(JSON.stringify(backup)), passcode);
    sameBudget(B.readState(text), state);
  });
}

test('updates: a problem refuses clearly instead of opening wrong data', () => {
  const quiet = console.error;
  console.error = () => {};
  try {
    for (const { state } of releases.filter((r) => r.state.schemaVersion < B.SCHEMA_VERSION)) {
      for (const damage of [(s) => { s.envelopes[0].balanceCents += 1; }, (s) => { delete s.history; }, (s) => { s.settings = null; }, (s) => { s.schemaVersion = 0; }]) {
        const s = structuredClone(state);
        damage(s);
        assert.throws(() => B.openSaved(JSON.stringify(s)), B.UpdateError);
      }
    }
    assert.throws(() => B.openSaved('{'), B.UpdateError);
    assert.throws(() => B.openSaved(JSON.stringify({ ...sampleState('2026-12-18'), schemaVersion: 99 })), /newer version/);
  } finally { console.error = quiet; }
});

test('backup reminder: due when never saved, too old, or the passcode changed, unless it is off', () => {
  const s = sampleState('2026-12-18');
  assert.equal(B.backupDue(s, '2026-12-18'), 'never');
  B.backedUp(s, '2026-12-18');
  assert.equal(B.backupDue(s, '2026-12-25'), null);
  assert.equal(B.backupDue(s, '2026-12-26'), 'old');
  B.setBackupEvery(s, 30);
  assert.equal(B.backupDue(s, '2026-12-26'), null);
  s.settings.passcodeChanged = true;
  assert.equal(B.backupDue(s, '2026-12-19'), 'changed');
  B.setBackupEvery(s, null);
  assert.equal(B.backupDue(s, '2028-01-01'), null);
  for (const bad of [0, 1.5, 366, '7']) assert.throws(() => B.setBackupEvery(s, bad), B.BudgetError);
  for (const bad of [2, 'never', null, 1e9]) assert.throws(() => B.setLockAfter(s, bad), B.BudgetError);
});
