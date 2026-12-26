import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as V from '../js/views.js';
import { SUGGESTED } from '../js/seed.js';
import { STEPS, WELCOME_TEXT, swipeStep, welcomeScreen, welcomeText } from '../js/welcome.js';
import { sampleState } from './sample.mjs';

const screens = (options) => Array.from({ length: STEPS }, (_, i) => String(welcomeScreen(i, options)));

test('welcome: at most four screens, each with Skip, a way forward and a picture', () => {
  assert.ok(STEPS <= 4);
  for (const [i, page] of screens().entries()) {
    assert.match(page, /data-act="story-end">Skip</);
    assert.match(page, /<svg [^>]*aria-hidden="true">/);
    assert.equal(/>Back</.test(page), i > 0);
    if (i < STEPS - 1) assert.match(page, new RegExp(`data-to="${i + 1}">Next<`));
  }
  assert.match(screens().at(-1), /Let’s set it up/);
  assert.doesNotMatch(screens({ replay: true }).at(-1), /set it up/);
  assert.match(screens({ replay: true }).at(-1), /Back to Settings/);
});

test('welcome: the words live in one place, and every language has all of them', () => {
  const code = readFileSync(new URL('../js/welcome.js', import.meta.url), 'utf8');
  assert.doesNotMatch(code.slice(code.indexOf('export const welcomeText')).replaceAll('=>', ''), />\s*[A-Za-z]{2,}/); // no loose words in the screens
  for (const [language, words] of Object.entries(WELCOME_TEXT)) {
    assert.deepEqual(Object.keys(words), Object.keys(WELCOME_TEXT.en), language);
    assert.ok(words.screens.length === STEPS && words.screens.every((s) => s.length === 2 && s.every(Boolean)), language);
  }
  assert.equal(welcomeText('xx'), WELCOME_TEXT.en);
  assert.equal(welcomeText('en-x-made-up'), WELCOME_TEXT.en);
});

test('welcome: short, with no amounts, and it names envelopes that setup really offers', () => {
  const { screens: story } = WELCOME_TEXT.en;
  for (const [title, body] of story) assert.ok(title.length <= 30 && body.length <= 190, title);
  assert.doesNotMatch(JSON.stringify(story), /[$\d]/);
  for (const key of ['savings', 'food', 'spending']) assert.ok(story[2][1].includes(SUGGESTED[key].name), key);
});

test('welcome: only a clear sideways swipe turns the page', () => {
  assert.equal(swipeStep(-80, 10), 1);
  assert.equal(swipeStep(80, -10), -1);
  for (const [dx, dy] of [[0, 0], [-30, 0], [-80, 70], [20, 200]]) assert.equal(swipeStep(dx, dy), 0);
});

test('welcome: Settings can replay it', () => {
  assert.match(String(V.settingsPage(sampleState('2026-12-18'), 'start-over', '2026-12-18')), /data-act="story-replay">Replay welcome</);
});
