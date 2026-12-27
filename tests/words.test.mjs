// Every visible word comes from js/text.js. Two checks look for words that are still somewhere else:
// one reads the code of every file, and one draws the screens with every text marked and looks for words without a mark.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (file) => readFileSync(new URL(file, root), 'utf8');

// ---------- The exceptions, and why ----------

/** Whole files. */
const FILES = {
  'text.js': 'the central file itself',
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
  'app.js': { BroadcastChannel: 'the name of a browser feature', AbortError: 'the name of a browser error' },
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
  const [B, V, G, TV, DV, PV, CV, IV, SV, H, W, IO, { COLORS, ICONS }, { releases }] = await Promise.all(['../js/engine.js', '../js/views.js', '../js/gate.js', '../js/tab-views.js', '../js/debt-views.js', '../js/plan-views.js',
    '../js/cash-views.js', '../js/interest-views.js', '../js/statement-views.js', '../js/help.js', '../js/welcome.js', '../js/in-out.js', '../js/seed.js', '../tools/releases.mjs'].map((f) => import(f)));

  const day = '2027-01-08';
  const all = ['payday', 'payouts', 'weekly', 'cushion', 'reset', 'lending', 'statements', 'interest', 'owing', 'payoff', 'cash', 'checklist', 'totals', 'protect', 'inout'];
  // Everything typed by a person becomes numbers, so any letter left on a screen was written by the app.
  let n = 0;
  const blank = (s) => {
    const names = [...s.envelopes, ...s.categories, ...s.people, ...s.debts, ...s.plans, ...s.quickAdds, ...s.scheduledPayouts];
    names.forEach((x) => { x.name = `${++n}`; });
    [...s.history, ...s.tabEntries, ...s.debts, ...s.plans, ...s.quickAdds].forEach((x) => { if (x.note) x.note = `${++n}`; x.edits?.forEach((e) => { if (e.note) e.note = `${++n}`; if (e.name) e.name = `${++n}`; }); });
    s.people.forEach((p) => { if (p.terms) { p.terms.text = `${++n}`; p.terms.edits?.forEach((e) => { e.text = `${++n}`; }); } });
    s.debts.concat(s.plans).forEach((d) => d.entries.forEach((e) => { if (e.note) e.note = `${++n}`; }));
    return s;
  };
  // Color codes are values, and these notes are kept in the data exactly as they were written.
  const saved = new Set(Object.values(notes).map((x) => (typeof x === 'function' ? x('1') : x)));
  let count = 0;
  const seen = new Set();
  const check = (name, screen) => {
    count += 1;
    assert.doesNotMatch(String(screen), /undefined|\[object/, name);
    for (const words of wordsIn(unmarked(String(screen)))) if (!/^#[0-9a-f]{6}$/.test(words) && !saved.has(words.replace(/\d+/, '1'))) seen.add(`${name}: ${words}`);
  };

  for (const { state: old, version } of releases) {
    for (const mode of ['as saved', 'all on', 'all off', 'monthly']) {
      const s = blank(B.openSaved(JSON.stringify(old)));
      if (mode === 'all on' || mode === 'monthly') all.forEach((f) => { if (!B.hasFeature(s, f)) B.setFeature(s, f, true, day); });
      if (mode === 'all off') Object.keys(s.settings.features).forEach((f) => { s.settings.features[f] = false; });
      if (mode === 'monthly') s.settings.paySchedule = { frequency: 'monthly', days: [31] };
      const label = `${version}, ${mode}`;
      const filter = { search: '', period: B.budgetPeriod(s, day).start, categoryId: '', envelopeId: '', historySearch: '', historyEnvelopeId: '', historyFrom: '', historyTo: '' };
      const none = { ...filter, search: 'zzz', historySearch: 'zzz' };
      const pay = { payCents: 90000, date: day, askCents: {}, shortIds: [] };
      const form = { step: 'amount', payText: '', askText: {}, ...pay };
      check(`${label}, bar`, V.tabBar(s, 'home'));
      check(`${label}, home`, V.home(s, day));
      for (const lastBackupAt of [null, '2026-12-30']) for (const passcodeChanged of [false, true]) check(`${label}, home, backup`, V.home({ ...s, isSample: false, settings: { ...s.settings, lastBackupAt, passcodeChanged, backupEvery: 7 } }, day));
      check(`${label}, home, sample`, V.home({ ...s, isSample: true }, day));
      check(`${label}, home, empty`, V.home({ ...s, envelopes: [], history: [], tabEntries: [], debts: [], plans: [], quickAdds: [], scheduledPayouts: [], cash: { start: 'bank', moves: [], checklists: [] }, settings: { ...s.settings, spendingEnvelopeId: null } }, day));
      for (const f of [filter, none, { ...none, historyFrom: '2027-01-02', historyTo: '2027-01-01' }]) { check(`${label}, spending`, V.spending(s, f, day)); check(`${label}, history`, V.history(s, f, day, 5)); }
      check(`${label}, settings`, V.settings(s, day, '1.0.0'));
      for (const id of ['envelopes', 'features', 'security', 'start-over', 'whats-new']) for (const level of ['strong', 'short', 'none']) check(`${label}, ${id}`, V.settingsPage(s, id, day, level));
      for (const photo of [true, false]) { s.settings.appearance.photo = photo; check(`${label}, look`, V.appearance(s, false, false)); }
      for (const reset of [{ to: 'ask', mode: 'fixed', amountCents: 500 }, { to: 'leave', mode: 'all', amountCents: 0 }]) check(`${label}, leftovers`, V.settingsPage({ ...s, settings: { ...s.settings, reset: { ...s.settings.reset, ...reset } } }, 'features', day));
      check(`${label}, payday`, V.payday(s, form, null, day));
      for (const payCents of [100, 90000]) {
        const plan = B.previewPayday(s, { ...pay, payCents });
        for (const step of ['ask', 'short', 'preview']) check(`${label}, payday ${step}`, V.payday(s, { ...form, payCents, step, duplicate: true }, plan, day));
      }
      for (const e of s.envelopes) {
        check(`${label}, envelope`, V.envelope(s, e.id, day, 2));
        check(`${label}, envelope form`, V.envelopeSheet(s, e, COLORS, ICONS));
        for (const cents of [null, 1, 99_999_900]) check(`${label}, afford`, V.affordResult(s, e.id, cents));
        for (const dir of ['in', 'out']) check(`${label}, move`, V.moveSheet(s, e, dir, day));
        const draft = structuredClone(s);
        draft.envelopes.find((x) => x.id === e.id).balanceCents = -100;
        check(`${label}, below zero`, V.home(draft, day));
        const warning = V.warningFor(s, draft);
        if (warning) check(`${label}, warning`, `<p>${warning.title}</p><p>${warning.message}</p>`);
      }
      for (const entry of s.history) check(`${label}, ${entry.type}`, V.entrySheet(s, entry, day));
      const pending = { period: B.budgetPeriod(s, day), leftoverCents: 900, suggestedCents: 500, latePayCents: 100 };
      const [one, two] = B.activeEnvelopes(s).map((e) => e.id);
      for (const [fromId, toId] of [[null, null], [one, null], [one, two]]) check(`${label}, leftover`, V.leftoverSheet({ ...s, settings: { ...s.settings, spendingEnvelopeId: fromId } }, { ...pending, fromId, toId }));
      for (const sheet of [V.purchaseSheet(s, day), V.transferSheet(s, one, day), V.quickSheet(s, {}), V.quickMoreSheet(s), V.leftSheet(s), V.affordSheet(s), V.categorySheet({ name: '1', color: COLORS[0] }, COLORS), V.categorySheet(s.categories[0], COLORS),
        V.payoutSheet(s, { name: '1', dayOfMonth: 1 }), V.scheduleSheet(s, day), V.resetSheet(s), IO.onePage(s, IO.newDraft(), day), IO.severalPage(s, IO.newDraft('out'), day)]) check(`${label}, form`, sheet);
      if (mode === 'all on') {
        for (const x of [TV.owedToMe(s, day), DV.iOwe(s, day), PV.planList(s, day), CV.totalPage(s, day), CV.startSheet(), CV.eachSheet(s), DV.debtSheet(s, null, day), PV.planSheet(null, day), TV.lendSheet(s, {}, day)]) check(`${label}, newer screens`, x);
        for (const p of s.people) for (const x of [TV.personTab(s, p.id, day), IV.interestScreen(s, p.id, day), SV.statement(s, p.id, {}, day)]) check(`${label}, person`, x);
        for (const d of s.debts) check(`${label}, debt`, DV.debtPage(s, d.id, day));
        for (const p of s.plans) check(`${label}, plan`, PV.planPage(s, p.id, day));
      }
    }
  }
  for (const restart of [true, false]) { check('setup', G.setup(restart, day)); check('first backup', G.firstBackup(restart)); check('lock choice', G.welcome(restart)); check('problem', G.updateFailed('1', restart)); }
  for (const level of ['strong', 'short', 'none', 'backup', undefined]) { check('locked', G.locked(level)); check('backup login', G.backupLogin(level)); check('lock fields', G.lockFields(level, true, G.currentPasscode(level))); }
  for (const value of ['now', 'old', 5, 60, 1440]) check('lock again after', G.lockAfterField(value, ''));
  for (const x of [G.elsewhere(), G.blocked(), G.backupPasswordFields, G.ownSheet(1), H.help(undefined, ''), ...H.topics.map((x) => H.help(x.id, '')), ...[0, 1, 2, 3].map((i) => W.welcomeScreen(i))]) check('other', x);

  assert.ok(count > 5000, `${count}`);
  assert.deepEqual([...seen], []);
});
