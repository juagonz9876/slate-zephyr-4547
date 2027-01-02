// Payday since 1.27.0: the steps, every total, what is left while typing, and that what shows is what gets saved.
// tools/check-off.mjs compares every step with 1.26.0, in a real browser and in both languages.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as B from '../js/engine.js';
import * as V from '../js/views.js';
import { FEATURES } from '../js/gate.js';
import { newBudget } from '../js/seed.js';
import { releases } from '../tools/releases.mjs';

const DAY = '2027-01-08';
const text = (html) => String(html).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const cents = (amount) => Math.round(Number(amount.replace(/[$,]/g, '')) * 100);
const sum = (list) => list.reduce((n, x) => n + x, 0);
const first = (html, pattern) => html.match(pattern)?.[1] ?? null;
const pieces = (html) => [...html.matchAll(/<i (class="empty" )?style="(?:--c:[^;]+;)?flex-grow:(\d+)"/g)].map(([, empty, n]) => ({ empty: !!empty, cents: Number(n) }));
const form = (x = {}) => ({ step: 'amount', payText: '', askText: {}, askCents: {}, shortIds: [], payCents: 0, date: DAY, ...x });
const draw = (s, f, day = DAY) => String(V.payday(s, f, f.step === 'amount' ? null : B.previewPayday(s, f), day));
const fixed = (amountCents, more = {}) => ({ type: 'fixed', amountCents, capAtTarget: false, overflowToId: null, ...more });
/** Spending gets the rest. Food and Gas are fixed, and the Cushion asks. */
function budget(rules = {}) {
  const s = newBudget('2026-12-01', { envelopes: ['spending', 'food', 'gas', 'bills', 'savings', 'fun', 'cushion'].map((key) => ({ key })), features: ['payday', 'weekly'] });
  for (const [id, rule] of Object.entries({ spending: { type: 'remainder' }, food: fixed(8000), gas: fixed(4000), bills: null, savings: null, fun: null, cushion: { type: 'ask' }, ...rules })) B.getEnvelope(s, `env-${id}`).rule = rule;
  return s;
}
const step = (html) => first(html, /<span class="step small">([^<]*)</);
const split = (html) => ({ rows: [...html.matchAll(/<span class="title">([^<]*)<\/span>\s*(?:<span class="sub">([^<]*)<\/span>)?<\/span>\s*(?:<strong class="num">|<span class="num">)([^<]*)</g)].map(([, name, sub, amount]) => [name, sub ?? '', cents(amount)]), total: first(html, /<li class="day"><h3>([^<]*)</), cents: cents(first(html, /<li class="day"><h3>[^<]*<\/h3><strong class="num">([^<]*)</) ?? '0') });

test('payday: a split worked out by hand, from the first step to what is saved', () => {
  const s = budget({ bills: fixed(10000, { capAtTarget: true, overflowToId: 'env-savings' }) });
  B.getEnvelope(s, 'env-bills').targetCents = 30000;
  B.deposit(s, { envelopeId: 'env-bills', amountCents: 24000, date: '2026-12-10', today: DAY, note: 'Start' });
  const one = draw(s, form());
  assert.equal(step(one), 'Step 1 of 3');
  assert.deepEqual([split(one).total, split(one).cents], ['Fixed amounts in total', 22000]); // 80 + 40 + 100
  assert.match(text(one), /Stops at \$300\.00, extra goes to Savings \$100\.00/);
  const two = draw(s, form({ step: 'ask', payCents: 50000 }));
  assert.equal(step(two), 'Step 2 of 3');
  assert.match(text(two), /Left to split \$280\.00 The rest goes to Spending Power\./);
  const typed = form({ step: 'preview', payCents: 50000, askCents: { 'env-cushion': 3000 } });
  assert.match(text(V.paySoFar(s, B.previewPayday(s, typed))), /^Left to split \$250\.00/);
  const three = draw(s, typed);
  assert.equal(step(three), 'Step 3 of 3');
  assert.deepEqual(split(three), { total: 'Total', cents: 50000, rows: [['Food', '', 8000], ['Gas', '', 4000], ['Bills', '', 6000], ['Savings', 'Payday, Bills is full', 4000], ['Money Cushion', 'Payday, amount I chose', 3000], ['Spending Power', 'Payday, everything left', 25000]] });
  const saved = B.savePayday(s, { ...typed, today: DAY });
  assert.deepEqual(saved.map((x) => [B.getEnvelope(s, x.envelopeId).name, x.amountCents, x.note]), [['Food', 8000, 'Payday'], ['Gas', 4000, 'Payday'], ['Bills', 6000, 'Payday'], ['Savings', 4000, 'Payday, Bills is full'], ['Money Cushion', 3000, 'Payday, amount I chose'], ['Spending Power', 25000, 'Payday, everything left']]);
});

