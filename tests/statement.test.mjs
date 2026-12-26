// Statements: what they show and hide, agreed terms, and the PDF file. All names and amounts are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as B from '../js/engine.js';
import * as T from '../js/tabs.js';
import * as S from '../js/statement.js';
import * as P from '../js/pdf.js';
import * as V from '../js/views.js';
import * as W from '../js/tab-views.js';
import { statement, statementPreview, termsSheet } from '../js/statement-views.js';
import { newBudget } from '../js/seed.js';

const DAY = '2026-12-18';
const ALL = { charges: true, payments: true, writeoffs: true, terms: true, envelope: true };
const TERMS = { text: 'Pays back $50 a month', date: '2026-12-02', dueDate: '2027-06-01', today: DAY };

function budget() {
  const s = newBudget('2026-12-01', { envelopes: ['savings', 'fun'].map((key) => ({ key })) });
  B.setFeature(s, 'statements', true, DAY);
  B.deposit(s, { envelopeId: 'env-savings', amountCents: 100000, date: '2026-12-01', today: DAY });
  const all = { date: DAY, today: DAY };
  const x = T.lend(s, { ...all, newName: 'Sam', envelopeId: 'env-savings', amountCents: 30000, note: 'Car part', date: '2026-12-03' });
  const cover = { ...all, personId: x.personId, which: 'oldest', toId: 'env-fun' };
  T.lend(s, { ...all, personId: x.personId, envelopeId: null, amountCents: 5000, note: 'Owed from before', date: '2026-12-02' });
  T.lend(s, { ...all, personId: x.personId, envelopeId: 'env-savings', kind: 'gift', amountCents: 700, note: 'Birthday flowers' });
  T.addPayment(s, { ...cover, amountCents: 12000, note: 'Cash' });
  T.voidTabEntry(s, T.addPayment(s, { ...cover, amountCents: 100, note: 'A mistake' }).id);
  T.writeOff(s, { ...cover, amountCents: 8000 });
  return { s, id: x.personId };
}
const good = (s) => B.checkState(JSON.parse(JSON.stringify(s)));
const text = (s, id, show) => S.statementText(S.buildStatement(s, id, show, DAY));
const refused = (s, change, message) => {
  const copy = structuredClone(s);
  assert.throws(() => change(copy), (e) => e instanceof B.BudgetError && message.test(e.message));
};
/** Stands in for the browser's drawing, and notes what it was asked to draw. */
const painter = () => {
  const drawn = [];
  return { drawn, width: (line) => [...line].length / 2, picture: (line, bold, size) => { drawn.push(line); return { jpeg: Uint8Array.of(255, 216, 255, 217), pixels: [4, 4], width: size, height: size, below: 2 }; } };
};
const file = (doc, paint = painter()) => Buffer.from(P.makePdf(doc, paint)).toString('latin1');
// How a PDF reader turns the codes back into letters
const SPECIAL = { 0x80: '€', 0x85: '…', 0x91: '‘', 0x92: '’', 0x93: '“', 0x94: '”', 0x95: '•', 0x96: '–', 0x97: '—' };
const decode = (codes) => [...Buffer.from(codes, 'hex')].map((c) => SPECIAL[c] ?? String.fromCharCode(c)).join('');
/** The words drawn on each page. */
const words = (pdf) => [...pdf.matchAll(/stream\n([\s\S]*?)\nendstream/g)].map((m) => [...m[1].matchAll(/<([0-9A-F]*)> Tj/g)].map((w) => decode(w[1])));

test('statement: everything ticked, oldest first, and it adds up', () => {
  const { s, id } = budget();
  assert.equal(text(s, id, ALL), `Statement for Sam
As of Dec 18, 2026
Charges: $350.00
Payments: −$120.00
Write-offs: −$80.00
Sam owes: $150.00

Charges
Owed from before (Dec 2, 2026): $50.00
Car part (Dec 3, 2026 · From Savings): $300.00

Payments
Cash (Dec 18, 2026): $120.00

Write-offs
Written off (Dec 18, 2026): $80.00

This is a record of entries made in a budget app. It is not legal or tax advice.`);
});

test('statement: the envelope is hidden at first, and gifts and deleted entries never show', () => {
  const { s, id } = budget();
  const first = text(s, id, S.showAtFirst());
  assert.doesNotMatch(first, /Savings|Fun|flowers|mistake/);
  assert.match(first, /Car part[\s\S]*Cash[\s\S]*Written off/);
  assert.doesNotMatch(text(s, id, ALL), /Fun|flowers|mistake/); // where payments went is never shown, even with the envelope ticked
});

