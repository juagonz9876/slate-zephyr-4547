// The math for interest between friends. No screen, storage or saving: it only works things out from dates.
//
// A rate:  { from, kind: 'none' | 'simple' | 'compound', milli, per: 'week' | 'month' | 'year' }
//          milli is thousandths of a percent, so 5000 is 5%. It counts from its own date until the next rate starts.
// A loan:  { cents, date, covers: [{ date, cents, interest }] }, one charge and what was paid or written off for it
//
// How it counts, so anyone can check it on paper:
// - Each charge and each rate is worked out on its own. A period starts on the day the charge or the rate starts, whichever is later.
// - A full week, month or year earns exactly the rate. Part of one counts by days, out of the days in that week, month or year.
// - Simple: only what was lent earns interest. It is added up exactly, and rounded to the cent once.
// - Compound: at the end of each full period the interest is rounded to the cent and starts earning interest too, until it is paid.
// - When the rate changes, interest from before stays owed but earns nothing more. So changing rates often can’t compound past the cap.

import { addDays, dayIn, daysBetween, monthsAfter } from './dates.js';

// ---------- Limits. Change them here ----------
// Raising a limit is safe. Lowering RATE_CAP needs an upgrade() step first, because saved rates above it would be refused.

/** The rate the forms start with. A fixed number, not looked up anywhere. */
export const SUGGESTED_RATE = { kind: 'simple', milli: 5_000, per: 'year' };
/** The most a rate may earn in one year with compounding, in thousandths of a percent: 10%. */
export const RATE_CAP = 10_000;

export const KINDS = ['none', 'simple', 'compound'];
export const PERIODS = ['week', 'month', 'year'];

const WHOLE = 100_000; // 100% in thousandths of a percent
// A year has 12 months, and at most 52 weeks and 2 days. Using the longest year keeps weekly rates under the cap in every year.
const IN_A_YEAR = { week: { full: 52, part: [2, 7] }, month: { full: 12, part: [0, 1] }, year: { full: 1, part: [0, 1] } };

/** True when a rate earns no more than the cap in one year. Whole numbers only, so 10% passes and anything above it doesn't. */
export function withinCap({ kind, milli, per }) {
  if (kind === 'none') return true;
  const { full, part: [top, bottom] } = IN_A_YEAR[per];
  const [whole, rate, cap] = [BigInt(WHOLE), BigInt(milli), BigInt(RATE_CAP)];
  const [n, a, b] = [BigInt(full), BigInt(top), BigInt(bottom)];
  if (kind === 'simple') return rate * (n * b + a) <= cap * b;
  return (whole + rate) ** n * (whole * b + rate * a) * whole <= (whole + cap) * whole ** n * whole * b;
}

/** What a rate comes to in one year, in percent. For showing only: withinCap() decides. Rounded up, so a refused 10.004% never reads as 10%. */
export function yearlyPercent({ kind, milli, per }) {
  if (kind === 'none') return 0;
  const { full, part: [top, bottom] } = IN_A_YEAR[per];
  const rate = milli / WHOLE;
  const year = kind === 'simple' ? rate * (full + top / bottom) : (1 + rate) ** full * (1 + (rate * top) / bottom) - 1;
  return Math.ceil(Number((year * 10_000).toFixed(6))) / 100;
}

/** "5", "5.25%" or "0,5" -> thousandths of a percent. Null when it isn't a rate above zero with at most three decimals. */
export function parseRate(text) {
  const found = String(text ?? '').replace(/[%\s]/g, '').replace(',', '.').match(/^(\d{0,4})(?:\.(\d*))?$/);
  if (!found) return null;
  const [, whole, more = ''] = found;
  if (/[1-9]/.test(more.slice(3))) return null;
  return Number(whole || '0') * 1000 + Number(more.slice(0, 3).padEnd(3, '0')) || null;
}

/** 5000 -> "5", 797 -> "0.797" */
export const showRate = (milli) => String(milli / 1000);

// ---------- Counting ----------

// Every length a period can have divides this, so fractions of a cent are exact whole numbers until they are rounded.
const LENGTHS = [7, 28, 29, 30, 31, 365, 366];
const gcd = (a, b) => (b ? gcd(b, a % b) : a);
const DAYS = LENGTHS.reduce((all, n) => (all / gcd(all, n)) * n, 1);
const UNIT = BigInt(DAYS) * BigInt(WHOLE); // one cent
const toCents = (exact) => Number((2n * exact + UNIT) / (2n * UNIT)); // half a cent or more rounds up

