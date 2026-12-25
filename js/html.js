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
