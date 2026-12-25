import test from 'node:test';
import assert from 'node:assert/strict';
import { BudgetError, readState } from '../js/engine.js';
import { sampleState } from '../js/seed.js';
import { createKey, delayMs, ITERATIONS, openWithKey, openWithPasscode, passcodeProblem, readBox, seal, waitMs } from '../js/vault.js';

const RIGHT = '481592637';
const state = sampleState('2026-12-18');
state.history.at(-1).note = 'SECRET-NOTE ünïcode ⚡️';
const text = JSON.stringify(state);
const session = await createKey(RIGHT);
const box = await seal(text, session);
const wrong = { check: (e) => e instanceof BudgetError && e.message === 'Wrong passcode.' };

test('encryption: the right passcode gives back exactly the same data', async () => {
  const opened = await openWithPasscode(readBox(JSON.stringify(box)), RIGHT);
  assert.equal(opened.text, text);
  assert.deepEqual(readState(opened.text), JSON.parse(text));
});

test('encryption: nothing readable is left in the stored data or the backup file', () => {
  const file = JSON.stringify(box);
  const raw = Buffer.from(box.data, 'base64').toString('latin1');
  for (const secret of ['SECRET-NOTE', 'Spending', 'Savings', 'Rent', 'balanceCents', 'history', 'sample', RIGHT]) {
    assert.ok(!file.includes(secret), secret);
    assert.ok(!raw.includes(secret), secret);
    assert.ok(!file.includes(Buffer.from(secret).toString('base64').replace(/=+$/, '').slice(0, -1)), secret);
  }
  assert.deepEqual(Object.keys(box).sort(), ['app', 'cipher', 'data', 'iterations', 'iv', 'kdf', 'salt', 'version']);
});

test('encryption: a wrong passcode fails cleanly and gives nothing back', async () => {
  const before = JSON.stringify(box);
  for (const guess of ['481592638', '48159263', '4815926370', '000000', '']) {
    await assert.rejects(openWithPasscode(box, guess), wrong.check, guess);
  }
  assert.equal(JSON.stringify(box), before);
  assert.equal((await openWithPasscode(box, RIGHT)).text, text); // still opens afterwards
});

test('encryption: the same passcode on another device makes a different key', async () => {
  const other = await createKey(RIGHT);
  assert.notEqual(other.salt, session.salt);
  await assert.rejects(openWithKey(box, other), wrong.check);
});

test('encryption: any tampering is caught', async () => {
  const flip = (b64) => { const b = Buffer.from(b64, 'base64'); b[0] ^= 1; return b.toString('base64'); };
  for (const field of ['data', 'iv', 'salt']) {
    await assert.rejects(openWithKey({ ...box, [field]: flip(box[field]) }, session), wrong.check, field);
  }
  await assert.rejects(openWithKey({ ...box, iterations: ITERATIONS + 1 }, session), wrong.check);
});

test('encryption: every save is scrambled differently', async () => {
  const again = await seal(text, session);
  assert.notEqual(again.iv, box.iv);
  assert.notEqual(again.data, box.data);
});

test('encryption: the key can’t be copied out, and the settings are strong', async () => {
  assert.equal(session.key.extractable, false);
  await assert.rejects(crypto.subtle.exportKey('raw', session.key));
  assert.equal(session.key.algorithm.length, 256);
  assert.ok(ITERATIONS >= 600_000);
  assert.equal(Buffer.from(box.salt, 'base64').length, 16);
});

test('backup: unencrypted, foreign or weakened files are refused', () => {
  const bad = ['nope', '{}', 'null', text, JSON.stringify({ app: 'budget-app', state }),
    ...[{ iterations: 1 }, { iterations: 1e12 }, { salt: 'AA==' }, { iv: '***' }, { data: 5 }, { version: 2 }]
      .map((change) => JSON.stringify({ ...box, ...change }))];
  for (const file of bad) assert.throws(() => readBox(file), BudgetError);
});

test('passcode: needs 6 digits and can’t be the obvious ones', async () => {
  for (const bad of ['', '12345', '48159', 'abcdef', '48 1592', '111111', '123456', '987654']) assert.ok(passcodeProblem(bad), bad);
  for (const good of ['481592', RIGHT]) assert.equal(passcodeProblem(good), null);
  await assert.rejects(createKey('12345'), BudgetError);
});

test('lock: the delay grows with each wrong passcode and can’t be dodged with the clock', () => {
  const delays = Array.from({ length: 12 }, (_, i) => delayMs(i));
  for (let i = 1; i < delays.length; i++) assert.ok(delays[i] >= delays[i - 1]);
  assert.ok(delays[1] > 0 && delays[8] === 900_000 && delays[11] === 900_000);
  assert.equal(waitMs(null, 5), 0);
  assert.equal(waitMs({ count: 5, at: 1000 }, 1000), 30_000);
  assert.equal(waitMs({ count: 5, at: 1000 }, 21_000), 10_000);
  assert.equal(waitMs({ count: 5, at: 1000 }, 31_000), 0);
  assert.equal(waitMs({ count: 5, at: 100_000 }, 0), 30_000);
});
