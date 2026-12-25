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
