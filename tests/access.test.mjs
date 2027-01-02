// Easier to see, tap and use (1.24.0): the names VoiceOver reads, sizes that follow the phone, and the order of the page.
// How it looks and works is checked in a real browser, by tools/check-access.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { COLORS } from '../js/seed.js';
import { ES } from '../js/text-es.js';
import { TEXT } from '../js/text.js';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const css = read('css/styles.css');
const EN = TEXT.en;

test('access: the agreed names that only VoiceOver reads, in both languages', () => {
  const day = { en: 'Dec 18, 2026', es: '18 dic 2026' };
  const names = (t, date) => [t.paydayPage.undoLabel(date, '$100.00'), t.cash.openLabel(date, '$100.00'), t.labelFor(t.tabs?.seeAll ?? t.seeAll, 'Sam'), t.labelFor(t.debts.paid, 'Sam'), t.labelFor(t.plans.record, 'Laptop'),
    t.envelopesPage.bringBackLabel('Trip'), t.debts.numbered.dueDate(2), t.debts.numbered.dueAmount(2), t.debts.numbered.remove(2), t.labelFor(t.setup.stopAt, 'Bills')];
  assert.deepEqual(names(EN, day.en), ['Undo paycheck of Dec 18, 2026, $100.00', 'Checklist for Dec 18, 2026, $100.00', 'See all charges and payments, Sam', 'Paid, Sam', 'Record a payment, Laptop', 'Bring back Trip', 'Date 2', 'Amount 2', 'Remove this date, 2', 'Stop when it has, Bills']);
  assert.deepEqual(names(ES, day.es), ['Deshacer pago del 18 dic 2026, $100.00', 'Lista del 18 dic 2026, $100.00', 'Ver todos los cargos y pagos, Sam', 'Pagado, Sam', 'Anotar un pago, Laptop', 'Recuperar Trip', 'Fecha 2', 'Cantidad 2', 'Quitar esta fecha, 2', 'Detenerse cuando tenga, Bills']);
});

test('access: every color has a name', () => {
  const list = (t) => COLORS.map((c) => t.forms.colorNames[c]);
  assert.deepEqual(list(EN), ['Blue', 'Green', 'Orange', 'Purple', 'Coral', 'Turquoise', 'Pink', 'Lime', 'Gray', 'Gold']);
  assert.deepEqual(list(ES), ['Azul', 'Verde', 'Naranja', 'Morado', 'Coral', 'Turquesa', 'Rosa', 'Lima', 'Gris', 'Dorado']);
  assert.deepEqual([EN.forms.otherColor, ES.forms.otherColor], ['Another color', 'Otro color']);
});

test('access: text sizes follow the phone, except the few that have to stay', () => {
  const fixed = css.split('\n').filter((line) => /font(?:-size)?:[^;]*\dpx/.test(line) && !/var\(--pt\)/.test(line)).map((line) => line.trim().split(' {')[0]);
  assert.deepEqual(fixed, ['flex: none; width: 38px; height: 38px; border-radius: 11px; display: grid; place-items: center; font-size: 19px;', '.envelope .emoji', 'nav button', '.main-envelope .icon', '.slim .icon']); // four emoji in frames, and the bottom tabs
  for (const file of readdirSync(new URL('../js/', import.meta.url))) assert.doesNotMatch(read(`js/${file}`), /font-size:\s*[\d.]+(?:px|rem|em)/, file);
});

test('access: the message with Undo comes before the page, and arrows are never part of a text', () => {
  const page = read('index.html');
  assert.ok(page.indexOf('id="toast"') < page.indexOf('<main'));
  for (const file of ['js/text.js', 'js/text-es.js']) assert.doesNotMatch(read(file), /'[‹›] /, file);
});
