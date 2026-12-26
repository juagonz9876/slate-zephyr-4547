import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { cachedFiles, fingerprint, readSw } from '../tools/stamp.mjs';
import * as B from '../js/engine.js';
import * as V from '../js/views.js';
import * as G from '../js/gate.js';
import { newBudget, SUGGESTED } from '../js/seed.js';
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
  const all = [V.home(s, '2026-12-24'), V.settings(s, '2026-12-24', 'x'), V.spending(s, { search: '"><b>', period: '', categoryId: '' }, '2026-12-24')].join('');
  assert.doesNotMatch(all, /<img|<script|"><b>/);
});

const day = '2026-12-18';
const everything = (s) => [V.tabBar(s, 'home'), V.home(s, day), V.spending(s, { search: '', period: '', categoryId: '' }, day),
  V.settings(s, day, 'x').toString().replace(/<label class="check"[\s\S]*?<\/label>/g, ''),
  ...s.envelopes.flatMap((e) => [V.envelope(s, e.id, day, 9), V.envelopeSheet(s, e, [], [])])].join('');

test('screens show nothing about features that are off', () => {
  const words = { payday: /payday|paycheck/i, payouts: /payout/i, weekly: /week/i, reset: /leftover money/i, lending: /\b(lent|lend|owes?|owed|tabs)\b/i, statements: /statement/i, interest: /interest/i };
  for (const keys of [['savings'], ['savings', 'spending'], ['food', 'business', 'bills']]) {
    const envelopes = keys.map((key) => ({ key }));
    for (const [feature, word] of Object.entries(words)) {
      const others = Object.keys(words).filter((f) => f !== feature);
      if (['statements', 'interest'].includes(feature)) { // their buttons are on a person's tab, checked in their own tests
        assert.doesNotMatch(everything(newBudget(day, { envelopes, features: others })), word);
        continue;
      }
      if (feature === 'lending') { // it is turned on in Settings, never during setup
        const s = newBudget(day, { envelopes, features: others });
        assert.doesNotMatch(everything(s), word);
        B.setFeature(s, 'lending', true, day);
        assert.match(everything(s), word);
        continue;
      }
      assert.doesNotMatch(everything(newBudget(day, { envelopes, features: others })), word, `${keys} without ${feature}`);
      assert.match(everything(newBudget(day, { envelopes, features: ['weekly', feature] })), word, `${keys} with ${feature}`);
      assert.doesNotMatch(everything(newBudget(day, { envelopes, features: ['payday', 'payouts', 'weekly'] })), /cushion/i);
    }
  }
});

test('setup: three presets, nine suggestions, nothing ticked and nothing about one person', () => {
  const page = String(G.setup(false, day));
  assert.equal(page.match(/data-act="preset"/g).length, 3);
  assert.deepEqual(Object.values(SUGGESTED).map((e) => e.name),
    ['Savings', 'Spending Power', 'Business Money', 'Money Cushion', 'Bills', 'Gas', 'Food', 'Fun', 'Emergency']);
  assert.equal(page.match(/data-envelope=/g).length, 9);
  assert.doesNotMatch(page, /checked|Rent Pool/);
});

test('weekly reset: the preview says exactly what will happen', () => {
  const s = newBudget(day, { envelopes: [{ key: 'spending' }, { key: 'cushion' }], features: ['weekly', 'reset'], weekStartsOn: 5, reset: { to: 'cushion' } });
  B.deposit(s, { envelopeId: 'env-spending', amountCents: 5000, date: day, today: day });
  const text = String(V.leftoverSheet(s, B.pendingLeftover(s, '2026-12-25')));
  assert.match(text, /\$50\.00 leftover will move to Money Cushion/);
  assert.match(text, /Spending Power will have \$0\.00/);
  assert.match(text, /Leave it in Spending Power/);
  s.settings.reset.to = 'ask';
  const ask = String(V.leftoverSheet(s, B.pendingLeftover(s, '2026-12-25')));
  assert.match(ask, /Choose where it goes, or leave it/);
  B.setFeature(s, 'cushion', false, day);
  const stay = String(V.leftoverSheet(s, B.pendingLeftover(s, '2026-12-25')));
  assert.match(stay, /can stay where it is/);
  assert.doesNotMatch(stay, /will move|Move it/);
});
