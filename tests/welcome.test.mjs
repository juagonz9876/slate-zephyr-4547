import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as V from '../js/views.js';
import { SUGGESTED } from '../js/seed.js';
import { newBudget } from '../js/seed.js';
import { FEATURES } from '../js/gate.js';
import { TEXT } from '../js/text.js';
import { STEPS, swipeStep, welcomeScreen, welcomeText } from '../js/welcome.js';
import { sampleState } from './sample.mjs';

const screens = (options) => Array.from({ length: STEPS }, (_, i) => String(welcomeScreen(i, options)));

test('welcome: at most four screens, each with Skip, a way forward, and a picture or the list of extras', () => {
  assert.ok(STEPS <= 4);
  for (const [i, page] of screens().entries()) {
    assert.match(page, /data-act="story-end">Skip</);
    assert.equal(/<svg [^>]*aria-hidden="true">/.test(page), i !== TEXT.en.welcome.extrasOn);
    assert.equal(page.includes('<ul class="extras">'), i === TEXT.en.welcome.extrasOn);
    assert.equal(/>Back</.test(page), i > 0);
    if (i < STEPS - 1) assert.match(page, new RegExp(`data-to="${i + 1}">Next<`));
  }
  assert.match(screens().at(-1), /Let’s set it up/);
  assert.doesNotMatch(screens({ replay: true }).at(-1), /set it up/);
  assert.match(screens({ replay: true }).at(-1), /Back to Settings/);
});

test('welcome: the words live in one place, and every language has all of them', () => {
  const code = readFileSync(new URL('../js/welcome.js', import.meta.url), 'utf8');
  assert.doesNotMatch(code.slice(code.indexOf('export function welcomeScreen')).replaceAll('=>', ''), />\s*[A-Za-z]{2,}/); // no loose words in the screens
  assert.doesNotMatch(code, /screens: \[/);
  for (const [language, { welcome: words }] of Object.entries(TEXT)) {
    assert.ok(words.screens.length === STEPS && words.screens.every((s) => s.length === 2 && s.every(Boolean)), language);
  }
  assert.equal(welcomeText('xx'), TEXT.en.welcome);
  assert.equal(welcomeText('en-x-made-up'), TEXT.en.welcome);
});

test('welcome: short, with no amounts, and it names envelopes that setup really offers', () => {
  const { screens: story } = TEXT.en.welcome;
  for (const [title, body] of story) assert.ok(title.length <= 30 && body.length <= 190, title);
  assert.doesNotMatch(JSON.stringify(story), /[$\d]/);
  for (const key of ['savings', 'food', 'spending']) assert.ok(story[0][1].includes(SUGGESTED[key].name), key);
  for (const idea of [/envelope/, /payday/, /buy/, /Left to spend/, /every dollar a job/, /backup/]) assert.match(story.flat().join(' '), idea);
});

/** Lists what is wrong with the story's extras, compared with the app's own list of optional features. */
function problems(features) {
  const names = Object.fromEntries(Object.entries(features).map(([id, [name]]) => [id, name]));
  const used = [];
  const wrong = [];
  const watched = new Proxy(names, { get: (all, id) => { if (id in all) used.push(id); else wrong.push(`no such feature: ${String(id)}`); return all[id]; } });
  const page = String(welcomeScreen(TEXT.en.welcome.extrasOn, { names: watched }));
  for (const [id, name] of Object.entries(names)) {
    if (!used.includes(id) || !page.includes(name)) wrong.push(`missing: ${id}`);
  }
  return wrong;
}

test('welcome: names every optional feature, and none that doesn’t exist', () => {
  assert.deepEqual(problems(FEATURES), [], 'add or remove the feature in welcome.extras in js/text.js');
  // Every switch a budget can have is in FEATURES, so none can be forgotten there either.
  for (const id of Object.keys(newBudget('2026-12-18', { envelopes: [{ key: 'savings' }] }).settings.features)) assert.ok(id in FEATURES, id);
  // The check itself notices both mistakes.
  const { protect, ...without } = FEATURES;
  assert.deepEqual(problems(without), ['no such feature: protect']);
  assert.deepEqual(problems({ ...FEATURES, made: ['Made up', ''] }), ['missing: made']);
});

test('welcome: each extra is short, and Help and What’s new are where it says', () => {
  const page = String(welcomeScreen(TEXT.en.welcome.extrasOn));
  const lines = [...page.matchAll(/<li><strong>(.*?)<\/strong><span>(.*?)<\/span>/g)].map((m) => m[2]);
  assert.equal(lines.length, TEXT.en.welcome.extras.length);
  for (const line of lines.slice(0, -1)) assert.ok(line.length <= 38, line); // the last one names the five older extras
  assert.match(page, /Help and What’s new are in Settings\./);
  assert.match(String(V.settings(sampleState('2026-12-18'), '2026-12-18', '1.0.0')), />Help<[\s\S]*What’s new/);
});

test('welcome: only a clear sideways swipe turns the page', () => {
  assert.equal(swipeStep(-80, 10), 1);
  assert.equal(swipeStep(80, -10), -1);
  for (const [dx, dy] of [[0, 0], [-30, 0], [-80, 70], [20, 200]]) assert.equal(swipeStep(dx, dy), 0);
});

test('welcome: Settings can replay it', () => {
  assert.match(String(V.settingsPage(sampleState('2026-12-18'), 'start-over', '2026-12-18')), /data-act="story-replay">Replay welcome</);
});