test('payday: with the data of every version, what shows adds up to the paycheck and is what gets saved', () => {
  let n = 0;
  let stopped = 0;
  for (const { version, state } of releases) for (const someoneGetsTheRest of [true, false]) for (const payCents of [1, 999, 20000, 64000, 1234567]) for (const asked of [0, 1, 2500, 700000]) {
    const s = B.openSaved(JSON.stringify(state));
    s.settings.features.payday = true;
    if (!someoneGetsTheRest) B.activeEnvelopes(s).find((e) => e.rule?.type === 'remainder').rule = null;
    const asks = B.activeEnvelopes(s).filter((e) => e.rule?.type === 'ask');
    let f = form({ step: 'ask', payCents, askCents: Object.fromEntries(asks.map((e) => [e.id, asked])) });
    const what = `${version} ${payCents} ${asked} ${someoneGetsTheRest}`;
    let plan = B.previewPayday(s, f);
    const before = JSON.stringify(s);
    const live = String(V.paySoFar(s, plan));
    assert.ok(draw(s, f).includes(live), what); // the page and a typed letter draw the same
    const left = cents(first(live, /<strong class="num">([^<]*)</));
    const other = pieces(live).filter((x) => !x.empty);
    assert.equal(sum(pieces(live).filter((x) => x.empty).map((x) => x.cents)), left, what);
    if (!plan.shortfallCents) assert.equal(sum(other.map((x) => x.cents)) + left, payCents, what);
    else { assert.equal(left, 0, what); assert.equal(sum(other.map((x) => x.cents)) - plan.shortfallCents, payCents, what); }
    for (let i = 0; i < 9 && plan.shortfallCents; i += 1) {
      assert.match(draw(s, { ...f, step: 'short' }), /Step 3 of 3[\s\S]*This check is too small/, what);
      f = { ...f, shortIds: [...f.shortIds, plan.choices.find((c) => c.amountCents && !f.shortIds.includes(c.envelopeId)).envelopeId] };
      plan = B.previewPayday(s, f);
    }
    const html = draw(s, { ...f, step: 'preview' });
    const is = split(html);
    const free = cents(first(html, /class="error">(\$[\d,.]+) has nowhere/) ?? '0');
    assert.equal(is.cents + free, payCents, what);
    assert.equal(sum(is.rows.map((x) => x[2])), is.cents, what);
    assert.equal(sum(pieces(html).map((x) => x.cents)), payCents, what);
    assert.equal(/data-act="pay-save" disabled/.test(html), free > 0, what);
    assert.equal(JSON.stringify(s), before, what); // looking never changes anything
    if (free) { stopped += 1; assert.throws(() => B.savePayday(s, { ...f, today: DAY }), B.BudgetError, what); continue; }
    const saved = B.savePayday(s, { ...f, date: '2026-12-31', today: DAY });
    assert.deepEqual(is.rows.filter((x) => x[2]).map(([name, , c]) => [name, c]), saved.map((x) => [B.getEnvelope(s, x.envelopeId).name, x.amountCents]), what);
    n += 1;
  }
  assert.ok(n > 300 && stopped > 100, `${n} ${stopped}`);
});

