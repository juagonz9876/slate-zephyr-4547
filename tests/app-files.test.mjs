import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { cachedFiles, fingerprint, readSw } from '../tools/stamp.mjs';
import * as V from '../js/views.js';
import { sampleState } from '../js/seed.js';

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
