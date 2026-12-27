// The data safety rule: every version ever released can be updated without losing or changing anything.
// tests/saved has data exactly as each release wrote it. Add a file per release with tools/save-release.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as B from '../js/engine.js';
import * as C from '../js/cash.js';
import * as D from '../js/debts.js';
import * as P from '../js/plans.js';
import { tabEntryOf } from '../js/tabs.js';
import { byVersion, releases } from '../tools/releases.mjs';
import { openWithPasscode, readBox } from '../js/vault.js';
import { sampleState } from './sample.mjs';

/** Everything the person entered or chose. New settings may be added, but nothing old may change. */
function sameBudget(now, old) {
  for (const list of ['history', 'envelopes', 'categories', 'scheduledPayouts', 'isSample']) assert.deepEqual(now[list], old[list], list);
  for (const list of ['quickAdds', 'people', 'tabEntries', 'debts', 'plans']) assert.deepEqual(now[list], old[list] ?? [], list);
  assert.deepEqual(now.cash, old.cash ?? { start: 'bank', moves: [], checklists: [] }, 'cash');
  const { features, reset, ...rest } = old.settings;
  for (const [key, value] of Object.entries(rest)) assert.deepEqual(now.settings[key], value, key);
  for (const [key, value] of Object.entries(features)) assert.equal(now.settings.features[key], value, key);
  for (const [key, value] of Object.entries(reset ?? {})) assert.deepEqual(now.settings.reset[key], value, key);
}