test('payday: the steps, the next payday and the fixed total follow the rules', () => {
  const none = budget({ cushion: null });
  assert.deepEqual([step(draw(none, form())), step(draw(none, form({ step: 'preview', payCents: 20000 }))), step(draw(none, form({ step: 'short', payCents: 100 })))], ['Step 1 of 2', 'Step 2 of 2', 'Step 2 of 2']);
  for (const paySchedule of [{ frequency: 'weekly', weekday: 5 }, { frequency: 'weekly', weekday: 1 }, { frequency: 'biweekly', anchor: '2026-12-25' }, { frequency: 'semimonthly', days: [1, 15] }, { frequency: 'monthly', days: [31] }]) for (const day of ['2026-12-31', '2027-01-01', '2027-01-08', '2027-01-31']) {
    const s = budget();
    s.settings.paySchedule = paySchedule;
    const home = text(V.home(s, day)).match(/Next payday (.+?) (?:Day|From) /)[1];
    const shown = () => text(first(draw(s, form({ date: day }), day), /<p class="next">([\s\S]*?)<\/p>/));
    assert.equal(shown(), `Next payday ${home}`);
    B.savePayday(s, { payCents: 30000, date: day, today: day });
    assert.equal(shown(), `Next payday ${home}`); // the same after saving, also when it says today
  }
  assert.match(text(draw(budget(), form())), /Next payday Today/);
  const total = (rules) => { const s = budget(rules); B.getEnvelope(s, 'env-bills').targetCents = 30000; return split(draw(s, form())).total; };
  const stops = (overflowToId) => ({ bills: fixed(5000, { capAtTarget: true, overflowToId }) });
  assert.deepEqual([total({}), total(stops('env-savings')), total(stops(null)), total({ food: null, gas: null })], ['Fixed amounts in total', 'Fixed amounts in total', 'Fixed amounts, at most', null]);
});

test('payday: more than four fixed amounts fold, and nobody who asks or gets the rest is hidden', () => {
  for (const count of [0, 1, 4, 5, 12]) {
    const s = budget({ food: null, gas: null });
    for (let i = 0; i < count; i += 1) s.envelopes.push({ ...structuredClone(B.getEnvelope(s, 'env-fun')), id: `env-${i}`, name: `Made up ${i}`, rule: fixed(100 + i) });
    const html = draw(s, form());
    const [shown, folded = ''] = html.split('<details').map((x, i) => (i ? x.slice(0, x.indexOf('</details>')) : x));
    assert.equal(split(folded).rows.length, count > 4 ? count - 3 : 0);
    if (folded) assert.match(folded, new RegExp(`<summary>${count - 3} more</summary>`));
    assert.equal(sum([...split(shown).rows, ...split(folded).rows].map((x) => x[2])), count ? split(html).cents : 0);
    for (const name of ['Money Cushion', 'Spending Power']) assert.ok(html.replace(folded, '').includes(`<span class="title">${name}</span>`), name);
  }
});

test('payday: every warning is at the top, before the list', () => {
  const s = budget();
  const before = (html, warning) => { const at = html.search(warning); assert.ok(at > 0 && at < html.indexOf('<ul'), `${warning}`); };
  before(draw(s, form({ step: 'preview', payCents: 20000, duplicate: true })), /You already saved a paycheck for this date/);
  before(draw(budget({ spending: null }), form({ step: 'preview', payCents: 20000 })), /\$80\.00 has nowhere to go/);
  before(draw(s, form({ step: 'short', payCents: 100 })), /This check is too small for every rule/);
  before(draw(s, form({ step: 'ask', payCents: 20000, askCents: { 'env-cushion': 9000 } })), /You still need to cut \$10\.00/);
  before(draw(s, form({ step: 'ask', payCents: 12000 })), /The fixed amounts use up this whole check/);
  assert.doesNotMatch(draw(budget({ spending: null }), form({ step: 'ask', payCents: 20000 })), /The rest goes to/);
});

test('payday: a feature that is off leaves nothing, names never run as code, and the amount is read as one number', () => {
  for (const { version, state } of releases) {
    const s = B.openSaved(JSON.stringify(state));
    for (const f of Object.keys(FEATURES)) if (f !== 'cushion') s.settings.features[f] = f === 'payday';
    assert.doesNotMatch(draw(s, form()), /checklist|in hand|in the bank/i, version);
  }
  const s = budget();
  s.envelopes.forEach((e) => { e.name = `<img src=x>${e.id}`; });
  for (const at of ['amount', 'ask', 'short', 'preview']) assert.doesNotMatch(draw(s, form({ step: at, payCents: at === 'short' ? 100 : 20000 })), /<img/);
  assert.match(draw(s, form({ step: 'ask', payCents: 20000 })), /<span class="whole">\$200\.00<\/span><span aria-hidden="true">\$200<span class="cents">\.00<\/span><\/span>/);
});
