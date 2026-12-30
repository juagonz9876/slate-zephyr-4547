// Every visible word comes from js/text.js. Two checks look for words that are still somewhere else:
// one reads the code of every file, and one draws the screens with every text marked and looks for words without a mark.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { drawAll } from './screens.mjs';

const root = new URL('../', import.meta.url);
const read = (file) => readFileSync(new URL(file, root), 'utf8');

// ---------- The exceptions, and why ----------

/** Whole files. */
const FILES = {
  'text.js': 'the central file itself',
  'text-es.js': 'the same texts in Spanish',
  'words.js': 'the words for suggested passphrases. They make up a secret, and are not a message',
};
/** Single texts, by file. */
const LEFT = {
  'gate.js': {
    Budget: 'the name a password manager files the passcode under. If it changed, a saved passcode would not be found',
    'Budget backup': 'the same, for the backup password',
  },
  'engine.js': {
    'spending log': 'where an entry came from. It is saved with the entry and never shown',
    'weekly reset': 'the same',
  },
  'app.js': { Tab: 'the name of a key', BroadcastChannel: 'the name of a browser feature', AbortError: 'the name of a browser error' },
  'pdf.js': { Helvetica: 'the name of a font', 'Helvetica-Bold': 'the name of a font' },
  'plans.js': { 'payoff plan': 'where an entry came from. It is saved with the entry and never shown' },
};
/** Words only a developer sees: in the browser's console, or as the short reason in brackets after "That backup is damaged". */
const TECHNICAL = /(?:new Error|console\.(?:warn|error)|\.catch\(\(e\) => console\.warn|\bok|\bneed|\bcheck)\($/;

// ---------- Reading the code ----------

/** Every piece of text in a script: quoted texts, and the parts of templates between the blanks. Comments and patterns are skipped. */
export function pieces(code) {
  const found = [];
  let i = 0;
  const line = () => code.slice(0, i).split('\n').length;
  function quoted(q) {
    const at = i++;
    const start = i;
    while (code[i] !== q) i += code[i] === '\\' ? 2 : 1;
    found.push({ kind: 'text', text: code.slice(start, i++), before: code.slice(Math.max(0, at - 400), at), line: line() });
  }
  function template(html) {
    const at = i++;
    const parts = [''];
    while (code[i] !== '`') {
      if (code[i] === '\\') { parts[parts.length - 1] += code.slice(i, i + 2); i += 2; } else if (code.startsWith('${', i)) { i += 2; script('}'); i += 1; parts.push(''); } else parts[parts.length - 1] += code[i++];
    }
    i += 1;
    found.push({ kind: html ? 'html' : 'text', text: parts.join('\u0000'), before: code.slice(Math.max(0, at - 400), at), line: line() });
  }
  function script(end) {
    let depth = 0;
    while (i < code.length) {
      const c = code[i];
      if (c === end && !depth) return;
      if (code.startsWith('//', i)) { while (i < code.length && code[i] !== '\n') i++; } else if (code.startsWith('/*', i)) i = code.indexOf('*/', i) + 2;
      else if (c === '\'' || c === '"') quoted(c);
      else if (c === '`') template(/(?:^|[^\w$.])h$/.test(code.slice(Math.max(0, i - 2), i)));
      else if (c === '/' && /(?:[(,=:[!&|?{};+]|return|=>)\s*$/.test(code.slice(Math.max(0, i - 12), i))) {
        for (let inSet = false, first = true; first || inSet || code[i] !== '/'; first = false) { if (!first && code[i] === '[') inSet = true; else if (code[i] === ']') inSet = false; i += code[i] === '\\' ? 2 : 1; }
        i += 1;
      } else { if (c === '{') depth++; else if (c === '}') depth--; i += 1; }
    }
  }
  script(null);
  return found;
}

/** The visible words of HTML: what is between tags, and the attributes that are shown or read out loud. */
function wordsIn(html) {
  if (!html.includes('<') && /^\s*(?:(?:checked|selected|disabled|hidden|open)$|[a-z-]+=")/.test(html)) return []; // attributes on their own, to go inside a tag
  const spoken = [...html.matchAll(/\s(?:aria-label|placeholder|title|alt)="([^"]*)"/g)].map((m) => m[1]);
  return [...html.replace(/<(?:"[^"]*"|[^">])*>/g, '\n').split('\n'), ...spoken].flatMap((x) => x.split('\u0000')).map((x) => x.trim()).filter((x) => /\p{L}/u.test(x));
}

/** A quoted text that someone could read: it has a capital letter at the start, or several words. Names used by the code have neither. */
function readable({ text, before }) {
  if (TECHNICAL.test(before.trimEnd()) || /\bok\((?:[^;]*), $/s.test(before.slice(before.lastIndexOf('\n') + 1))) return false;
  if (/(?:ok|need)\([^;]*$/.test(before) && /^[a-z]/.test(text)) return false; // the reasons for damage, over several lines
  const plain = text.replaceAll('\u0000', ' ').trim();
  if (!/\p{L}{2}/u.test(plain)) return false;
  if (/^(?:[#.[@]|\.\/|https?:|--|[a-z]+\/)|=|[{}<>;]|^[A-Z]+[\w-]*\d|^\w*[:(]|px /.test(plain)) return false; // selectors, paths, styles, formats
  return /^[“¿¡(]?\p{Lu}\p{Ll}+/u.test(plain) || /\p{L}{2,}[,.:]? \p{L}{2,}/u.test(plain) || /[\u2019…]/.test(plain);
}

/** Visible words written in a script. */
function loose(file, code) {
  return pieces(code).flatMap((p) => (p.kind === 'html' ? wordsIn(p.text).map((text) => ({ ...p, text })) : readable(p) ? [p] : []))
    .filter(({ text }) => !LEFT[file]?.[text]).map(({ text, line }) => `${file}:${line} ${text.replaceAll('\u0000', '…')}`);
}

test('words: no visible text is written in the code instead of js/text.js', () => {
  const files = readdirSync(new URL('js/', root)).filter((f) => !FILES[f]);
  assert.ok(files.length > 30);
  assert.deepEqual(files.flatMap((f) => loose(f, read(`js/${f}`))), [], 'move it to js/text.js, or add it to the exceptions with the reason');
});

test('words: the check on the code notices each kind of loose text', () => {
  const caught = (code) => loose('made-up.js', code).length;
  for (const code of ["toast('Saved')", "fail('That is not valid.')", 'toast(`${n} left over`)', "ask(title, 'go back now')", 'h`<p>hello</p>`', 'h`<p>${a} and ${b}</p>`', 'h`<input placeholder="Name">`',
    'h`<button aria-label="Move ${n} up">↑</button>`', 'h`<b>${on ? h`<i>yes</i>` : \'\'}</b>`', "const x = { a: 'Dark' }", "new BudgetError('Pick a day.')", 'x = `Undo`']) assert.ok(caught(code) > 0, code);
  for (const code of ["go('settings/envelopes')", "q('.btn.main')", 'h`<p class="muted small">${t.save}</p>`', '// Some words\n/* More words */', "x.replace(/[A-Z]\\w+ it's/g, '')", "throw new Error('The numbers are off')", "ok(a === b, 'payday rule')"]) assert.equal(caught(code), 0, code);
});

test('words: every exception is still needed', () => {
  for (const [file, texts] of Object.entries(LEFT)) for (const [text, why] of Object.entries(texts)) assert.ok(why && read(`js/${file}`).includes(`'${text}'`), text);
  for (const [file, why] of Object.entries(FILES)) assert.ok(why && read(`js/${file}`), file);
});

// ---------- Drawing the screens ----------

/** Puts ⟦ ⟧ around every text in js/text.js, and takes what goes into its blanks out of them again. Runs before any screen is loaded. */
function mark(value) {
  if (typeof value === 'string') return `⟦${value}⟧`;
  if (typeof value === 'function') {
    return (...args) => {
      const out = value(...args.map((x) => (typeof x === 'string' && /[\p{L}\d$⟦]/u.test(x) ? `⟧${x}⟦` : x)));
      return typeof out === 'string' ? `⟦${out}⟧` : out;
    };
  }
  if (Array.isArray(value)) return value.map(mark);
  return value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, k === 'id' || k === 'see' || (k === 'feature' && typeof v === 'string') ? v : mark(v)])) : value; // those are the ids of help topics
}
/** What is left once everything that came from text.js is taken out. */
function unmarked(html) {
  let depth = 0;
  let out = '';
  for (const c of html) { if (c === '⟦') depth++; else if (c === '⟧') depth--; else if (depth <= 0) out += c; }
  assert.equal(depth, 0);
  return out;
}

test('words: on every screen, everything that can be read came from js/text.js', async () => {
  const { TEXT } = await import('../js/text.js');
  // Texts that the code reads rather than shows, and ones that take a key instead of words, stay as they are.
  const { search, notes, interest: { rate } } = TEXT.en;
  const marked = mark(TEXT.en);
  Object.assign(marked, { search, notes });
  marked.interest.rate = (x) => `⟦${rate(x)}⟧`;
  Object.assign(TEXT.en, marked);
  // Color codes are values, and these notes are kept in the data exactly as they were written.
  const saved = new Set(Object.values(notes).map((x) => (typeof x === 'function' ? x('1') : x)));
  let count = 0;
  const seen = new Set();
  const check = (name, screen) => {
    count += 1;
    assert.doesNotMatch(String(screen), /undefined|\[object/, name);
    for (const words of wordsIn(unmarked(String(screen)))) if (!/^#[0-9a-f]{6}$/.test(words) && !saved.has(words.replace(/\d+/, '1'))) seen.add(`${name}: ${words}`);
  };

  await drawAll(check);

  assert.ok(count > 5000, `${count}`);
  assert.deepEqual([...seen], []);
});
