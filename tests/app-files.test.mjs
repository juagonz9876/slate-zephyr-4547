import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { cachedFiles, fingerprint, readSw } from '../tools/stamp.mjs';
import * as V from '../js/views.js';
import * as G from '../js/gate.js';
import { newBudget, STARTERS } from '../js/seed.js';
import { sampleState } from './sample.mjs';

const root = new URL('../', import.meta.url);

test('offline: every app file is saved for offline use', () => {
  const files = cachedFiles();
  for (const f of files) assert.ok(existsSync(new URL(f, root)), f);
  for (const f of readdirSync(new URL('js/', root))) assert.ok(files.includes(`js/${f}`), f);
});

test('offline: sw.js stamp is current (run "npm run stamp" if this fails)', () => {
  assert.ok(readSw().includes(`STAMP = '${fingerprint()}'`));
});

test('search engines are told to stay out', () => {
  assert.match(readFileSync(new URL('index.html', root), 'utf8'), /name="robots" content="noindex, nofollow/);
  assert.match(readFileSync(new URL('robots.txt', root), 'utf8'), /User-agent: \*\nDisallow: \/\s*$/);
});

test('no page or script loads anything from the internet', () => {
  for (const f of cachedFiles().filter((x) => /\.(js|css|html)$/.test(x))) {
    const text = readFileSync(new URL(f, root), 'utf8').replaceAll('http://www.w3.org/2000/svg', '');
    assert.doesNotMatch(text, /https?:\/\//, f);
  }
});

test('screens escape notes, so text can never run as code', () => {
  const s = sampleState('2026-12-24');
  s.history.at(-1).note = '<img src=x onerror=alert(1)>';
  s.envelopes[0].name = '"><script>x</script>';
  const all = [V.home(s, '2026-12-24'), V.settings(s, '2026-12-24', 'x'), V.spending(s, { search: '"><b>', week: '', categoryId: '' }, '2026-12-24')].join('');
  assert.doesNotMatch(all, /<img|<script|"><b>/);
});

test('screens show nothing about features that are off', () => {
  const day = '2026-12-18';
  const everything = (s) => [V.tabBar(s, 'home'), V.home(s, day), V.spending(s, { search: '', week: '', categoryId: '' }, day),
    V.settings(s, day, 'x').toString().replace(/<h2>Features[\s\S]*?<\/div>/, ''),
    ...s.envelopes.flatMap((e) => [V.envelope(s, e.id, day, 9), V.envelopeSheet(s, e, [], [])])].join('');
  const words = { payday: /payday|paycheck/i, cushion: /cushion/i, payouts: /payout/i, weekly: /week/i };
  for (const starter of Object.keys(STARTERS)) {
    for (const [feature, word] of Object.entries(words)) {
      const others = Object.keys(words).filter((f) => f !== feature);
      assert.doesNotMatch(everything(newBudget(day, { starter, features: others })), word, `${starter} without ${feature}`);
      assert.match(everything(newBudget(day, { starter, features: [feature] })), word, `${starter} with ${feature}`);
    }
  }
});

test('setup: three choices, and only the full example mentions rent envelopes', () => {
  assert.equal(String(G.choose(false)).match(/data-act="setup-starter"/g).length, 3);
  assert.match(String(G.setup('full', false, '2026-12-18')), /Rent Pool/);
  for (const id of ['empty', 'simple']) assert.doesNotMatch(String(G.setup(id, false, '2026-12-18')), /Rent Pool|value="Rent"|Business/);
});
