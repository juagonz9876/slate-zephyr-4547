import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as B from '../js/engine.js';
import * as V from '../js/views.js';
import { COLORS, newBudget } from '../js/seed.js';
import { THEMES, contrast, defaultLook, lookColors, mix } from '../js/theme.js';
import { MAX_BYTES, MAX_FILE, checkPhotoFile, fitWithin, isPhotoText } from '../js/photo.js';

const DAY = '2026-12-18';
const css = readFileSync(new URL('../css/styles.css', import.meta.url), 'utf8');

/** Checks every pair of text and surface the stylesheet uses. */
function readable(look, light) {
  const { vars, backed } = lookColors(look, light);
  const what = JSON.stringify(look);
  const pages = backed ? [] : vars['--page'].match(/#[0-9a-f]{6}/gi);
  const v = (name) => vars[`--${name}`];
  const check = (text, on, least = 4.5) => assert.ok(contrast(text, on) >= least, `${what}: ${text} on ${on} is ${contrast(text, on).toFixed(2)}`);
  for (const on of [v('card'), ...pages]) for (const t of ['text', 'muted', 'good', 'bad', 'link']) check(v(t), on);
  for (const on of [v('raised'), v('field'), v('notice'), v('alert')]) for (const t of ['text', 'link']) check(v(t), on);
  check(v('muted'), v('raised'));
  check(v('bad'), v('raised'));
  check(v('ink'), v('paper'));
  check(v('muted'), v('field')); // example text in an empty box
  for (const on of [v('card'), v('raised'), v('field'), ...pages]) check(v('edge'), on, 3); // the edge of a box
  for (const c of COLORS) {
    check(v('text'), mix(v('card'), c, 0.26));      // envelope tiles
    check(v('bad'), mix(v('card'), c, 0.26), 3);    // large bold amounts
  }
  // The fold on Home's summary, and the fine line along it
  for (const part of [0.07, 0.14]) for (const t of ['text', 'muted', 'bad']) check(v(t), mix(v('card'), v('link'), part));
}

const HARD = ['#000000', '#ffffff', '#808080', '#777777', '#ff0000', '#00ff00', '#0000ff', '#ffff00', '#ff00ff', '#00ffff', '#7f3f1f', '#c0ffee'];

test('look: every theme is readable in light and dark', () => {
  for (const theme of Object.keys(THEMES)) for (const mode of ['dark', 'light']) readable({ ...defaultLook(), theme, mode });
});

test('look: any custom colors, with or without a photo, stay readable', () => {
  for (const mode of ['dark', 'light']) for (const background of HARD) for (const accent of HARD) for (const photo of [false, true]) {
    readable({ ...defaultLook(), mode, background, accent, photo, dim: 0 });
  }
});

test('look: a photo always gets solid panels, whatever the dimming', () => {
  for (const dim of [0, 80]) for (const theme of Object.keys(THEMES)) assert.ok(lookColors({ ...defaultLook(), theme, photo: true, dim }).backed);
  assert.equal(lookColors(defaultLook()).backed, false);
});

test('look: match device follows the device', () => {
  const look = { ...defaultLook(), mode: 'auto' };
  assert.equal(lookColors(look, true).mode, 'light');
  assert.equal(lookColors(look, false).mode, 'dark');
});

test('look: the stylesheet itself has the default look, so the lock screen stays plain', () => {
  const root = css.match(/:root \{[\s\S]*?\n\}/)[0];
  for (const [name, value] of Object.entries(lookColors(defaultLook()).vars)) {
    assert.equal(root.match(new RegExp(`${name}: ([^;]+);`))?.[1], value, name);
  }
});

test('look: changes are checked, saved in the budget, and never touch money', () => {
  const s = newBudget(DAY, { envelopes: [{ key: 'food' }] });
  B.deposit(s, { envelopeId: 'env-food', amountCents: 1234, date: DAY, today: DAY });
  B.setLook(s, { theme: 'ocean', mode: 'light', accent: '#123456', background: '#abcdef', dim: 55 });
  const back = B.readState(JSON.stringify(s));
  assert.deepEqual(back.settings.appearance, { ...defaultLook(), theme: 'ocean', mode: 'light', accent: '#123456', background: '#abcdef', dim: 55 });
  assert.equal(back.envelopes[0].balanceCents, 1234);
  for (const bad of [{ mode: 'x' }, { mode: 'toString' }, { accent: 'url(x)' }, { dim: 81 }, { dim: 1.5 }, { photo: 'yes' }]) assert.throws(() => B.setLook(s, bad), B.BudgetError);
  B.setLook(s, defaultLook());
  assert.deepEqual(s.settings.appearance, defaultLook());
});

test('look: a theme this version does not know still opens', () => {
  assert.ok(lookColors({ ...defaultLook(), theme: 'gone' }).vars['--card']);
  const s = newBudget(DAY, { envelopes: [{ key: 'food' }] });
  B.setLook(s, { theme: 'gone' });
  assert.match(String(V.appearance(s, false, false)), /Reset to default/);
});

test('photo: sizes shrink to fit and keep their shape', () => {
  assert.deepEqual(fitWithin(8000, 6000), { width: 1600, height: 1200 });
  assert.deepEqual(fitWithin(3000, 12000), { width: 400, height: 1600 });
  assert.deepEqual(fitWithin(800, 600), { width: 800, height: 600 });
  assert.deepEqual(fitWithin(50000, 1), { width: 1600, height: 1 });
});

test('photo: oversized files and other file types are refused', () => {
  checkPhotoFile({ size: MAX_FILE, type: 'image/jpeg' });
  assert.throws(() => checkPhotoFile({ size: MAX_FILE + 1, type: 'image/jpeg' }), /too big/);
  assert.throws(() => checkPhotoFile({ size: 10, type: 'application/pdf' }), /Choose a picture/);
  assert.throws(() => checkPhotoFile({ size: 10, type: 'image/svg+xml' }), B.BudgetError);
});

test('photo: only small JPEG data is accepted from a backup', () => {
  assert.ok(isPhotoText('/9j/4AAQ'));
  for (const bad of [null, 5, '', 'iVBORw0KGgo', '/9j/"onerror=', `/9j/${'A'.repeat(MAX_BYTES * 2)}`]) assert.equal(isPhotoText(bad), false);
});

test('only typing in a sheet leaves room for the keyboard, and every sheet is the same window', () => {
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  const app = readdirSync(new URL('../js/', import.meta.url)).filter((f) => f.endsWith('.js')).map((f) => read(`js/${f}`)).join('\n');
  assert.equal(read('index.html').match(/<dialog/g).length, 1);
  assert.equal(app.match(/\.showModal\(/g).length, 1);
  assert.equal(app.match(/'--kb'/g).length, 1); // set in one place, and only while typing
  assert.match(app, /const covered = typing \? .+ : 0;/);
  assert.match(app, /sheet\.showModal\(\);\s+fitKeyboard\(\);/); // an old number never reaches a sheet that opens
  assert.deepEqual(css.split('\n').filter((line) => line.includes('var(--kb)')).length, 2);
});

test("a sheet's title hides its outline only after a finger", () => {
  assert.match(css, /\.finger #sheet-title:focus-visible/);
  assert.doesNotMatch(css, /(?<!\.finger )#sheet-title:focus/);
});
