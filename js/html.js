// h`...` builds HTML and escapes every value, so a note or an imported file can never run code.

class Safe { constructor(text) { this.text = text; } toString() { return this.text; } }
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

function show(value) {
  if (value === null || value === undefined || value === false) return '';
  if (Array.isArray(value)) return value.map(show).join('');
  return value instanceof Safe ? value.text : String(value).replace(/[&<>"']/g, (c) => ESC[c]);
}

export const h = (strings, ...values) =>
  new Safe(strings.reduce((out, s, i) => out + s + (i < values.length ? show(values[i]) : ''), ''));

const FIRST = 0xFDD0; // from here on, 32 characters that Unicode keeps out of all text
/** Fills in a text from text.js when a blank holds HTML, such as a bold amount: fill(t.x, h`<strong>…</strong>`). Its words are escaped as always. */
export const fill = (text, ...values) => new Safe(show(text(...values.map((v, i) => (v instanceof Safe ? String.fromCharCode(FIRST + i) : v)))
  .split(/([\uFDD0-\uFDEF])/).map((part, i) => (i % 2 ? values[part.charCodeAt(0) - FIRST] : part))));