test('statement: for every mix of ticks, the total is what is owed, the lines add up, and the note is there', () => {
  const { s, id } = budget();
  T.addTerms(s, id, TERMS);
  const keys = Object.keys(ALL);
  const cents = (amount) => Number(amount.replace(/[$,.]/g, '').replace('−', '-'));
  for (let mix = 0; mix < 2 ** keys.length; mix++) {
    const show = Object.fromEntries(keys.map((k, i) => [k, !!(mix & (2 ** i))]));
    const doc = S.buildStatement(s, id, show, DAY);
    const total = doc.parts.findIndex((p) => p.kind === 'total');
    assert.equal(doc.parts[total].right, '$150.00');
    assert.equal(doc.parts.slice(0, total).filter((p) => p.kind === 'row').reduce((sum, p) => sum + cents(p.right), 0), T.owedBy(s, id));
    const all = S.statementText(doc);
    for (const [key, what] of Object.entries({ charges: /Car part/, payments: /Cash/, writeoffs: /Written off/, terms: /\$50 a month[\s\S]*Due by Jun 1, 2027/ })) assert.equal(what.test(all), show[key], key);
    assert.equal(/Savings/.test(all), show.envelope && show.charges);
    assert.equal(/not listed/.test(all), !(show.charges && show.payments && show.writeoffs));
    for (const made of [all, String(statementPreview(s, id, show, DAY)), words(file(doc)).flat().join(' ')]) assert.match(made, /not legal or tax advice/);
  }
});

test('statement: only what exists can be ticked', () => {
  const { s, id } = budget();
  assert.deepEqual(S.choicesFor(s, id), ['charges', 'payments', 'writeoffs', 'envelope']);
  T.addTerms(s, id, TERMS);
  assert.ok(S.choicesFor(s, id).includes('terms'));
  T.voidTerms(s, id);
  assert.ok(!S.choicesFor(s, id).includes('terms'));
  assert.doesNotMatch(text(s, id, ALL), /a month/);
  const { personId } = T.lend(s, { newName: 'Kim', envelopeId: null, amountCents: 100, note: 'Lunch', date: DAY, today: DAY });
  assert.deepEqual(S.choicesFor(s, personId), ['charges']);
  assert.match(text(s, personId, ALL), /Kim owes: \$1\.00/);
});

test('agreed terms: add, edit, undo, delete and bring back, without touching any money', () => {
  const { s, id } = budget();
  const money = JSON.stringify([s.history, s.envelopes, s.tabEntries]);
  const now = () => { const { text: what, date, dueDate, voided } = T.getTerms(s, id); return [what, date, dueDate, voided]; };
  T.addTerms(s, id, { ...TERMS, text: '  Pays back $50 a month\r\nNo rush  ' });
  const first = ['Pays back $50 a month\nNo rush', '2026-12-02', '2027-06-01', undefined];
  assert.deepEqual(now(), first);
  T.editTerms(s, id, { ...TERMS, text: 'Pays when they can', dueDate: null });
  assert.deepEqual(now(), ['Pays when they can', '2026-12-02', null, undefined]);
  T.undoTerms(s, id);
  assert.deepEqual(now(), first);
  T.voidTerms(s, id);
  good(s);
  refused(s, (c) => T.editTerms(c, id, TERMS), /Bring it back first/);
  T.voidTerms(s, id); // deleting twice changes nothing
  T.undoTerms(s, id);
  assert.deepEqual(now(), first);
  assert.equal('voided' in T.getTerms(s, id), false);
  assert.equal(T.getTerms(s, id).edits.length, 4); // every earlier version is kept
  const kept = JSON.stringify(s);
  T.editTerms(s, id, { ...TERMS, text: first[0] }); // saving without a change adds no version
  assert.equal(JSON.stringify(s), kept);
  assert.equal(JSON.stringify([s.history, s.envelopes, s.tabEntries]), money);
  good(s);
  assert.deepEqual(B.readState(JSON.stringify(s)).people, s.people); // backups keep them
  B.resetToEmpty(s, DAY);
  assert.deepEqual(s.people, []);
});

test('agreed terms: mistakes are refused with a clear message', () => {
  const { s, id } = budget();
  const add = (changes) => (c) => T.addTerms(c, id, { ...TERMS, ...changes });
  refused(s, add({ text: ' \n ' }), /Write down/);
  refused(s, add({ date: '' }), /Pick the date/);
  refused(s, add({ date: '2026-12-19' }), /future/);
  refused(s, add({ dueDate: '2026-02-30' }), /valid due date/);
  refused(s, add({ dueDate: '2026-12-01' }), /before the date you agreed/);
  refused(s, (c) => T.undoTerms(c, id), /no longer exists/);
  T.addTerms(s, id, { ...TERMS, dueDate: TERMS.date }); // due the same day is fine
  refused(s, add({}), /agreed terms already/);
  refused(s, (c) => T.undoTerms(c, id), /no earlier version/);
  B.setFeature(s, 'statements', false, DAY);
  for (const change of [(c) => T.editTerms(c, id, TERMS), (c) => T.voidTerms(c, id)]) refused(s, change, /Turn on Statements/);
  good(s);
});

