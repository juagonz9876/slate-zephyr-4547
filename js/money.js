// Money is always an integer number of cents. Text is converted digit by digit,
// so no floating-point dollars exist anywhere in the app.

import { t } from './text.js';

export const MAX_CENTS = 99_999_999_99;

/** "$1,234.50" -> 123450. Returns null when the text is not a valid amount. */
export function parseMoney(text) {
  let s = String(text ?? '').replace(/[$\s]/g, '');
  if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(',', '.'); // "12,50" on some keyboards
  const plain = /^\d*(\.\d*)?$/.test(s);
  const grouped = /^\d{1,3}(,\d{3})+(\.\d*)?$/.test(s);
  if (!/\d/.test(s) || !(plain || grouped)) return null;
  if (!t.threeAfterPoint && /\.\d{3}$/.test(s)) return null; // it could mean thousands, so ask instead of guessing
  const [whole, frac = ''] = s.replace(/,/g, '').split('.');
  if (whole.length > 10) return null;
  let cents = Number(whole || '0') * 100 + Number((frac + '00').slice(0, 2));
  if (Number(frac[2] ?? '0') >= 5) cents += 1; // half a cent or more rounds up
  return cents <= MAX_CENTS ? cents : null;
}

/** 123450 -> "$1,234.50" */
export function formatMoney(cents, { plus = false } = {}) {
  const abs = Math.abs(cents);
  const whole = String(Math.trunc(abs / 100)).replace(/\B(?=(\d{3})+$)/g, ',');
  const sign = cents < 0 ? '−' : plus && cents > 0 ? '+' : '';
  return `${sign}$${whole}.${String(abs % 100).padStart(2, '0')}`;
}

/** 123450 -> "1234.50", for pre-filling an input box. */
export function toInput(cents) {
  const abs = Math.abs(cents);
  return `${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}