test('updates: every release since 1.2.0 has saved data to test with', () => {
  const known = ['1.2.0', '1.3.0', '1.4.0', '1.5.0', '1.6.0', '1.7.0', '1.7.1', '1.9.0', '1.10.0'];
  assert.deepEqual(releases.map((r) => r.version).slice(0, known.length), known);
  assert.deepEqual(['1.10.0', '1.9.0', '1.2.0'].sort(byVersion), ['1.2.0', '1.9.0', '1.10.0']); // as numbers, not as text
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
  test(`updates: every entry from ${version} can be deleted and brought back`, () => {
    const s = B.openSaved(JSON.stringify(state));
    const balances = () => s.envelopes.map((e) => e.balanceCents);
    const before = balances();
    for (const h of s.history) {
      if (B.getEnvelope(s, h.envelopeId).archived) continue;
      if (tabEntryOf(s, h)) continue; // tabs have their own rules, checked in tabs.test.mjs
      if (D.debtOf(s, h)) continue; // debts are checked below
      if (P.planOf(s, h)) continue; // and plans
      const was = [h.voided, h.amountCents, h.date, h.note, h.envelopeId];
      if (h.voided) { B.undoChange(s, h.id); assert.ok(h.amountCents); B.voidEntry(s, h.id); }
      else { B.voidEntry(s, h.id); assert.equal(h.amountCents, 0); B.undoChange(s, h.id); }
      assert.deepEqual([h.voided, h.amountCents, h.date, h.note, h.envelopeId], was);
      assert.deepEqual(balances(), before);
    }
    for (const d of s.debts) {
      const facts = () => JSON.stringify([balances(), !!d.voided, d.totalCents, D.sumsOf(d), D.datesOf(d)]);
      const was = facts();
      const turns = [[d, D.voidDebt, D.undoDebt], ...(d.voided ? [] : d.entries.map((x) => [x, D.voidDebtEntry, D.undoDebtEntry]))];
      for (const [x, remove, back] of turns) {
        for (const step of x.voided ? [back, remove] : [remove, back]) { step(s, x.id); B.checkState(s); }
        assert.equal(facts(), was);
      }
    }
    for (const plan of s.plans) {
      const facts = () => JSON.stringify([balances(), !!plan.voided, plan.totalCents, P.planSums(plan), plan.schedule]);
      const was = facts();
      const turns = [[plan, P.voidPlan, P.undoPlan], ...(plan.voided ? [] : plan.entries.map((x) => [x, P.voidPlanEntry, P.undoPlanEntry]))];
      for (const [x, remove, back] of turns) {
        for (const step of x.voided ? [back, remove] : [remove, back]) { step(s, x.id); B.checkState(s); }
        assert.equal(facts(), was);
      }
    }
    B.checkState(s);
  });
  test(`updates: a backup file made in ${version} opens`, async () => {
    const { text } = await openWithPasscode(readBox(JSON.stringify(backup)), passcode);
    sameBudget(B.readState(text), state);
  });
}

/** Makes one update step itself stop, by the data version it leads to: older data can't already have what that step adds. */
const FORCED = [[7, (s) => { s.tabEntries = [{ id: 'unexpected' }]; }], [8, (s) => { s.settings.features.statements = 'unexpected'; }],
  [9, (s) => { s.settings.features.interest = 'unexpected'; }], [10, (s) => { s.debts = [{ id: 'unexpected' }]; }],
  [11, (s) => { s.plans = [{ id: 'unexpected' }]; }], [12, (s) => { s.cash = { unexpected: true }; }], [13, (s) => { s.settings.features.protect = 'unexpected'; }],
  [14, (s) => { s.settings.quickAmounts = 'unexpected'; }]];

/** Takes out what version 14 added. */
function withoutInOut(s) {
  delete s.settings.features.inout;
  delete s.settings.quickAmounts;
}
/** Takes out what versions 12 to 14 added, to compare with data from before them. */
function withoutCash(s) {
  delete s.cash;
  for (const f of C.CASH_SWITCHES) delete s.settings.features[f];
  delete s.settings.features.protect;
  withoutInOut(s);
}

test('updates: tabs and lending start switched off and empty', () => {
  for (const { state } of releases.filter((r) => r.state.schemaVersion < 7)) {
    const s = B.openSaved(JSON.stringify(state));
    assert.deepEqual([s.settings.features.lending, s.people, s.tabEntries], [false, [], []]);
  }
});

test('updates: statements start switched off, and nobody has agreed terms', () => {
  for (const { state } of releases.filter((r) => r.state.schemaVersion < 8)) {
    const s = B.openSaved(JSON.stringify(state));
    assert.equal(s.settings.features.statements, false);
    assert.ok(s.people.every((p) => !('terms' in p)));
  }
});

test('updates: interest starts switched off, and no tab has any', () => {
  for (const { state } of releases.filter((r) => r.state.schemaVersion < 9)) {
    const s = B.openSaved(JSON.stringify(state));
    assert.equal(s.settings.features.interest, false);
    assert.ok([...s.people, ...s.tabEntries].every((x) => !('interest' in x)));
  }
});

test('updates: "I owe" adds one empty list and a switch that is off, and rewrites nothing', () => {
  for (const { state } of releases.filter((r) => r.state.schemaVersion === 9)) {
    const { debts, ...s } = B.openSaved(JSON.stringify(state));
    assert.deepEqual([debts, s.settings.features.owing], [[], false]);
    delete s.settings.features.owing;
    delete s.plans; // added in version 11, with its switch
    delete s.settings.features.payoff;
    withoutCash(s);
    assert.deepEqual({ ...s, schemaVersion: 9 }, state);
  }
  for (const { state } of releases.filter((r) => r.state.schemaVersion < 9)) assert.deepEqual(B.openSaved(JSON.stringify(state)).debts, []);
});

test('updates: payoff plans add one empty list and a switch that is off, and rewrite nothing', () => {
  for (const { state } of releases.filter((r) => r.state.schemaVersion === 10)) {
    const { plans, ...s } = B.openSaved(JSON.stringify(state));
    assert.deepEqual([plans, s.settings.features.payoff], [[], false]);
    delete s.settings.features.payoff;
    withoutCash(s);
    assert.deepEqual({ ...s, schemaVersion: 10 }, state);
  }
  for (const { state } of releases.filter((r) => r.state.schemaVersion < 10)) assert.deepEqual(B.openSaved(JSON.stringify(state)).plans, []);
});

test('updates: cash and bank adds one empty record and three switches that are off, and rewrites nothing', () => {
  for (const { version, state } of releases.filter((r) => r.state.schemaVersion < 12)) {
    const s = B.openSaved(JSON.stringify(state));
    assert.deepEqual(C.CASH_SWITCHES.map((f) => s.settings.features[f]), [false, false, false]);
    assert.doesNotMatch(JSON.stringify([s.history, s.envelopes, s.tabEntries, s.debts, s.plans]), /"(place|hand|bank|kept)"/);
    if (state.schemaVersion === 11) { const old = structuredClone(s); withoutCash(old); assert.deepEqual({ ...old, schemaVersion: 11 }, state); }
    // Turned on right after the update, everything is in the bank and no balance moves.
    const before = JSON.stringify([s.envelopes, s.history, B.leftToSpend(s).cents]);
    B.setFeature(s, 'cash', true, '2026-12-18');
    assert.equal(JSON.stringify([s.envelopes, s.history, B.leftToSpend(s).cents]), before, version);
    assert.ok(s.envelopes.every((e) => { const p = C.placesOf(s, e.id); return p.hand === 0 && p.bank === e.balanceCents; }));
    B.checkState(s);
  }
});

test('updates: protected envelopes add one switch that is off, and rewrite nothing', () => {
  for (const { version, state } of releases.filter((r) => r.state.schemaVersion < 13)) {
    const s = B.openSaved(JSON.stringify(state));
    assert.equal(s.settings.features.protect, false, version);
    assert.ok(s.envelopes.every((e) => !('protected' in e)));
    if (state.schemaVersion === 12) { delete s.settings.features.protect; withoutInOut(s); assert.deepEqual({ ...s, schemaVersion: 12 }, state); }
  }
});

test('updates: "Add or take out money" adds one switch that is off and its quick amounts, and rewrites nothing', () => {
  for (const { version, state } of releases.filter((r) => r.state.schemaVersion < 14)) {
    const s = B.openSaved(JSON.stringify(state));
    assert.deepEqual([s.settings.features.inout, s.settings.quickAmounts], [false, [500, 1000, 2000, 5000, 10000]], version);
    if (state.schemaVersion === 13) { withoutInOut(s); assert.deepEqual({ ...s, schemaVersion: 13 }, state); }
  }
});

test('updates: every update step that is forced to fail stops there, and the saved data is not touched', () => {
  const quiet = console.error;
  const said = [];
  console.error = (error) => said.push(error.message);
  try {
    for (const { version, state } of releases) {
      for (const [to, damage] of FORCED.filter(([v]) => state.schemaVersion < v)) {
        const s = structuredClone(state);
        damage(s);
        const text = JSON.stringify(s);
        assert.throws(() => B.openSaved(text), B.UpdateError, version);
        assert.match(said.at(-1), new RegExp(`^version ${to - 1} data can’t have`));
        assert.equal(JSON.stringify(s), text);
      }
    }
  } finally { console.error = quiet; }
});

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