test('saving: damaged agreed terms are refused', () => {
  const { s, id } = budget();
  T.addTerms(s, id, TERMS);
  T.editTerms(s, id, { ...TERMS, text: 'Other' });
  const damages = {
    empty: (p) => { p.terms.text = ' '; }, 'not text': (p) => { p.terms.text = 5; }, 'no date': (p) => { delete p.terms.date; }, 'bad due date': (p) => { p.terms.dueDate = 'soon'; },
    'no due date field': (p) => { delete p.terms.dueDate; }, 'due before agreed': (p) => { p.terms.dueDate = '2026-12-01'; }, gone: (p) => { p.terms = null; },
    'half deleted': (p) => { p.terms.voided = 'yes'; }, 'damaged earlier version': (p) => { p.terms.edits[0].date = 'x'; },
  };
  const quiet = console.error;
  console.error = () => {};
  try {
    for (const [name, damage] of Object.entries(damages)) {
      const c = structuredClone(s);
      damage(T.getPerson(c, id));
      assert.equal(B.balancesHold(s, c), false, name);
      assert.throws(() => B.readState(JSON.stringify(c)), B.BudgetError, name);
    }
  } finally { console.error = quiet; }
});

test('switch: starts off, needs tabs, and keeps agreed terms while off', () => {
  const { s, id } = budget();
  const off = newBudget(DAY, { envelopes: [{ key: 'fun' }] });
  assert.equal(off.settings.features.statements, false);
  B.setFeature(off, 'statements', true, DAY);
  assert.equal(off.settings.features.lending, true);
  B.setFeature(off, 'lending', false, DAY);
  assert.equal(off.settings.features.statements, false);
  T.addTerms(s, id, TERMS);
  assert.match(String(W.personTab(s, id, DAY)), /Make a statement/);
  assert.throws(() => B.setFeature(s, 'lending', false, DAY), /still owes/);
  assert.equal(s.settings.features.statements, true); // a refused switch changes nothing
  B.setFeature(s, 'statements', false, DAY);
  assert.doesNotMatch(String(W.personTab(s, id, DAY)), /statement|a month/i);
  assert.match(String(V.settingsPage(s, 'features', DAY)), /data-feature="statements"/);
  B.setFeature(s, 'statements', true, DAY);
  assert.equal(T.getTerms(s, id).text, TERMS.text);
});

