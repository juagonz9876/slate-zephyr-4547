// Interest: the math, the cap, rates on a tab, payments, statements and "What could I have earned?". All names and amounts are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as B from '../js/engine.js';
import * as I from '../js/interest.js';
import * as T from '../js/tabs.js';
import * as S from '../js/statement.js';
import * as V from '../js/views.js';
import * as W from '../js/tab-views.js';
import { interestScreen, ratePreview, rateSheet, whatIfResult, whatIfPart } from '../js/interest-views.js';
import { addDays, dayIn, todayISO } from '../js/dates.js';
import { findEntries } from '../js/search.js';
import { newBudget } from '../js/seed.js';
import { statement } from '../js/statement-views.js';

// ---------- A second calculator, written on its own ----------
// It goes one day at a time, keeps every fraction exact, and counts days by itself instead of using js/dates.js.

const leap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const inMonth = (y, m) => [31, leap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
const read = (iso) => iso.split('-').map(Number);
const write = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const after = new Map(); // remembered, because it is asked for millions of times
const tomorrow = (iso) => after.get(iso) ?? after.set(iso, dayAfter(iso)).get(iso);
function dayAfter(iso) {
  const [y, m, d] = read(iso);
  if (d < inMonth(y, m)) return write(y, m, d + 1);
  return m < 12 ? write(y, m + 1, 1) : write(y + 1, 1, 1);
}
function boundary(start, per, n) {
  let [y, m, d] = read(start);
  if (per === 'week') { let day = start; for (let i = 0; i < 7 * n; i++) day = tomorrow(day); return day; }
  for (let i = 0; i < (per === 'year' ? 12 * n : n); i++) { m += 1; if (m === 13) { m = 1; y += 1; } }
  return write(y, m, Math.min(d, inMonth(y, m)));
}
const count = (a, b) => { let n = 0; for (let day = a; day < b; day = tomorrow(day)) n += 1; return n; };
const divisor = (a, b) => { while (b) [a, b] = [b, a % b]; return a; };
const plus = ([a, b], [c, d]) => { const [n, m] = [a * d + c * b, b * d]; const g = divisor(n, m) || 1n; return [n / g, m / g]; };
const cent = ([n, m]) => { const whole = n / m; return Number(whole) + ((n - whole * m) * 2n >= m ? 1 : 0); };

/** Interest earned by a date, worked out the slow way. */
function slowly({ cents, date, covers }, rates, until) {
  let [lent, paid, finished, added] = [cents, 0, 0, 0];
  let simple = [0n, 1n];
  let waiting = [0n, 1n];
  let current; // the rate that counts, and its period
  for (let day = date; day <= until; day = tomorrow(day)) {
    const rate = rates.filter((r) => r.from <= day).reduce((a, b) => (!a || b.from > a.from ? b : a), null);
    if (current && current.rate !== rate) { finished += added + cent(waiting); added = 0; waiting = [0n, 1n]; current = undefined; }
    if (rate && !current) current = { rate, start: day, n: 1, from: day, to: boundary(day, rate.per ?? 'week', 1) };
    if (current && day === current.to) {
      added += cent(waiting);
      waiting = [0n, 1n];
      current.n += 1;
      [current.from, current.to] = [day, boundary(current.start, current.rate.per ?? 'week', current.n)];
    }
    for (const c of covers) if (c.date === day) { lent -= c.cents; paid += c.interest; }
    if (day === until || !rate || rate.kind === 'none') continue;
    current.days ??= {};
    const length = current.days[current.from] ??= count(current.from, current.to);
    const today = (base) => [BigInt(base) * BigInt(rate.milli), 100000n * BigInt(length)];
    if (rate.kind === 'simple') simple = plus(simple, today(lent));
    else {
      const older = finished + cent(simple);
      waiting = plus(waiting, today(lent + Math.max(0, added - Math.max(0, paid - older))));
    }
  }
  return finished + added + cent(waiting) + cent(simple);
}

const loan = (cents, date, covers = []) => ({ cents, date, covers });
const at = (kind, milli, per, from = '2000-01-01') => [{ from, kind, milli, per }];
const earned = (l, rates, date) => {
  const [{ earned: fast }] = I.earn(l, rates, [date]);
  assert.equal(slowly(l, rates, date), fast, 'the two calculators differ');
  return fast;
};

// ---------- The math ----------

test('interest: examples worked out by hand', () => {
  assert.equal(earned(loan(100000, '2026-01-01'), at('simple', 6000, 'year'), '2026-04-01'), 1479); // $1,000 at 6% a year, 90 of 365 days
  assert.equal(earned(loan(100000, '2026-01-01'), at('compound', 1000, 'month'), '2026-04-01'), 3030); // 1% a month for 3 months. Above the cap, so for the calculator only
  assert.equal(earned(loan(100000, '2026-01-01'), at('simple', 1000, 'month'), '2026-04-01'), 3000);
  // $1,000 at 10% a year: exactly 1 year, 6 months (181 of 365 days) and 90 days
  for (const kind of ['simple', 'compound']) {
    assert.equal(earned(loan(100000, '2026-01-01'), at(kind, 10000, 'year'), '2027-01-01'), 10000);
    assert.equal(earned(loan(100000, '2026-01-01'), at(kind, 10000, 'year'), '2026-07-01'), 4959);
    assert.equal(earned(loan(100000, '2026-01-01'), at(kind, 10000, 'year'), '2026-04-01'), 2466);
  }
  assert.equal(earned(loan(100000, '2026-01-01'), at('compound', 10000, 'year'), '2028-01-01'), 21000); // $100, then 10% of $1,100
  assert.equal(earned(loan(100000, '2026-01-01'), at('simple', 10000, 'year'), '2028-01-01'), 20000);
  assert.equal(earned(loan(70000, '2026-01-01'), at('simple', 100, 'week'), '2026-01-11'), 100); // 70¢ for the week and 3 of 7 days
});

test('interest: a full week, month or year earns exactly the rate, however long it is', () => {
  for (const [date, per, end] of [['2026-02-01', 'month', '2026-03-01'], ['2026-03-01', 'month', '2026-04-01'], ['2028-02-01', 'month', '2028-03-01'], ['2026-01-31', 'month', '2026-02-28'],
    ['2028-01-31', 'month', '2028-02-29'], ['2027-06-01', 'year', '2028-06-01'], ['2028-02-29', 'year', '2029-02-28'], ['2026-03-05', 'week', '2026-03-12'], ['2026-10-29', 'week', '2026-11-05']]) {
    for (const kind of ['simple', 'compound']) assert.equal(earned(loan(100000, date), at(kind, 500, per), end), 500, `${date} ${per} ${kind}`);
  }
  // From the 31st, each month ends on its own last day and goes back to the 31st
  assert.deepEqual(I.earn(loan(100000, '2026-01-31'), at('simple', 500, 'month'), ['2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31']).map((e) => e.earned), [500, 1000, 1500, 2000]);
  assert.deepEqual(I.earn(loan(100000, '2028-02-29'), at('simple', 5000, 'year'), ['2029-02-28', '2032-02-29']).map((e) => e.earned), [5000, 20000]);
});

test('interest: a payment lowers what earns from that day, and paid interest never earns', () => {
  const paid = [{ date: '2026-07-02', cents: 50000, interest: 0 }];
  assert.equal(earned(loan(100000, '2026-01-01', paid), at('simple', 10000, 'year'), '2027-01-01'), 7493); // 182 days on $1,000, then 183 on $500
  const monthly = at('compound', 1000, 'month');
  const all = [{ date: '2026-02-01', cents: 0, interest: 1000 }];
  assert.equal(earned(loan(100000, '2026-01-01', all), monthly, '2026-03-01'), 2000); // the first $10 was paid, so it earned nothing
  assert.equal(earned(loan(100000, '2026-01-01'), monthly, '2026-03-01'), 2010);
});

test('interest: a new rate counts from its date, and earlier interest stays the same', () => {
  const before = at('simple', 6000, 'year', '2026-01-01');
  const rates = [...before, { from: '2026-04-01', kind: 'compound', milli: 500, per: 'month' }, { from: '2026-06-01', kind: 'none', milli: null, per: null }];
  const l = loan(100000, '2026-01-01');
  assert.equal(earned(l, rates, '2026-04-01'), earned(l, before, '2026-04-01'));
  assert.equal(earned(l, rates, '2026-06-01'), 1479 + 500 + 503); // $5.00, then 0.5% of $1,005.00 is $5.025
  assert.equal(earned(l, rates, '2030-01-01'), 1479 + 1003);
  assert.equal(earned(loan(100000, '2025-12-01'), before, '2026-04-01'), 1479); // nothing before the rate starts
});

test('interest: never below zero when the clock goes back', () => {
  const l = loan(100000, '2026-06-01', [{ date: '2026-09-01', cents: 0, interest: 500 }]);
  for (const kind of ['simple', 'compound']) for (const day of ['2026-08-01', '2026-06-01', '2026-05-01', '2020-01-01']) {
    assert.ok(I.interestDue(l, at(kind, 5000, 'year'), day) >= 0);
    assert.ok(I.earn(l, at(kind, 5000, 'year'), [day])[0].earned >= 0);
  }
  assert.equal(I.interestDue(l, at('simple', 5000, 'year'), '2020-01-01'), 0);
});

/** Made-up but repeatable random numbers. */
function dice(seed) {
  let n = seed;
  const random = (max) => { n = (n * 1103515245 + 12345) % 2147483648; return Math.floor(n / 65536) % max; };
  return { random, pick: (list) => list[random(list.length)] };
}

test('interest: thousands of random tabs give the same answer in both calculators', () => {
  const { random, pick } = dice(11);
  let compared = 0;
  for (let i = 0; i < 4000; i++) {
    const start = pick([write(2024 + random(4), 1 + random(12), 1 + random(28)), '2024-02-29', '2028-02-29', '2027-01-31', '2026-08-31', '2026-12-31']);
    const rates = [...new Set(Array.from({ length: 1 + random(3) }, () => addDays(start, random(300) - 80)))].map((from) => {
      const kind = pick(['simple', 'simple', 'compound', 'compound', 'none']);
      return kind === 'none' ? { from, kind, milli: null, per: null } : { from, kind, milli: 1 + random(12000), per: pick(I.PERIODS) };
    });
    const l = loan(1 + random(500000), start);
    let left = l.cents;
    let day = start;
    for (let k = random(4); k > 0; k--) {
      day = addDays(day, random(120));
      const { earned: sofar, covered } = I.earn(l, rates, [day])[0];
      const cover = { date: day, cents: random(3) ? random(left + 1) : 0, interest: random(3) ? random(sofar - covered + 1) : 0 };
      left -= cover.cents;
      l.covers.push(cover);
    }
    const until = addDays(day, random(500));
    const all = I.earn(l, rates, [day, until]);
    assert.equal(slowly(l, rates, until), all[1].earned, JSON.stringify({ l, rates, until }));
    assert.ok(all[1].earned >= all[0].earned && all[0].earned >= all[0].covered);
    compared += 1;
  }
  assert.equal(compared, 4000);
});

// ---------- The cap ----------

const YEARLY = { kind: 'simple', per: 'year', from: '2026-01-01' };

test('cap: 10% a year is allowed and 10.01% is refused, for every kind and period', () => {
  assert.deepEqual([I.RATE_CAP, I.SUGGESTED_RATE], [10000, { kind: 'simple', milli: 5000, per: 'year' }]);
  const ok = (kind, per, milli) => I.withinCap({ kind, milli, per });
  for (const kind of ['simple', 'compound']) assert.deepEqual([10000, 10001, 10010].map((m) => ok(kind, 'year', m)), [true, false, false]);
  // The largest rate each way, worked out apart from the app: 10/12, 1.1^(1/12) - 1, and over the longest year, 366 days
  const largest = { month: { simple: 10 / 12, compound: (1.1 ** (1 / 12) - 1) * 100 }, week: { simple: 10 / (366 / 7), compound: (1.1 ** (7 / 366) - 1) * 100 } };
  for (const [per, kinds] of Object.entries(largest)) for (const [kind, percent] of Object.entries(kinds)) {
    const milli = Math.floor(percent * 1000);
    assert.deepEqual([ok(kind, per, milli), ok(kind, per, milli + 1)], [true, false], `${kind} ${per} ${milli}`);
  }
  assert.deepEqual([ok('compound', 'month', 797), ok('compound', 'month', 798), ok('simple', 'month', 833), ok('simple', 'month', 834)], [true, false, true, false]);
  assert.equal(ok('simple', 'week', 1000), false); // 1% a week
  assert.equal(ok('none', null, null), true);
});

test('cap: a refusal says what the rate comes to and why, without naming a place', () => {
  const refuses = (input, words) => assert.throws(() => T.readRate({ ...YEARLY, ...input }), (e) => e instanceof B.BudgetError && words.test(e.message) && /Many places limit interest on personal loans to about 10% a year\./.test(e.message));
  refuses({ percent: '10.01' }, /^10\.01% a year, simple, works out to 10\.01% in a year\. The most this app allows is 10%/);
  refuses({ percent: '10.001' }, /works out to 10\.01%/); // rounded up, so it never reads as 10%
  refuses({ percent: '1', per: 'week' }, /1% a week, simple, works out to 52\.29%/);
  refuses({ percent: '1', per: 'month', kind: 'compound' }, /works out to 12\.69%/);
  for (const percent of ['', '0', '0.0', 'x', '-1', '10.0001', '1e1', '99999', undefined, '5.5.5']) assert.throws(() => T.readRate({ ...YEARLY, percent }), /above 0/, String(percent));
  assert.deepEqual(['5', '5.25%', ' 0,797 ', '.5', '10.000'].map(I.parseRate), [5000, 5250, 797, 500, 10000]);
  assert.match(ratePreview({ ...YEARLY, percent: '0.797', per: 'month', kind: 'compound' }), /works out to 10% in a year/);
});

test('cap: one rate never earns more than 10% in a year, and changing rates often can’t compound past it', () => {
  const { random, pick } = dice(5);
  const largest = [['simple', 'year', 10000], ['compound', 'year', 10000], ['simple', 'month', 833], ['compound', 'month', 797], ['simple', 'week', 191], ['compound', 'week', 182]];
  for (let i = 0; i < 1500; i++) {
    const start = addDays('2026-01-01', random(1200));
    const [kind, per, milli] = pick(largest);
    const rates = [{ from: start, kind, milli, per }];
    for (let day = addDays(start, 1 + random(90)); rates.length < 12; day = addDays(day, 1 + random(90))) { const [k, p, m] = pick(largest); rates.push({ from: day, kind: k, milli: m, per: p }); }
    const cents = 1000000 + random(9000000);
    const year = (list) => I.earn(loan(cents, start), list, [addDays(start, 365)])[0].earned;
    assert.ok(year(rates.slice(0, 1)) <= cents / 10 + 26); // each rounding can add at most half a cent
    assert.ok(year(rates) <= cents * 0.101); // a short month earns a full month’s rate, so a mix can be a hair over
  }
});

// ---------- On a tab ----------

const [SAVE, FUN] = ['env-savings', 'env-fun'];
const DAY = '2026-12-18';
const RATE = { kind: 'simple', percent: '6', per: 'year', from: '2026-01-01' };
const bal = (s, id) => B.getEnvelope(s, id).balanceCents;
const good = (s) => B.checkState(JSON.parse(JSON.stringify(s)));

/** $1,000 lent from Savings and $200 only recorded, both from January 1. */
function budget(rate = RATE) {
  const s = newBudget('2026-01-01', { envelopes: ['savings', 'fun'].map((key) => ({ key })) });
  B.setFeature(s, 'interest', true, DAY);
  B.deposit(s, { envelopeId: SAVE, amountCents: 200000, date: '2026-01-01', today: DAY });
  const all = { date: '2026-01-01', today: DAY };
  const a = T.lend(s, { ...all, newName: 'Sam', envelopeId: SAVE, amountCents: 100000, note: 'Car part' });
  const b = T.lend(s, { ...all, personId: a.personId, envelopeId: null, amountCents: 20000, note: 'From before' });
  const r = rate && T.addRate(s, a.personId, rate);
  return { s, a, b, r, id: a.personId };
}
const pay = (s, personId, amountCents, date, changes = {}) => T.addPayment(s, { personId, amountCents, which: 'oldest', toId: 'source', fallbackId: FUN, date, today: DAY, ...changes });
const due = (s, id, day) => T.openCharges(s, { personId: id, asOf: day }).map((c) => c.interest);
const refused = (s, change, message) => {
  const copy = structuredClone(s);
  assert.throws(() => change(copy), (e) => e instanceof B.BudgetError && message.test(e.message));
};
const money = (s) => JSON.stringify([s.envelopes.map((e) => [e.balanceCents, T.lentOut(s, e.id)]), s.people.map((p) => [T.owedBy(s, p.id), T.owedOn(s, DAY, p.id)])]);

test('tab: unpaid interest is owed, but never lent out, available or saved', () => {
  const { s, id } = budget();
  const saved = JSON.stringify(s);
  assert.deepEqual(due(s, id, '2026-04-01'), [1479, 296]);
  assert.deepEqual(T.owedOn(s, '2026-04-01', id), { lent: 120000, interest: 1775, all: 121775 });
  assert.deepEqual([T.owedBy(s, id), T.totalOwed(s), T.lentOut(s, SAVE), bal(s, SAVE), B.leftToSpend(s).cents], [120000, 120000, 100000, 100000, B.leftToSpend(budget(null).s).cents]);
  for (const page of [V.home, W.owedToMe]) page(s, '2026-04-01');
  assert.equal(JSON.stringify(s), saved);
  assert.match(String(W.personTab(s, id, '2026-04-01')), /\$1,217\.75[\s\S]*\$1,200\.00 lent, plus \$17\.75 interest/);
  assert.match(String(W.owedToMe(s, '2026-04-01')), /Includes \$17\.75 interest, which is not counted as lent out/);
  good(s);
});

test('payments: interest first, then the oldest charge, and paid interest keeps its own label', () => {
  const { s, a, b, id } = budget();
  const p = pay(s, id, 5000, '2026-04-01');
  assert.deepEqual([p.interest, p.parts], [[{ chargeId: a.id, cents: 1479, envelopeId: SAVE }, { chargeId: b.id, cents: 296, envelopeId: FUN }], [{ chargeId: a.id, cents: 3225, envelopeId: SAVE }]]);
  assert.deepEqual(s.history.filter((h) => h.groupId === p.id).map((h) => [h.type, h.envelopeId, h.amountCents]), [['repaid', SAVE, 3225], ['interest', SAVE, 1479], ['interest', FUN, 296]]);
  assert.deepEqual([bal(s, SAVE), bal(s, FUN), T.lentOut(s, SAVE), T.owedBy(s, id)], [104704, 296, 96775, 116775]);
  assert.deepEqual(due(s, id, '2026-04-01'), [0, 0]);
  assert.match(String(V.home(s, DAY)), /Interest from Sam/);
  assert.equal(findEntries(s, { search: 'interest' }, DAY).length, 2);
  assert.match(String(W.personTab(s, id, DAY)), /\$17\.75 of it is interest · Sam owed \$1,167\.75 after this/);
  good(s);
});

test('payments: what one covers can be changed: lent first, one charge, or split by hand', () => {
  const { s, a, b, id } = budget();
  const shape = (p) => [(p.interest ?? []).map((x) => [x.chargeId, x.cents]), p.parts.map((x) => [x.chargeId, x.cents])];
  const p = pay(s, id, 5000, '2026-04-01', { which: 'lent' });
  assert.deepEqual(shape(p), [[], [[a.id, 5000]]]);
  assert.equal(T.describeCover(s, p).which, 'lent');
  const edit = (changes) => T.editPayment(s, p.id, { amountCents: 5000, which: 'oldest', toId: 'source', fallbackId: FUN, date: '2026-04-01', today: DAY, ...changes });
  edit({ which: b.id });
  assert.deepEqual(shape(p), [[[b.id, 296]], [[b.id, 4704]]]);
  assert.equal(T.describeCover(s, p).which, b.id);
  edit({ which: 'split', split: { [b.id]: 100 }, splitInterest: { [a.id]: 1000 }, amountCents: null });
  assert.deepEqual([shape(p), p.amountCents], [[[[a.id, 1000]], [[b.id, 100]]], 1100]);
  assert.equal(T.describeCover(s, p).which, 'split');
  edit({});
  assert.equal(T.describeCover(s, p).which, 'oldest');
  good(s);
  refused(s, () => T.editPayment(structuredClone(s), p.id, { which: 'split', split: {}, splitInterest: { [a.id]: 1480 }, date: '2026-04-01', today: DAY, toId: SAVE }), /Only \$14\.79 of interest is owed on “Car part”/);
  refused(s, (c) => pay(c, id, 9999999, DAY), /only owes/);
  const { payment, extra } = T.addPaymentWithExtra(s, { personId: id, amountCents: 200000, which: 'oldest', toId: 'source', fallbackId: FUN, extraToId: SAVE, date: DAY, today: DAY });
  assert.deepEqual([T.owedOn(s, DAY, id).all, payment.amountCents + extra.amountCents], [0, 200000]);
  good(s);
});

test('payments: only interest can be paid, and the charge stays open', () => {
  const { s, a, id } = budget();
  const p = pay(s, id, 1000, '2026-04-01');
  assert.deepEqual([p.parts, p.interest.length, T.lentOut(s, SAVE)], [[], 1, 100000]);
  good(s);
  const rest = pay(s, id, 120000, '2026-04-01', { which: 'lent' });
  const [one] = T.openCharges(s, { asOf: DAY });
  assert.deepEqual([one.open, one.interest, T.statusOf(one)], [0, 479, 'interest']); // simple interest stops once the loan is paid
  assert.equal(due(s, id, '2040-01-01')[0], 479);
  refused(s, (c) => T.voidTabEntry(c, a.id), /already has a payment/);
  const w = T.writeOff(s, { personId: id, amountCents: null, which: 'oldest', date: DAY, today: DAY });
  assert.deepEqual([w.parts, w.amountCents, T.owedOn(s, DAY, id).all, bal(s, SAVE)], [[], 775, 0, 201000]);
  good(s);
  assert.ok(rest);
});

test('undo: payments and write-offs with interest can be edited, undone, deleted and brought back', () => {
  const { s, id } = budget();
  const p = pay(s, id, 5000, '2026-04-01');
  const w = T.writeOff(s, { personId: id, amountCents: 700, which: 'oldest', date: '2026-07-01', today: DAY });
  for (const [x, edit] of [[p, () => T.editPayment(s, p.id, { amountCents: 900, which: 'lent', toId: FUN, date: '2026-04-02', today: DAY })],
    [w, () => T.editWriteOff(s, w.id, { amountCents: 50, which: 'lent', date: '2026-07-01', today: DAY })]]) {
    const before = money(s);
    const was = JSON.stringify([x.parts, x.interest]);
    edit();
    good(s);
    assert.notEqual(money(s), before);
    T.undoTabEntry(s, x.id);
    assert.deepEqual([money(s), JSON.stringify([x.parts, x.interest])], [before, was]);
    T.voidTabEntry(s, x.id);
    good(s);
    T.undoTabEntry(s, x.id);
    assert.equal(money(s), before);
    good(s);
  }
  // The same from the envelope's history
  const before = money(s);
  const h = s.history.find((e) => e.type === 'interest');
  B.voidEntry(s, h.id);
  assert.equal(p.voided, true);
  B.undoChange(s, h.id);
  assert.equal(money(s), before);
  assert.throws(() => B.editEntry(s, h.id, { amountCents: 1, date: DAY, note: '', today: DAY }), /belongs to Owed to me/);
});

test('rates: add, edit, undo, delete and bring back, without touching any envelope', () => {
  const { s, r, id } = budget();
  const envelopes = JSON.stringify([s.envelopes, s.history]);
  const first = money(s);
  T.editRate(s, id, r.id, { ...RATE, percent: '3' });
  assert.notEqual(money(s), first);
  T.undoRate(s, id, r.id);
  assert.equal(money(s), first);
  T.voidRate(s, id, r.id);
  assert.equal(T.owedOn(s, DAY, id).interest, 0);
  refused(s, (c) => T.editRate(c, id, r.id, RATE), /Bring it back first/);
  T.undoRate(s, id, r.id);
  assert.equal(money(s), first);
  const none = T.addRate(s, id, { kind: 'none', from: '2026-06-01' });
  assert.equal(T.rateOn(T.getPerson(s, id), DAY).id, none.id);
  assert.deepEqual(due(s, id, DAY), due(s, id, '2026-06-01'));
  refused(s, (c) => T.addRate(c, id, { ...RATE, from: '2026-06-01' }), /already a rate from/);
  T.voidRate(s, id, none.id);
  const again = T.addRate(s, id, { ...RATE, from: '2026-06-01' });
  refused(s, (c) => T.undoRate(c, id, none.id), /already a rate from/);
  refused(s, (c) => T.editRate(c, id, again.id, { ...RATE, percent: '10.01' }), /The most this app allows is 10%/);
  refused(s, (c) => T.addRate(c, id, { ...RATE, percent: '1', per: 'week', from: '2026-08-01' }), /Many places limit/);
  assert.equal(JSON.stringify([s.envelopes, s.history]), envelopes);
  good(s);
});

test('rates: nothing may leave more interest paid than was earned', () => {
  const { s, a, r, id } = budget();
  pay(s, id, 1775, '2026-04-01');
  for (const change of [(c) => T.voidRate(c, id, r.id), (c) => T.editRate(c, id, r.id, { ...RATE, percent: '5' }), (c) => T.addRate(c, id, { kind: 'none', from: '2026-02-01' }),
    (c) => T.editLend(c, a.id, { envelopeId: SAVE, amountCents: 100000, date: '2026-02-01', note: 'Car part', today: DAY }), (c) => pay(c, id, 50000, '2026-02-01', { which: 'lent' })]) {
    refused(s, change, /By .*, \$14\.79 of interest was paid or written off for “Car part”, but this would make it only/);
  }
  // A payment entered late can't take interest that a later one already covered
  assert.equal(pay(s, id, 100, '2026-03-01', { which: a.id }).interest, undefined);
  good(s);
});

test('switch: starts off, turns tabs on, and can’t hide interest', () => {
  const off = newBudget(DAY, { envelopes: [{ key: 'fun' }] });
  assert.equal(off.settings.features.interest, false);
  const { s, r, id } = budget();
  assert.equal(s.settings.features.lending, true);
  assert.throws(() => B.setFeature(s, 'interest', false, DAY), (e) => /Interest is on for Sam/.test(e.message) && e.links[0].to === `interest/${id}`);
  const stop = T.addRate(s, id, { kind: 'none', from: DAY });
  assert.throws(() => B.setFeature(s, 'interest', false, DAY), /Interest is on for Sam/); // still owed
  pay(s, id, 120000, DAY, { which: 'lent' });
  assert.throws(() => B.setFeature(s, 'lending', false, DAY), /Sam still owes \$69\.24/);
  const w = T.writeOff(s, { personId: id, amountCents: null, which: 'oldest', date: DAY, today: DAY });
  B.setFeature(s, 'lending', false, DAY);
  assert.deepEqual([s.settings.features.interest, s.settings.features.lending], [false, false]);
  good(s);
  refused(s, (c) => T.voidTabEntry(c, w.id), /Turn on Owed to me/); // it would bring back interest nobody sees
  refused(s, (c) => T.voidRate(c, id, stop.id), /Turn on Interest/);
  assert.doesNotMatch(String(W.personTab(s, id, DAY)), /data-to="interest/);
  assert.ok(r);
});

test('saving and backups: damaged interest and rates above the cap are refused', () => {
  const { s, r, id } = budget();
  const p = pay(s, id, 5000, '2026-04-01');
  T.editRate(s, id, r.id, { ...RATE, percent: '7' });
  const who = (c) => T.getPerson(c, id);
  const entry = (c) => T.getTabEntry(c, p.id);
  const swap = (c, by) => { const [a, b] = ['repaid', 'interest'].map((type) => c.history.find((h) => h.groupId === p.id && h.type === type && h.envelopeId === SAVE)); a.amountCents += by; b.amountCents -= by; };
  const damages = {
    'interest counted as paid back': (c) => swap(c, 1), 'interest changed on the tab only': (c) => { entry(c).interest[0].cents += 1; entry(c).amountCents += 1; },
    'interest went elsewhere': (c) => { entry(c).interest[0].envelopeId = FUN; }, 'interest left out': (c) => { delete entry(c).interest; }, 'an empty list': (c) => { entry(c).interest = []; },
    'interest twice on one charge': (c) => { entry(c).interest.push({ ...entry(c).interest[0] }); }, 'interest on no charge': (c) => { entry(c).interest[0].chargeId = 'gone'; },
    'interest on a charge': (c) => { c.tabEntries[0].interest = []; }, 'more than was earned': (c) => { who(c).interest[0].milli = 100; }, 'no rate behind it': (c) => { who(c).interest = []; },
    'half a cent': (c) => { entry(c).interest[0].cents -= 0.5; }, 'not a list': (c) => { who(c).interest = 5; }, 'an unknown kind': (c) => { who(c).interest[0].kind = 'daily'; },
    'half a rate': (c) => { who(c).interest[0].milli = 1.5; }, 'below zero': (c) => { who(c).interest[0].milli = -5; }, 'no date': (c) => { delete who(c).interest[0].from; }, 'no period': (c) => { who(c).interest[0].per = 'day'; },
    'the same rate twice': (c) => { who(c).interest.push({ ...who(c).interest[0] }); }, 'two from one day': (c) => { who(c).interest.push({ ...who(c).interest[0], id: 'rate-2' }); },
    'damaged earlier version': (c) => { who(c).interest[0].edits[0].milli = 'x'; }, 'switched off with a rate': (c) => { c.settings.features.interest = false; },
    'interest without tabs': (c) => { c.settings.features.lending = false; }, 'no switch': (c) => { delete c.settings.features.interest; },
  };
  const above = {
    'above the cap': (c) => { who(c).interest[0].milli = 10001; }, 'above the cap, compounding': (c) => { Object.assign(who(c).interest[0], { milli: 798, per: 'month', kind: 'compound' }); },
    'an earlier version above the cap': (c) => { who(c).interest[0].edits[0].milli = 20000; }, 'a deleted one above the cap': (c) => { who(c).interest.push({ id: 'rate-2', from: '2020-01-01', kind: 'simple', milli: 1000, per: 'week', voided: true }); },
  };
  const quiet = console.error;
  console.error = () => {};
  try {
    for (const [name, damage] of Object.entries({ ...damages, ...above })) {
      const c = structuredClone(s);
      damage(c);
      assert.equal(B.balancesHold(s, c), false, name);
      assert.throws(() => B.readState(JSON.stringify(c)), (e) => e instanceof B.BudgetError && (!above[name] || /Many places limit interest/.test(e.message)), name);
    }
  } finally { console.error = quiet; }
  assert.equal(B.readState(JSON.stringify(s)).people[0].interest[0].milli, 7000);
});

test('statement: shows interest, and for every mix of ticks the lines still add up to what is owed', () => {
  const { s, id } = budget();
  B.setFeature(s, 'statements', true, DAY);
  pay(s, id, 5000, '2026-04-01', { note: 'Cash' });
  T.writeOff(s, { personId: id, amountCents: 3000, which: 'oldest', date: '2026-07-01', today: DAY });
  const owed = T.owedOn(s, DAY, id).all;
  const keys = ['charges', 'interest', 'payments', 'writeoffs', 'envelope'];
  assert.deepEqual(S.choicesFor(s, id, DAY), keys);
  assert.equal(S.showAtFirst().interest, true);
  const cents = (amount) => Number(amount.replace(/[$,.]/g, '').replace('−', '-'));
  for (let mix = 0; mix < 2 ** keys.length; mix++) {
    const show = Object.fromEntries(keys.map((k, i) => [k, !!(mix & (2 ** i))]));
    const { parts } = S.buildStatement(s, id, show, DAY);
    const total = parts.findIndex((p) => p.kind === 'total');
    assert.equal(cents(parts[total].right), owed);
    assert.equal(parts.slice(0, total).filter((p) => p.kind === 'row').reduce((sum, p) => sum + cents(p.right), 0), owed);
    const all = S.statementText({ parts, note: '' });
    assert.equal(/interest/i.test(all), show.interest);
    assert.equal(/not listed/.test(all), !(show.charges && show.interest && show.payments && show.writeoffs));
  }
  const all = S.statementText(S.buildStatement(s, id, { ...S.showAtFirst() }, DAY));
  assert.match(all, /Interest\n6% a year, simple\. From Jan 1, 2026\nOn “Car part”: \$[\d.]+\nOn “From before”/);
  assert.match(all, /Cash \(Apr 1, 2026 · includes \$17\.75 interest\): \$50\.00/);
  assert.match(String(statement(s, id, S.showAtFirst(), DAY)), /data-show="interest"/);
  assert.doesNotMatch(S.statementText(S.buildStatement(s, id, S.showAtFirst(), '2025-01-01')), /NaN|undefined/); // the clock went back
});

// ---------- What could I have earned? ----------

/** Any change to it is an error. */
const freeze = (v) => { if (v && typeof v === 'object') { Object.values(v).forEach(freeze); Object.freeze(v); } return v; };

test('what-if: month by month, as if it had been charged, and it adds up', () => {
  const { s, id } = budget(null);
  const input = { kind: 'simple', percent: '6', per: 'year', from: '2026-01-01' };
  const { months, total } = T.whatIf(s, id, input, '2026-04-01');
  assert.deepEqual(months.map((m) => m.month), ['2026-01', '2026-02', '2026-03', '2026-04']);
  assert.equal(months.reduce((sum, m) => sum + m.cents, 0), total);
  assert.equal(total, 1479 + 296);
  assert.equal(months[0].cents, 493 + 99); // 30 of 365 days, by January 31
  // The same as really charging it
  const real = structuredClone(s);
  T.addRate(real, id, input);
  assert.equal(T.owedOn(real, DAY, id).interest, T.whatIf(s, id, input, DAY).total);
  assert.equal(T.whatIf(real, id, { ...input, percent: '3' }, DAY).total, T.whatIf(s, id, { ...input, percent: '3' }, DAY).total); // the real rate makes no difference
  pay(s, id, 100000, '2026-07-01');
  assert.ok(T.whatIf(s, id, input, DAY).total < T.owedOn(real, DAY, id).interest);
});

test('what-if: only reads, says it is not owed, and has the same cap', () => {
  const { s, id } = budget();
  pay(s, id, 5000, '2026-04-01');
  B.setFeature(s, 'statements', true, DAY);
  const pages = () => [V.home(s, DAY), V.envelope(s, SAVE, DAY, 99), W.owedToMe(s, DAY), W.personTab(s, id, DAY), statement(s, id, S.showAtFirst(), DAY)].join('');
  const before = [JSON.stringify(s), pages()];
  freeze(s);
  const input = { kind: 'compound', percent: '0.5', per: 'month', from: '2026-01-01' };
  const result = String(whatIfResult(s, id, input, DAY));
  assert.match(result, /Not owed\.<\/strong> Sam does not owe this/);
  assert.match(result, /Total, not owed/);
  assert.match(String(whatIfPart(s, id, DAY)), /It only looks\. Nothing is saved[\s\S]*data-act="rate-limits"/);
  assert.match(String(interestScreen(s, id, DAY)), /<details class="fold"><summary>What could I have earned\?<\/summary>[\s\S]*data-form="what-if"/);
  assert.deepEqual([JSON.stringify(s), pages()], before);
  for (const bad of [{ percent: '1' }, { percent: '10.01', per: 'year' }, { percent: '1', per: 'week' }]) {
    assert.throws(() => T.whatIf(s, id, { ...input, ...bad }, DAY), /The most this app allows is 10%/);
    assert.match(String(whatIfResult(s, id, { ...input, ...bad }, DAY)), /Many places limit interest/);
  }
  assert.throws(() => T.whatIf(s, id, { ...input, from: '2026-12-19' }, DAY), /future/);
  assert.throws(() => T.whatIf(s, id, { ...input, from: '' }, DAY), /valid date/);
  assert.match(String(whatIfResult(s, id, { ...input, from: DAY }, DAY)), /not have earned anything yet/);
});

test('screens: say what they must, and nothing typed can run as code', () => {
  const { s, r, id } = budget();
  const bad = '<img src=x>"><script>';
  T.renamePerson(s, id, bad);
  T.lend(s, { personId: id, envelopeId: SAVE, amountCents: 5000, note: bad, date: '2026-01-05', today: DAY });
  const p = pay(s, id, 9000, '2026-04-01');
  T.editRate(s, id, r.id, { ...RATE, percent: '7' });
  const input = { amountCents: 500, which: 'oldest', toId: 'source', fallbackId: FUN, date: DAY };
  const pages = [interestScreen(s, id, DAY), rateSheet(null, DAY), rateSheet(r, DAY), whatIfPart(s, id, DAY), W.personTab(s, id, DAY), W.owedToMe(s, DAY), W.paymentSheet(s, id, DAY),
    W.writeOffSheet(s, id, DAY), W.paymentPreview(s, id, input), W.tabEntrySheet(s, p, DAY), W.tabEntrySheet(s, T.getTabEntry(s, p.parts[0].chargeId), DAY)];
  const none = T.addRate(s, id, { kind: 'none', from: '2026-12-01' });
  pages.push(rateSheet(none, DAY), interestScreen(s, id, DAY));
  T.voidRate(s, id, none.id);
  pages.push(rateSheet(none, DAY), interestScreen(s, id, DAY));
  for (const page of pages) assert.doesNotMatch(String(page), /<img|<script|undefined|\[object|NaN|null/);
  // The note is on the form for a rate, once. Every other interest screen has a link to it.
  for (const page of [interestScreen(s, id, DAY), whatIfPart(s, id, DAY)]) { assert.match(String(page), /data-act="rate-limits"/); assert.doesNotMatch(String(page), /Some places/); }
  for (const page of [rateSheet(null, DAY), rateSheet(r, DAY)]) assert.match(String(page), /id="rate-caution"[^>]*>Some places set their own limits on interest[\s\S]*can’t check where you live[\s\S]*not legal or tax advice/);
  assert.match(String(rateSheet(null, DAY)), /value="5"/);
});

test('saving: random changes with interest in random order, and everything still adds up', () => {
  const { random, pick } = dice(3);
  const days = ['2026-01-31', '2026-03-08', '2026-06-01', '2026-09-15', '2026-11-01', DAY];
  let done = 0;
  const kinds = new Set();
  for (let round = 0; round < 8; round++) {
    let { s } = budget();
    for (let i = 0; i < 250; i++) {
      const next = structuredClone(s);
      const { id } = s.people[0];
      const x = pick(s.tabEntries);
      const list = s.people[0].interest;
      const cover = () => ({ personId: id, which: pick(['oldest', 'oldest', 'lent', pick(s.tabEntries).id]), amountCents: 1 + random(6000), toId: pick(['source', 'keep', SAVE, FUN]), fallbackId: FUN, date: pick(days), note: 'n', today: DAY });
      const rate = () => ({ kind: pick(['simple', 'compound', 'none']), ...pick([{ percent: '10', per: 'year' }, { percent: '0.79', per: 'month' }, { percent: '0.18', per: 'week' }, { percent: '2', per: 'month' }]), from: pick(days) });
      const loanOf = () => ({ envelopeId: pick([SAVE, FUN, null]), amountCents: 1 + random(50000), date: pick(days), note: `Thing ${i}`, today: DAY });
      const [name, change] = pick([
        ['lend', () => T.lend(next, { personId: id, ...loanOf() })], ['pay', () => T.addPayment(next, cover())], ['pay', () => T.addPayment(next, cover())], ['write off', () => T.writeOff(next, cover())],
        ['edit', () => (x.kind === 'payment' ? T.editPayment(next, x.id, cover()) : x.kind === 'writeoff' ? T.editWriteOff(next, x.id, cover()) : T.editLend(next, x.id, loanOf()))],
        ['delete', () => T.voidTabEntry(next, x.id)], ['undo', () => T.undoTabEntry(next, x.id)],
        ['rate', () => T.addRate(next, id, rate())], ['edit rate', () => T.editRate(next, id, pick(list).id, rate())], ['delete rate', () => T.voidRate(next, id, pick(list).id)], ['undo rate', () => T.undoRate(next, id, pick(list).id)],
        ['from history', () => { const h = pick(s.history); (h.voided ? B.undoChange : B.voidEntry)(next, h.id); }],
      ]);
      const was = money(s);
      try { change(); } catch (error) { assert.ok(error instanceof B.BudgetError, String(error.stack)); assert.equal(money(s), was); continue; }
      assert.ok(B.balancesHold(s, next), name);
      if (['edit', 'delete'].includes(name) && JSON.stringify(next.tabEntries) !== JSON.stringify(s.tabEntries)) {
        const back = structuredClone(next);
        T.undoTabEntry(back, x.id);
        assert.equal(money(back), was, name);
      }
      for (const e of next.tabEntries.filter((c) => c.parts && !c.voided)) assert.ok(['oldest', 'lent', 'split', ...next.tabEntries.map((c) => c.id)].includes(T.describeCover(next, e).which));
      kinds.add(name);
      done += 1;
      s = next;
    }
    good(s);
    for (const { charge, interest } of T.openCharges(s, { asOf: DAY })) { // the second calculator agrees with the finished tab
      const covers = s.tabEntries.filter((e) => e.parts && !e.voided).flatMap((e) => [['cents', e.parts], ['interest', e.interest ?? []]]
        .flatMap(([key, parts]) => parts.filter((p) => p.chargeId === charge.id).map((p) => ({ date: e.date, cents: 0, interest: 0, [key]: p.cents }))));
      assert.equal(interest, slowly({ cents: charge.amountCents, date: charge.date, covers }, T.ratesOf(s.people[0]), DAY) - covers.reduce((sum, c) => sum + c.interest, 0));
    }
  }
  assert.ok(done > 600 && kinds.size === 11, `${done} ${[...kinds]}`);
});

test('time zones: the answer is the same everywhere on earth, and today is the phone’s own day', () => {
  const was = process.env.TZ;
  const moment = new Date('2026-03-01T11:30:00Z');
  try {
    // 12 hours behind and 14 hours ahead of UTC: the last and the first place to reach a new day
    for (const [zone, today] of [['UTC', '2026-03-01'], ['Etc/GMT+12', '2026-02-28'], ['Etc/GMT-14', '2026-03-02']]) {
      process.env.TZ = zone;
      assert.equal(todayISO(moment), today, zone);
      assert.equal(earned(loan(100000, '2026-01-01'), at('simple', 6000, 'year'), '2026-04-01'), 1479);
      assert.deepEqual(I.earn(loan(100000, '2028-01-31'), at('compound', 1000, 'month'), ['2028-02-29', '2028-03-31']).map((e) => e.earned), [1000, 2010]);
      assert.equal(dayIn('2028-02', 31), '2028-02-29');
    }
  } finally { if (was === undefined) delete process.env.TZ; else process.env.TZ = was; }
});