/** The last day of period number `n`, counted from its first day. The 31st becomes the last day of shorter months. */
function periodEnd(start, per, n) {
  if (per === 'week') return addDays(start, 7 * n);
  return dayIn(monthsAfter(start, per === 'year' ? 12 * n : n), Number(start.slice(8)));
}

/** Rates in the order they start. */
export const inOrder = (rates) => [...rates].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));

/**
 * The interest one loan has earned by each date, in cents, with what was covered by then: [{ earned, covered }].
 * `dates` must be in order. On any day, what a payment takes off stops earning that same day.
 */
export function earn(loan, rates, dates) {
  const list = inOrder(rates).map((r, i, all) => ({ ...r, start: r.from > loan.date ? r.from : loan.date, end: all[i + 1]?.from ?? null }))
    .filter((r) => r.end === null || r.end > r.start);
  const covers = [...loan.covers].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  let now = loan.date;
  let open = loan.cents;
  let covered = 0;
  let simple = 0n;  // exact
  let settled = 0;  // cents, from compound rates that ended
  let grown = 0;    // cents added so far at the compound rate that counts now
  let part = 0n;    // exact, from the compound period that isn't over
  let r = 0;        // which rate counts now
  let period = null;

  const goTo = (date) => {
    while (now < date) {
      const rate = list[r];
      if (!rate) { now = date; return; }
      if (now < rate.start) { now = rate.start < date ? rate.start : date; continue; }
      if (rate.end !== null && now >= rate.end) { r += 1; period = null; continue; }
      period ??= { n: 1, start: rate.start, end: periodEnd(rate.start, rate.per ?? 'year', 1) };
      const stop = [date, period.end, rate.end].filter(Boolean).reduce((a, b) => (a < b ? a : b));
      if (rate.kind !== 'none') {
        const earlier = settled + toCents(simple); // paid interest counts toward the oldest first
        const growing = rate.kind === 'compound' ? Math.max(0, grown - Math.max(0, covered - earlier)) : 0;
        const share = BigInt(open + growing) * BigInt(rate.milli) * BigInt(daysBetween(now, stop)) * BigInt(DAYS / daysBetween(period.start, period.end));
        if (rate.kind === 'simple') simple += share; else part += share;
      }
      now = stop;
      if (now === period.end) {
        grown += toCents(part);
        part = 0n;
        period = { n: period.n + 1, start: period.end, end: periodEnd(rate.start, rate.per ?? 'year', period.n + 1) };
      }
      if (now === rate.end) {
        settled += grown + toCents(part);
        grown = 0;
        part = 0n;
      }
    }
  };

  let i = 0;
  return dates.map((date) => {
    for (; i < covers.length && covers[i].date <= date; i++) {
      goTo(covers[i].date);
      open -= covers[i].cents;
      covered += covers[i].interest;
    }
    goTo(date);
    return { earned: date < loan.date ? 0 : settled + grown + toCents(part) + toCents(simple), covered };
  });
}

/** Interest that can still be paid on a date. Never below zero, even if the phone's clock goes back. Leaves enough for interest already paid later. */
export function interestDue(loan, rates, date) {
  if (!rates.length) return 0;
  const later = loan.covers.filter((c) => c.interest && c.date > date).map((c) => c.date).sort();
  return Math.max(0, Math.min(...earn(loan, rates, [date, ...later]).map((e) => e.earned - e.covered)));
}

/** The first time more interest was covered than had been earned, or null. Every save checks this. */
export function overpaid(loan, rates) {
  const dates = [...new Set(loan.covers.filter((c) => c.interest).map((c) => c.date))].sort();
  const found = earn(loan, rates, dates).map((e, i) => ({ ...e, date: dates[i] }));
  return found.find((e) => e.covered > e.earned) ?? null;
}

/** What each month would have earned at one rate, if no interest had been paid. Only looks: nothing given to it is changed. */
export function monthByMonth(loans, rate, today) {
  if (!loans.length) return { months: [], total: 0 };
  const first = loans.map((l) => (l.date > rate.from ? l.date : rate.from)).sort()[0];
  const ends = [];
  for (let day = dayIn(first.slice(0, 7), 31); day < today; day = dayIn(monthsAfter(day, 1), 31)) ends.push(day);
  if (first <= today) ends.push(today);
  const plain = loans.map((l) => ({ ...l, covers: l.covers.map((c) => ({ ...c, interest: 0 })) }));
  const each = plain.map((l) => earn(l, [rate], ends));
  const totals = ends.map((_, i) => each.reduce((sum, e) => sum + e[i].earned, 0));
  const months = ends.map((day, i) => ({ month: day.slice(0, 7), cents: totals[i] - (totals[i - 1] ?? 0) }));
  return { months, total: totals.at(-1) ?? 0 };
}