test('screen: says it is not encrypted, and nothing typed can run as code', () => {
  const { s, id } = budget();
  const bad = '<img src=x>"><script>';
  T.renamePerson(s, id, bad);
  assert.match(String(statement(s, id, ALL, DAY)), /not encrypted/);
  T.addTerms(s, id, { ...TERMS, text: bad });
  T.editTerms(s, id, { ...TERMS, text: `${bad}2` });
  const pages = [statement(s, id, ALL, DAY), termsSheet(T.getTerms(s, id), DAY), termsSheet(undefined, DAY)];
  T.voidTerms(s, id);
  pages.push(statement(s, id, ALL, DAY), termsSheet(T.getTerms(s, id), DAY));
  for (const page of pages) assert.doesNotMatch(String(page), /<img|<script|undefined|\[object|NaN|null/);
  const { personId } = T.lend(s, { newName: 'Zoë', kind: 'gift', envelopeId: 'env-savings', amountCents: 100, note: 'Tea', date: DAY, today: DAY });
  assert.match(String(statement(s, personId, ALL, DAY)), /no charges yet/);
  assert.doesNotMatch(String(W.personTab(s, personId, DAY)), /Make a statement/);
});

test('PDF: has every word of the preview, and never the person’s name outside the page itself', () => {
  const { s, id } = budget();
  T.addTerms(s, id, { ...TERMS, text: 'First line\nSecond (with) \\ “quotes”' });
  const doc = S.buildStatement(s, id, ALL, DAY);
  const paint = painter();
  const pdf = file(doc, paint);
  const found = words(pdf).flat().join(' ').replaceAll('–', '−');
  for (const p of doc.parts) for (const part of [p.text, p.left, p.sub, p.right].filter(Boolean)) assert.ok(found.includes(part.replaceAll('\n', ' ')), part);
  assert.deepEqual(paint.drawn, []); // ordinary text needs no pictures
  assert.doesNotMatch(pdf, /\/Info|\/Title|Sam/);
});

test('PDF: the list of where things are in the file is exact', () => {
  const { s, id } = budget();
  T.renamePerson(s, id, 'Sam 🎉');
  const pdf = file(S.buildStatement(s, id, ALL, DAY));
  const table = Number(pdf.match(/startxref\n(\d+)\n%%EOF\n$/)[1]);
  assert.ok(pdf.startsWith('%PDF-1.5') && pdf.slice(table).startsWith('xref\n'));
  const starts = [...pdf.slice(table).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
  assert.equal(starts.length + 1, Number(pdf.match(/\/Size (\d+)/)[1]));
  starts.forEach((at, i) => assert.ok(pdf.slice(at).startsWith(`${i + 1} 0 obj\n`)));
  for (const [, length, body] of pdf.matchAll(/\/Length (\d+)>>\nstream\n([\s\S]*?)\nendstream/g)) assert.equal(body.length, Number(length));
  for (const [, number] of pdf.matchAll(/(\d+) 0 R/g)) assert.ok(number >= 1 && number <= starts.length);
});

test('PDF: letters Helvetica doesn’t have are drawn as pictures, with the real words attached', () => {
  const { s, id } = budget();
  T.renamePerson(s, id, 'Zoë 山田 👩‍👧');
  const paint = painter();
  const pdf = file(S.buildStatement(s, id, ALL, DAY), paint);
  assert.deepEqual(paint.drawn, ['Statement for Zoë 山田 👩‍👧', 'Zoë 山田 👩‍👧 owes']);
  const attached = [...pdf.matchAll(/ActualText <FEFF([0-9A-F]+)>/g)].map((m) => Buffer.from(m[1], 'hex').swap16().toString('utf16le'));
  assert.deepEqual(attached, paint.drawn);
  assert.equal(P.readLine('Zoë’s café – ñ €', false).codes.length, 16);
  assert.equal(P.readLine('Łódź', false), null);
});

test('PDF: a long tab goes over several pages, with everything inside the margins', () => {
  const { s, id } = budget();
  for (let i = 0; i < 90; i++) T.lend(s, { personId: id, envelopeId: null, amountCents: 12345678, note: `Thing ${i} ${'very long words '.repeat(i % 7)}${'x'.repeat(i)}`.slice(0, 120), date: DAY, today: DAY });
  T.addTerms(s, id, { ...TERMS, text: Array.from({ length: 80 }, (_, i) => `Line ${i}`).join('\n') });
  const doc = S.buildStatement(s, id, ALL, DAY);
  const pdf = file(doc);
  const pages = words(pdf).filter((w) => w.length);
  assert.ok(pages.length > 3);
  pages.forEach((page, i) => { assert.ok(page.includes(doc.note)); assert.equal(page.at(-1), `Page ${i + 1} of ${pages.length}`); });
  const all = pages.flat();
  for (let i = 0; i < 90; i++) assert.ok(all.some((w) => w.startsWith(`Thing ${i}`)), i);
  for (let i = 0; i < 80; i++) assert.ok(all.includes(`Line ${i}`));
  for (const [, bold, size, x, y, codes] of pdf.matchAll(/\/F(\d) (\d+) Tf ([\d.-]+) ([\d.-]+) Td <([0-9A-F]*)>/g)) {
    const line = decode(codes);
    const right = Number(x) + P.readLine(line, bold === '2').width * size;
    assert.ok(Number(x) >= 55.9 && right <= 556.1 && Number(y) >= 50 && Number(y) < 750, `${line} ${x} ${y} ${right}`);
  }
});

test('PDF: lines wrap between words, and only words that are too long are broken', () => {
  const measure = (line) => [...line].length;
  assert.deepEqual(P.wrap('one two three', 7, measure), ['one two', 'three']);
  assert.deepEqual(P.wrap('a abcdefghij\n\nb', 4, measure), ['a', 'abcd', 'efgh', 'ij', '', 'b']);
  assert.deepEqual(P.wrap('👩‍👧👩‍👧', 5, measure), ['👩‍👧', '👩‍👧']);
});

test('words: the new files take every word from text.js', () => {
  for (const f of ['statement', 'statement-views', 'pdf']) {
    const code = readFileSync(new URL(`../js/${f}.js`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$|\s\/\/ .*$/gm, '');
    assert.deepEqual([...code.matchAll(/>\s*([A-Za-z][a-z]+[^<>$`()]*)<\//g)].map((m) => m[1]), [], f);
    assert.doesNotMatch(code, /fail\((['"`])/, f);
  }
});
