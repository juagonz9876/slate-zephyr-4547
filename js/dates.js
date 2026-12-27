// Dates are "YYYY-MM-DD" text in the phone's own time zone. They sort and compare as text.

const pad = (n) => String(n).padStart(2, '0');
const DAY_MS = 86_400_000;
const toUTC = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};
const fromUTC = (ms) => new Date(ms).toISOString().slice(0, 10);

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const todayISO = (now = new Date()) =>
  `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

export function isDate(iso) {
  return typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(iso)
    && !Number.isNaN(toUTC(iso)) && fromUTC(toUTC(iso)) === iso;
}

export const addDays = (iso, days) => fromUTC(toUTC(iso) + days * DAY_MS);
export const weekday = (iso) => new Date(toUTC(iso)).getUTCDay();
export const monthOf = (iso) => iso.slice(0, 7);

export function nextMonth(month) {
  const [y, m] = month.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${pad(m + 1)}`;
}

export const daysBetween = (from, to) => Math.round((toUTC(to) - toUTC(from)) / DAY_MS);

/** The month that is a number of months after a date's month. */
export function monthsAfter(iso, count) {
  const [y, m] = iso.split('-').map(Number);
  const months = y * 12 + m - 1 + count;
  return `${String(Math.floor(months / 12)).padStart(4, '0')}-${pad((months % 12) + 1)}`;
}

/** The same day some months later or earlier. Day 31 becomes the last day in shorter months, and is 31 again after them. */
export const addMonths = (iso, count, day = Number(iso.slice(8))) => dayIn(monthsAfter(iso, count), day);

/** The 7-day week containing a date, given which weekday weeks start on. */
export function weekOf(iso, startsOn) {
  const start = addDays(iso, -((weekday(iso) - startsOn + 7) % 7));
  return { start, end: addDays(start, 6) };
}

/** The first date on or after `iso` that falls on the given weekday. */
export const nextWeekday = (iso, day) => addDays(iso, (day - weekday(iso) + 7) % 7);

export function showDate(iso, today = todayISO()) {
  if (iso === today) return 'Today';
  if (iso === addDays(today, -1)) return 'Yesterday';
  const [y, m, d] = iso.split('-').map(Number);
  const base = `${WEEKDAYS[weekday(iso)].slice(0, 3)}, ${MONTHS[m - 1]} ${d}`;
  return iso.slice(0, 4) === today.slice(0, 4) ? base : `${base}, ${y}`;
}

export function shortDate(iso) {
  const [, m, d] = iso.split('-').map(Number);
  return `${MONTHS[m - 1]} ${d}`;
}

/** "2026-12" -> "Dec 2026" */
export const monthName = (month) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;

/** "Dec 25, 2026", for anything read on another day or by someone else. */
export const fullDate = (iso) => `${shortDate(iso)}, ${iso.slice(0, 4)}`;

export function previousMonth(month) {
  const [y, m] = month.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`;
}

/** A day in a month. Day 31 becomes the last day in shorter months. */
export function dayIn(month, day) {
  const last = Number(addDays(`${nextMonth(month)}-01`, -1).slice(8));
  return `${month}-${pad(Math.min(day, last))}`;
}

export function ordinal(n) {
  const tail = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
  return `${n}${tail}`;
}

// ---------- Pay schedules ----------
//   { frequency: 'weekly', weekday }        { frequency: 'biweekly', anchor }  anchor = any one payday
//   { frequency: 'semimonthly', days: [a, b] }   { frequency: 'monthly', days: [a] }

export function isSchedule(s) {
  const day = (d) => Number.isInteger(d) && d >= 1 && d <= 31;
  switch (s?.frequency) {
    case 'weekly': return Number.isInteger(s.weekday) && s.weekday >= 0 && s.weekday <= 6;
    case 'biweekly': return isDate(s.anchor);
    case 'semimonthly': return Array.isArray(s.days) && s.days.length === 2 && s.days.every(day) && s.days[0] !== s.days[1];
    case 'monthly': return Array.isArray(s.days) && s.days.length === 1 && day(s.days[0]);
    default: return false;
  }
}

/** The first payday on or after a date. */
export function nextPayday(s, today) {
  if (s.frequency === 'weekly') return nextWeekday(today, s.weekday);
  if (s.frequency === 'biweekly') {
    const since = Math.round((toUTC(today) - toUTC(s.anchor)) / DAY_MS);
    return addDays(today, ((-since % 14) + 14) % 14);
  }
  const month = monthOf(today);
  return [month, nextMonth(month)].flatMap((m) => s.days.map((d) => dayIn(m, d))).sort().find((d) => d >= today);
}

/**
 * The budget period containing a date. It is as long as the time between paydays.
 * Weekly and two-week periods start on the budget-week start day. Monthly and twice-a-month ones start on payday.
 */
export function periodOf(s, startsOn, iso) {
  if (s.frequency === 'weekly') return weekOf(iso, startsOn);
  if (s.frequency === 'biweekly') {
    const first = weekOf(s.anchor, startsOn).start; // the week that has a payday in it
    const since = Math.round((toUTC(iso) - toUTC(first)) / DAY_MS);
    const start = addDays(iso, -(((since % 14) + 14) % 14));
    return { start, end: addDays(start, 13) };
  }
  const month = monthOf(iso);
  const start = [previousMonth(month), month].flatMap((m) => s.days.map((d) => dayIn(m, d))).sort().findLast((d) => d <= iso);
  return { start, end: addDays(nextPayday(s, addDays(iso, 1)), -1) };
}

export function describeSchedule(s) {
  if (s.frequency === 'weekly') return `every ${WEEKDAYS[s.weekday]}`;
  if (s.frequency === 'biweekly') return `every other ${WEEKDAYS[weekday(s.anchor)]}`;
  return `on the ${[...s.days].sort((a, b) => a - b).map(ordinal).join(' and ')} of each month`;
}
