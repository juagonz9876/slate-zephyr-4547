// Home since 1.25.0: the summary card, the days of a period, and what shows when a feature is off.
// tools/check-off.mjs compares every amount and button on it with older versions, in a real browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as B from '../js/engine.js';
import * as V from '../js/views.js';
import { FEATURES } from '../js/gate.js';
import { newBudget } from '../js/seed.js';
import { releases } from '../tools/releases.mjs';

const DAY = '2026-12-18';
const text = (html) => String(html).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const card = (s, day = DAY) => String(V.home(s, day)).match(/<section class="summary">[\s\S]*?<\/section>/)[0];
function budget(cents = 31785) {
  const s = newBudget('2026-01-01', { envelopes: [{ key: 'spending' }, { key: 'savings' }] });
  if (cents) B.deposit(s, { envelopeId: 'env-spending', amountCents: cents, date: DAY, today: DAY, note: 'Start' });
  return s;
}
/** What the card says about the day, and how many pieces of the bar are filled. */
function days(schedule, day) {
  const s = budget();
  s.settings.features.weekly = true;
  s.settings.paySchedule = schedule;
  s.settings.weekStartsOn = 0;
  const html = card(s, day);
  return [text(html).match(/Day \d+ of \d+, until (?:today|\w{3}, \w{3} \d+(?:, \d{4})?)/)?.[0], (html.match(/<i class="on">/g) ?? []).length, (html.match(/<i class="(?:on)?">/g) ?? []).length, html.match(/class="days solid"[^>]*><i class="on" style="width:(\d+)%"/)?.[1]];
}

test('home: the day of the period is right on the first day, in the middle and on the last day', () => {
  const weekly = { frequency: 'weekly', weekday: 5 };
  assert.deepEqual(days(weekly, '2026-12-13'), ['Day 1 of 7, until Sat, Dec 19', 1, 7, undefined]);
  assert.deepEqual(days(weekly, '2026-12-16'), ['Day 4 of 7, until Sat, Dec 19', 4, 7, undefined]);
  assert.deepEqual(days(weekly, '2026-12-19'), ['Day 7 of 7, until today', 7, 7, undefined]);
  assert.deepEqual(days(weekly, '2026-12-27'), ['Day 1 of 7, until Sat, Jan 2, 2027', 1, 7, undefined]);
  const two = { frequency: 'biweekly', anchor: '2026-12-18' };
  assert.deepEqual(days(two, '2026-12-13'), ['Day 1 of 14, until Sat, Dec 26', 1, 14, undefined]);
  assert.deepEqual(days(two, '2026-12-26'), ['Day 14 of 14, until today', 14, 14, undefined]);
  const twice = { frequency: 'semimonthly', days: [1, 15] };
  assert.deepEqual(days(twice, '2026-12-01'), ['Day 1 of 14, until Mon, Dec 14', 1, 14, undefined]);
  assert.deepEqual(days(twice, '2026-12-14'), ['Day 14 of 14, until today', 14, 14, undefined]);
  assert.deepEqual(days(twice, '2026-12-15'), ['Day 1 of 17, until Thu, Dec 31', 0, 0, '6']);
  assert.deepEqual(days(twice, '2026-12-31'), ['Day 17 of 17, until today', 0, 0, '100']);
  const monthly = { frequency: 'monthly', days: [1] };
  assert.deepEqual(days(monthly, '2027-02-01'), ['Day 1 of 28, until Sun, Feb 28', 0, 0, '4']);
  assert.deepEqual(days(monthly, '2027-02-28'), ['Day 28 of 28, until today', 0, 0, '100']);
});

test('home: the big amount is whole once for VoiceOver, and its parts are only for the eyes', () => {
  for (const [cents, whole, rest] of [[31785, '$317', '.85'], [0, '$0', '.00'], [123456789, '$1,234,567', '.89'], [-5, '−$0', '.05'], [-123456, '−$1,234', '.56']]) {
    const s = budget(0);
    s.envelopes.forEach((e) => { e.balanceCents = e.id === 'env-spending' ? cents : 0; });
    const html = card(s);
    assert.ok(html.includes(`<span class="whole">${whole}${rest}</span><span aria-hidden="true">${whole}<span class="cents">${rest}</span></span>`), html);
    assert.equal(/class="big num bad"/.test(html), cents < 0);
    const read = html.replace(/<span aria-hidden="true">[^<]*<span class="cents">[^<]*<\/span><\/span>/, '');
    assert.equal(text(read).split(rest).length, 2);
  }
});

test('home: a feature that is off leaves nothing on it', () => {
  for (const { version, state } of releases) {
    const s = B.openSaved(JSON.stringify(state));
    for (const f of Object.keys(FEATURES)) if (f !== 'cushion') s.settings.features[f] = false;
    const html = String(V.home(s, DAY)).split('<h2>Latest history')[0];
    assert.doesNotMatch(html, /class="facts"|class="days|Spent so far|Next payday|Debts and totals|this week|this period|in-out|data-to="(?:total|plans|i-owe|owed-to-me)"|lent out/, version);
    for (const f of ['payday', 'weekly']) {
      const one = structuredClone(s);
      one.settings.features[f] = true;
      const shown = card(one);
      assert.deepEqual([/Next payday/.test(shown), /Spent so far/.test(shown), /class="days/.test(shown)], f === 'payday' ? [true, false, false] : [false, true, true], version);
    }
  }
});

test('home: the order, and the rows under Debts and totals', () => {
  const s = B.openSaved(JSON.stringify(releases.at(-1).state));
  for (const f of Object.keys(FEATURES)) if (f !== 'cushion') s.settings.features[f] = true;
  const html = String(V.home(s, DAY));
  const places = ['class="summary"', 'data-act="purchase"', 'data-act="quick"', 'data-act="in-out"', '<h2>Envelopes', 'class="envelope"', '<h2>Debts and totals', 'data-to="owed-to-me"', 'data-to="i-owe"', 'data-to="plans"', 'data-to="total"', '<h2>Latest history', 'data-act="entry"', 'data-to="history"'].map((x) => html.indexOf(x));
  assert.ok(places.every((at, i) => at > (places[i - 1] ?? 0)), places.join());
  assert.equal((html.match(/<span class="muted" aria-hidden="true">›<\/span>/g) ?? []).length, 4);
  for (const key of ['quickAdds', 'history']) assert.ok(s[key].length, key);
});

test('home: names of envelopes never run as code in the summary', () => {
  const s = budget();
  s.envelopes[0].name = '<img src=x>';
  assert.ok(card(s).includes('From &lt;img src=x&gt;'));
});
