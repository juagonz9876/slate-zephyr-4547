// Spending since 1.26.0: the total, the categories, each day and the list always agree, and what shows when a feature is off.
// tools/check-off.mjs compares every amount and button on it with 1.25.0, in a real browser and in both languages.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as B from '../js/engine.js';
import * as V from '../js/views.js';
import { FEATURES } from '../js/gate.js';
import { formatMoney } from '../js/money.js';
import { newBudget } from '../js/seed.js';
import { releases } from '../tools/releases.mjs';

const DAY = '2026-12-18';
const ALL = { period: '', envelopeId: '', categoryId: '', search: '' };
const text = (html) => String(html).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const cents = (amount) => Math.round(Number(amount.replace(/[$,]/g, '').replace('−', '-')) * 100);
const sum = (list) => list.reduce((n, x) => n + x, 0);
/** What the page says, read from its HTML. */
function read(s, filter = ALL, day = DAY) {
  const { total, kinds, results } = Object.fromEntries(Object.entries(V.spendingParts(s, filter, day)).map(([k, x]) => [k, String(x)]));
  const page = String(V.spending(s, filter, day));
  for (const part of [total, kinds, results]) assert.ok(page.includes(part)); // the page and a changed filter draw the same
  const [shown, folded = ''] = kinds.split('<details');
  const rows = (html) => [...html.matchAll(/<span class="name">([^<]*)<\/span>.*?<strong class="num">([^<]*)</g)].map(([, name, amount]) => [name, cents(amount)]);
  const days = results.split('<li class="day">').slice(1).map((x) => ({ name: x.match(/<h3>([^<]*)</)[1], total: cents(x.match(/<span class="num">([^<]*)</)[1]), ids: [...x.matchAll(/data-act="entry" data-id="([^"]+)"/g)].map((m) => m[1]) }));
  return { total: cents(total.match(/class="whole">([^<]*)</)[1]), top: rows(shown), rest: rows(folded), more: folded && text(folded.match(/<summary>.*?<\/summary>/)[0]), days, stripe: (kinds.match(/<i style="--c/g) ?? []).length, results };
}
/** Compares the page with a count made here from the saved history alone. */
function agrees(s, filter, day, what) {
  const period = filter.period ? B.budgetPeriod(s, filter.period) : null;
  const found = s.history.filter((h) => h.type === 'purchase' && (!period || (h.date >= period.start && h.date <= period.end)) && (!filter.envelopeId || h.envelopeId === filter.envelopeId) && (!filter.categoryId || h.categoryId === filter.categoryId));
  const is = read(s, filter, day);
  const spent = sum(found.map((h) => -h.amountCents));
  assert.equal(is.total, spent, what);
  assert.equal(sum([...is.top, ...is.rest].map(([, x]) => x)), spent, what);
  assert.equal(sum(is.days.map((x) => x.total)), spent, what);
  assert.deepEqual(is.days.flatMap((x) => x.ids).sort(), found.map((h) => h.id).sort(), what);
  const dates = is.days.map((x) => { const list = x.ids.map((id) => s.history.find((h) => h.id === id)); assert.equal(x.total, sum(list.map((h) => -h.amountCents)), what); assert.equal(new Set(list.map((h) => h.date)).size, 1, what); return list[0].date; });
  assert.deepEqual(dates, [...new Set(dates)].sort().reverse(), what);
  if (is.rest.length) assert.equal(is.more, `${is.rest.length} more ${formatMoney(sum(is.rest.map(([, x]) => x)))}`, what);
  return found;
}
function budget() {
  const s = newBudget('2026-01-01', { envelopes: [{ key: 'spending' }, { key: 'savings' }] });
  B.deposit(s, { envelopeId: 'env-spending', amountCents: 900000, date: '2026-01-02', today: DAY, note: 'Start' });
  return s;
}
const buy = (s, amountCents, date = DAY, categoryId = 'cat-food', note = 'Thing') => B.addPurchase(s, { envelopeId: 'env-spending', amountCents, date, note, categoryId, today: DAY });
function withCategories(count, name = (i) => `Kind ${i}`) {
  const s = budget();
  s.categories = Array.from({ length: count }, (_, i) => ({ id: `cat-${i}`, name: name(i), color: '#35c08a', archived: false }));
  s.categories.forEach((c, i) => buy(s, 1000 - i, DAY, c.id));
  return s;
}

test('spending: the total, the categories, each day and the list agree for every filter, with the data of every version', () => {
  let views = 0;
  let deleted = 0;
  for (const { version, state } of releases) {
    const s = B.openSaved(JSON.stringify(state));
    s.settings.features.weekly = true;
    for (const period of ['', '2026-12-18', '2026-12-11', '2026-12-04', '2026-11-20']) for (const envelopeId of ['', ...s.envelopes.map((e) => e.id)]) for (const categoryId of ['', ...s.categories.map((c) => c.id)]) {
      const found = agrees(s, { ...ALL, period, envelopeId, categoryId }, DAY, `${version} ${period} ${envelopeId} ${categoryId}`);
      views += 1;
      deleted += found.filter((h) => h.voided).length;
    }
  }
  assert.ok(views > 3000 && deleted > 50, `${views} ${deleted}`);
});

test('spending: a deleted, changed or returned purchase changes every total at once', () => {
  const s = budget();
  const [a, b] = [buy(s, 1000), buy(s, 250, DAY, 'cat-gas')];
  const old = buy(s, 400, '2026-12-15');
  const totals = () => { agrees(s, ALL, DAY); const { total, top, days } = read(s); return [total, top, days.map((x) => x.total)]; };
  assert.deepEqual(totals(), [1650, [['Food', 1400], ['Gas', 250]], [1250, 400]]);
  B.voidEntry(s, b.id);
  assert.deepEqual(totals(), [1400, [['Food', 1400]], [1000, 400]]);
  B.voidEntry(s, a.id);
  assert.deepEqual(totals(), [400, [['Food', 400]], [0, 400]]); // the day stays, because its deleted purchases are still listed
  assert.match(read(s).results, /<h3>Today<\/h3><span class="num">\$0\.00</);
  B.undoChange(s, b.id);
  B.editEntry(s, old.id, { amountCents: 500, date: '2026-12-16', note: 'Moved', categoryId: 'cat-gas', today: DAY });
  assert.deepEqual(totals(), [750, [['Gas', 750]], [250, 500]]);
  for (const [search, total] of [['Moved', 500], ['2.50', 250], ['zzz', 0]]) { const is = read(s, { ...ALL, search }); assert.deepEqual([is.total, sum(is.top.map(([, x]) => x)), sum(is.days.map((x) => x.total))], [total, total, total]); }
});

test('spending: with many categories the largest show and the rest are one line, so "Add purchase" stays on the first screen', () => {
  for (const [count, top] of [[1, 1], [4, 4], [5, 5], [6, 4], [12, 4], [40, 4]]) {
    const s = withCategories(count);
    agrees(s, ALL, DAY, `${count}`);
    const is = read(s);
    assert.deepEqual([is.top.length, is.rest.length, is.stripe], [top, count - top, count]);
    assert.deepEqual([...is.top, ...is.rest].map(([name]) => name), s.categories.map((c) => c.name)); // largest first
  }
  // A name of 30 letters, the longest there is, takes two lines.
  const long = (i) => `A very long name for this, ${100 + i}`;
  assert.equal(long(1).length, 30);
  assert.deepEqual([2, 3, 6].map((n) => read(withCategories(n, long)).top.length), [2, 2, 2]);
  assert.deepEqual(read(withCategories(6, (i) => (i ? `Kind ${i}` : long(0)))).top.length, 3);
});

test('spending: a day is never cut short, so its total is what is listed', () => {
  const s = budget();
  for (let i = 0; i < 215; i += 1) buy(s, 100 + i, i < 190 ? DAY : i < 205 ? '2026-12-17' : '2026-12-16');
  const is = read(s);
  assert.deepEqual(is.days.map((x) => x.ids.length), [190, 15]);
  for (const day of is.days) assert.equal(day.total, sum(day.ids.map((id) => -s.history.find((h) => h.id === id).amountCents)));
  assert.match(is.results, /Showing the newest 205\. Search to see others\./);
  assert.equal(is.total, sum(s.history.filter((h) => h.type === 'purchase').map((h) => -h.amountCents)));
  assert.doesNotMatch(read(s, { ...ALL, search: 'Dec 16' }).results, /Showing the newest/);
});

test('spending: the order, and a feature that is off leaves nothing on it', () => {
  const s = B.openSaved(JSON.stringify(releases.at(-1).state));
  for (const f of Object.keys(FEATURES)) if (f !== 'cushion') s.settings.features[f] = true;
  const html = String(V.spending(s, ALL, DAY));
  const places = ['<h1>Total spent</h1>', 'id="spending-total"', 'data-filter="period"', 'id="spending-kinds"', 'class="main-envelope"', 'data-act="purchase"', 'data-act="quick"', '<h2>Purchases', 'data-filter="search"', 'data-filter="envelopeId"', 'data-filter="categoryId"', 'class="day"', 'data-act="entry"'].map((x) => html.indexOf(x));
  assert.ok(places.every((at, i) => at > (places[i - 1] ?? 0)), places.join());
  for (const { version, state } of releases) {
    const one = B.openSaved(JSON.stringify(state));
    for (const f of Object.keys(FEATURES)) if (f !== 'cushion') one.settings.features[f] = false;
    assert.doesNotMatch(String(V.spending(one, ALL, DAY)), /data-filter="period"|class="range|undo-leftover|week|period|in hand|in bank/i, version);
  }
});

test('spending: names never run as code, and the big amount is read as one number', () => {
  const s = withCategories(7, (i) => `<img src=x>${i}`);
  s.envelopes[0].name = '<b>x</b>';
  const html = String(V.spending(s, ALL, DAY));
  assert.doesNotMatch(html, /<img|<b>x/);
  assert.match(html, /<span class="whole">\$69\.79<\/span><span aria-hidden="true">\$69<span class="cents">\.79<\/span><\/span>/);
});
