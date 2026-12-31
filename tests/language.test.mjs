// Spanish: the list of texts is complete and uses the agreed words, every screen draws in it, and dates, search and amounts work.
// `speak` runs before any screen is loaded, the same way js/start.js does it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TEXT, speak } from '../js/text.js';
import { ES } from '../js/text-es.js';

const EN = TEXT.en;
speak('es', ES);
const [{ labels }, { drawAll }, B, H, G, W, S, D, M, P, words, V, { newBudget, SUGGESTED }] = await Promise.all(['./labels.mjs', './screens.mjs', '../js/engine.js', '../js/help.js', '../js/gate.js', '../js/welcome.js',
  '../js/search.js', '../js/dates.js', '../js/money.js', '../js/pdf.js', '../js/words.js', '../js/views.js', '../js/seed.js'].map((f) => import(f)));

const root = new URL('../', import.meta.url);
const kind = (x) => (Array.isArray(x) ? 'list' : typeof x);
/** Which of a text's blanks can be seen in it, found by filling each with something recognizable. */
function blanks(make) {
  const filled = Array.from({ length: make.length }, (_, i) => `<${i}>`);
  try {
    const out = make(...filled);
    return typeof out === 'string' ? filled.filter((x) => out.includes(x)).join('') : 'not a sentence';
  } catch { return 'needs something else'; }
}
/** Everything that is different between two lists of texts, apart from the words themselves. */
function gaps(en, es, path = '') {
  if (kind(en) !== kind(es)) return [`${path}: ${kind(en)} and ${kind(es)}`];
  if (kind(en) === 'function') return en.length !== es.length || blanks(en) !== blanks(es) ? [`${path}: other blanks`] : [];
  if (kind(en) === 'string') return !es.trim() ? [`${path}: empty`] : (en !== en.trimStart()) !== (es !== es.trimStart()) ? [`${path}: space at the start`] : [];
  if (!en || typeof en !== 'object') return [];
  return [...new Set([...Object.keys(en), ...Object.keys(es)])].flatMap((k) => (!(k in en) || !(k in es) ? [`${path}.${k}: only in one`] : gaps(en[k], es[k], `${path}.${k}`)));
}
/** Every text with its place. Texts with blanks are filled in, once with 1 and once with 2 for "1 envelope" and "2 envelopes". */
function all(value, path = '') {
  if (typeof value === 'string') return [[path, value]];
  if (typeof value === 'function') {
    return [1, 2, '1'].flatMap((x) => { try { const out = value(...Array.from({ length: value.length }, () => x)); return typeof out === 'string' ? [[path, out]] : []; } catch { return []; } });
  }
  return value && typeof value === 'object' ? Object.entries(value).flatMap(([k, v]) => all(v, `${path}.${k}`)) : [];
}
const shown = all(ES).filter(([path]) => !/^\.help\.groups\.\d+\.1\.\d+\.(id|feature|see)/.test(path));

test('spanish: every text is there, with the same blanks', () => {
  assert.deepEqual(gaps(EN, ES), []);
  // The check notices each kind of mistake.
  assert.equal(gaps({ a: 'x' }, {}).length, 1);
  assert.equal(gaps({ a: ['x', 'y'] }, { a: ['x'] }).length, 1);
  assert.equal(gaps({ a: (n) => `${n} left` }, { a: () => 'nada' }).length, 1);
  assert.equal(gaps({ a: (n, m) => `${n} ${m}` }, { a: (n, m) => `${n}${m && ''}` }).length, 1);
  assert.equal(gaps({ a: 'x' }, { a: ' ' }).length, 1);
  assert.equal(gaps({ a: ' x' }, { a: 'x' }).length, 1);
});

test('spanish: nothing was left in English', () => {
  const same = (en, es, path = '') => (typeof en === 'string' ? (en === es && /\p{L}{2}/u.test(en) ? [path] : []) : en && typeof en === 'object' ? Object.keys(en).flatMap((k) => same(en[k], es[k], `${path}.${k}`)) : []);
  assert.deepEqual(same(EN, ES).filter((p) => !/^\.help\.groups\.\d+\.1\.\d+\.(id|feature|see)/.test(p)),
    ['.language.title', '.language.names.en', '.language.names.es', '.debts.total', '.cash.total', '.search.september', '.paydayPage.total', '.forms.color', '.forms.colorNames.#ff7a6b', '.setup.extras', `.help.groups.${EN.help.groups.length - 1}.0`]);
  const page = readFileSync(new URL('index.html', root), 'utf8');
  assert.ok(page.includes(`>${EN.opening}</p>`) && page.includes(`aria-label="${EN.mainMenu}"`)); // start.js replaces exactly these
});

test('spanish: uses the agreed words', () => {
  const agreed = {
    'homePage.left': 'Disponible para gastar', 'types.purchase': 'Compra', addMoney: 'Agregar dinero', takeMoneyOut: 'Sacar dinero', 'envelopePage.moveToAnother': 'Pasar a otro sobre',
    undo: 'Deshacer', 'inOut.undoAll': 'Deshacer todo', bringBack: 'Recuperar', deleteYes: 'Borrar', save: 'Guardar', saveAnyway: 'Guardar de todos modos', 'inOut.several': 'Varios a la vez',
    'inOut.quickAmounts': 'Cantidades rápidas', 'nav.payday': 'Día de pago', writeOff: 'Dar por perdido', 'debts.forgiven': 'Perdonado', 'securityPage.backup': 'Respaldo', 'lock.passcode': 'Código',
    'envelopeForm.archive': 'Archivar sobre', 'features.payday.0': 'Reglas del día de pago', 'features.cushion.0': 'Colchón de dinero', 'features.payouts.0': 'Pagos recurrentes',
    'features.weekly.0': 'Periodos del presupuesto', 'features.reset.0': 'Dinero sobrante', owedToMe: 'Me deben', 'feature.0': 'Me deben', 'statementFeature.0': 'Estados de cuenta', 'interestFeature.0': 'Intereses',
    'debts.feature.0': 'Lo que debo', 'debts.title': 'Lo que debo', 'plans.feature.0': 'Planes de pago', 'cash.feature.0': 'Efectivo y banco', 'cash.checklistFeature.0': 'Lista del día de pago',
    'cash.totalsFeature.0': 'Dinero total', 'cash.totals': 'Dinero total', 'protect.feature.0': 'Sobres protegidos', 'inOut.feature.0': 'Agregar o sacar dinero', 'nav.home': 'Inicio', 'nav.spending': 'Gastos',
    'nav.settings': 'Ajustes', addPurchase: 'Agregar compra', 'homePage.afford': '¿Me alcanza?', 'homePage.chooseCounts': 'Elegir qué cuenta', 'homePage.chooseEnvelopes': 'Elegir sobres',
    'homePage.quickMoreTitle': 'Más compras rápidas', searchAndHistory: 'Historial y búsqueda', 'homePage.addFirst': 'Agregar tu primer sobre', 'homePage.backupNow': 'Guardar un respaldo ahora',
    'homePage.finish.week': 'Cerrar la semana', 'settings.envelopes.0': 'Sobres y botones', 'settings.features.0': 'Funciones', 'settings.look': 'Apariencia', 'settings.security': 'Seguridad y respaldo',
    'settings.startOver.0': 'Empezar de nuevo', 'help.title': 'Ayuda', 'whatsNew.title': 'Novedades', 'setup.names.savings': 'Ahorros', 'setup.names.spending': 'Para gastar', 'setup.names.business': 'Dinero del negocio',
    'setup.names.bills': 'Recibos', 'setup.names.gas': 'Gasolina', 'setup.names.food': 'Comida', 'setup.names.fun': 'Diversión', 'setup.names.emergency': 'Emergencias', 'setup.names.cushion': 'Colchón de dinero',
  };
  for (const [path, text] of Object.entries(agreed)) assert.equal(path.split('.').reduce((v, k) => v?.[k], ES), text, path);
  assert.equal(ES.homePage.decide('$20.00'), 'Decidir qué hacer con $20.00');
  assert.deepEqual([ES.homePage.others, ES.homePage.spent, ES.homePage.nextPayday, ES.homePage.day(4, 7, 'dom, 3 ene'), ES.homePage.lastDay(7)], ['Deudas y totales', 'Gastado hasta ahora', 'Próximo día de pago', 'Día 4 de 7, hasta el dom, 3 ene', 'Día 7 de 7, hasta hoy']);
  assert.equal(ES.cash.goFinish('$80.00'), 'Abrir la lista: faltan $80.00 por sacar');
  assert.match(ES.envelopeForm.target, /^Meta\b/);
  assert.equal(ES.plans.deadline.includes('fecha límite'), true);
  const rejected = /te queda para gastar|\brestaur|\belimin|\bsueldo|copia de seguridad|\bclaves?\b|fondo de emergencia|pagos de cada mes|todo mi dinero|\bconfiguraci|\bcuentas\b(?!,)/i;
  assert.deepEqual(shown.filter(([, text]) => rejected.test(text)), []);
  assert.deepEqual(shown.filter(([, text]) => /^Debo$/.test(text)), []);
});

test('spanish: speaks to one person as "tú", and "sobre" is always an envelope', () => {
  const formal = /\b(?:usted|ustedes|vos|vosotros|os|su contraseña|su teléfono|su presupuesto|escriba|elija|presione|pulse|agregue|revise|ingrese|haga|puede usted|desea|tenés|querés|elegí|tocá)\b|(?:^|[.:;] )(?:Toque|Abra|Guarde)\b/i;
  // "Toque" and "abra" also have ordinary uses, such as "con un toque", so those are only looked for at the start of a sentence.
  assert.deepEqual(shown.filter(([, text]) => formal.test(text)), []);
  assert.deepEqual(shown.filter(([, text]) => /(?<!\b(?:un|otro|el|tu|este|ese|cada|del|al|mi|cualquier) )\bsobre (?:el|la|los|las|cómo|qué|esto|eso|tu|tus|lo|un|una|cada|todo)\b/i.test(text)), []);
  assert.match('Toque Guardar', formal);
});

test('spanish: opening and closing marks match, and the spelling of dates and money is as agreed', () => {
  for (const [path, text] of shown) {
    for (const [open, close] of ['¿?', '¡!', '“”']) if (path !== '.help.searchHint') assert.equal(text.split(open).length, text.split(close).length, `${path}: ${text}`);
    assert.doesNotMatch(text, / {2}|\s[,.;]/, path);
  }
  assert.equal(D.showDate('2026-12-18', '2026-12-27'), 'vie, 18 dic');
  assert.equal(D.showDate('2025-12-18', '2026-12-27'), 'jue, 18 dic 2025');
  assert.deepEqual([D.showDate('2026-12-27', '2026-12-27'), D.showDate('2026-12-26', '2026-12-27')], ['Hoy', 'Ayer']);
  assert.equal(D.fullDate('2026-12-18'), '18 dic 2026');
  assert.equal(ES.dates.range('13 dic', '19 dic'), 'del 13 dic al 19 dic');
  assert.equal(D.describeSchedule({ frequency: 'semimonthly', days: [15, 1] }), 'los días 1 y 15 de cada mes');
  assert.equal(D.describeSchedule({ frequency: 'monthly', days: [31] }), 'el día 31 de cada mes');
  assert.equal(D.describeSchedule({ frequency: 'weekly', weekday: 5 }), 'cada viernes');
  assert.deepEqual(['2026-12-18', '2026-12-19'].map((anchor) => D.describeSchedule({ frequency: 'biweekly', anchor })), ['cada dos viernes', 'cada dos sábados']);
});

test('spanish: an amount that could mean thousands is refused, and everything else reads as in English', () => {
  for (const [text, cents] of [['12.50', 1250], ['12,50', 1250], ['1,234.50', 123450], ['1,234', 123400], ['$5', 500], ['.5', 50], ['1.2', 120]]) assert.equal(M.parseMoney(text), cents, text);
  for (const text of ['1.234', '12.500', '1.234,50', '1.234.567']) assert.equal(M.parseMoney(text), null, text);
  assert.match(ES.refused.amountLike, /1,234\.50/);
  assert.equal(M.formatMoney(123450), '$1,234.50');
});

test('spanish: search reads dates with the day first, and words with or without accents', () => {
  const s = newBudget('2026-12-01', { envelopes: [{ key: 'savings' }, { key: 'food' }] });
  const [one, food] = B.activeEnvelopes(s);
  const today = '2026-12-27';
  const add = (note, date, env = food) => B.deposit(s, { envelopeId: env.id, amountCents: 1250, date, today, note });
  add('café', '2026-12-18'); add('pan', '2026-12-05'); add('leche', '2026-05-12', one);
  const find = (search) => S.findEntries(s, { search }, today).map((x) => x.note).sort().join();
  for (const text of ['18 dic', '18 DIC', '18 de diciembre', '18 de diciembre de 2026', '18 dic 2026', 'dic 18', '18/12', '18/12/2026', '2026-12-18', 'cafe', 'Café', 'viernes']) assert.equal(find(text), 'café', text);
  assert.equal(find('5/12'), 'pan');
  assert.equal(find('12/5'), 'leche');
  assert.equal(find('18 de diciembre de 2025'), '');
  assert.equal(find('comida 12.50'), 'café,pan');
  assert.equal(find('miercoles'), '');
  assert.equal(find('sabado'), 'pan');
});

test('spanish: the PDF writes its letters as text', () => {
  for (const bold of [false, true]) assert.ok(P.readLine('¿Cuánto debe? ¡Año, pingüino, acción, línea! $1,234.50 “sí”', bold));
});

test('spanish: suggested passphrases are easy to type on any keyboard', () => {
  assert.ok(words.SPANISH_WORDS.length >= words.WORDS.length && new Set(words.SPANISH_WORDS).size === words.SPANISH_WORDS.length);
  assert.ok(words.SPANISH_WORDS.every((w) => /^[a-z]{3,10}$/.test(w)));
  // A word that is really written with an accent would lock out whoever types it correctly later.
  const plain = (w) => w.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const accented = new Set((JSON.stringify(ES, (k, v) => typeof v === 'function' ? String(v) : v).toLowerCase().match(/\p{L}+/gu)).filter((w) => plain(w) !== w).map(plain));
  assert.deepEqual(words.SPANISH_WORDS.filter((w) => accented.has(w) || (/[aeiou]n$/.test(w) && !['imagen', 'polen'].includes(w))), []);
  assert.ok(words.suggestPassphrase().split(' ').every((w) => words.SPANISH_WORDS.includes(w)));
  assert.ok(words.suggestPassphrase(4, words.WORDS).split(' ').every((w) => words.WORDS.includes(w)));
});

test('spanish: the welcome is as short as in English, and the help names real buttons', () => {
  assert.equal(W.STEPS, 4);
  for (const [i, [title, body]] of ES.welcome.screens.entries()) assert.ok(title.length <= 30 && body.length <= (i === W.STEPS - 1 ? 235 : 190), title); // the last one also says “tal cual”
  const page = String(W.welcomeScreen(ES.welcome.extrasOn));
  const lines = [...page.matchAll(/<li><strong>(.*?)<\/strong><span>(.*?)<\/span>/g)].map((m) => m[2]);
  for (const line of lines.slice(0, -1)) assert.ok(line.length <= 42, line);
  for (const [name] of Object.values(G.FEATURES)) assert.ok(page.includes(name), name);
  assert.ok(ES.welcome.screens[0][1].includes(SUGGESTED.spending.name) && ES.welcome.screens[1][1].includes(ES.homePage.left));
  const real = labels();
  const linesOf = (x) => [x.about, x.on, ...(x.steps ?? []), ...(x.notes ?? [])].filter(Boolean);
  const missing = H.topics.flatMap((x) => linesOf(x).flatMap((l) => l.split('**').filter((_, i) => i % 2)).filter((name) => !real.has(name)).map((name) => `${x.id}: ${name}`));
  assert.deepEqual(missing, []);
  for (const x of H.topics) for (const line of linesOf(x)) { assert.ok(line.length <= 200, line); assert.match(line, /^[¿*\p{Lu}].*[.?!*]$/u, line); }
  const ids = (search) => H.findTopics(search).map((x) => x.id);
  assert.ok(ids('préstamo').includes('lending') && ids('RENTA').includes('bill') && ids('olvidé').includes('lock') && ids('inglés').includes('language'));
});

test('spanish: no English is left on any screen', async () => {
  const english = /\b(?:the|your|you|and|with|from|this|that|money|envelopes?|purchases?|save|cancel|back|next|settings|payday|spending|balance|amount|date|note|today|yesterday|delete|week|month|owe[sd]?|paid|left|add|take|choose|passcode|backup|jan|apr|aug|dec|mon|tue|wed|thu|fri|sat|sun)\b/i;
  const found = new Set();
  let count = 0;
  await drawAll((name, screen) => {
    count += 1;
    const html = String(screen);
    assert.doesNotMatch(html, /undefined|\[object|NaN/, name);
    const spoken = [...html.matchAll(/\s(?:aria-label|placeholder|title|alt)="([^"]*)"/g)].map((m) => m[1]);
    for (const text of [...html.replace(/<(?:"[^"]*"|[^">])*>/g, '\n').split('\n'), ...spoken]) if (english.test(text) && !text.includes('password')) found.add(`${name}: ${text.trim()}`);
  });
  assert.ok(count > 5000);
  // Notes the app wrote in English before the switch stay as they were saved.
  const saved = new Set(['Weekly leftover', 'Payday', 'Payday rest', EN.notes.paydayAsked, EN.notes.paydayRest]);
  // The one line that gives the English names of the iPhone's own buttons, for an iPhone set to English.
  const buttons = 'Si tu iPhone está en inglés, busca “Share”, “Add to Home Screen”, “Edit Actions”, “Open as Web App” y “Add”.';
  assert.equal([...found].filter((x) => x.endsWith(`: ${buttons}`)).length, 1);
  assert.deepEqual([...found].filter((x) => !x.endsWith(`: ${buttons}`) && ![...saved].some((n) => x.includes(n))), []);
});

test('spanish: the language is a choice in Settings and a small link before setup, never automatic', () => {
  const page = String(V.settingsPage(newBudget('2026-12-01', { envelopes: [{ key: 'food' }] }), 'language', '2026-12-27'));
  assert.match(page, /data-to="en" aria-pressed="false">English</);
  assert.match(page, /data-to="es" aria-pressed="true">Español</);
  for (const screen of [W.welcomeScreen(0), G.welcome()]) assert.match(String(screen), /lang="en" data-act="language" data-to="en">English</);
  for (const screen of [W.welcomeScreen(0, { replay: true }), W.welcomeScreen(1), G.welcome(true)]) assert.doesNotMatch(String(screen), /data-act="language"/);
  for (const file of ['start', 'app', 'text', 'text-es', 'store']) assert.doesNotMatch(readFileSync(new URL(`js/${file}.js`, root), 'utf8'), /navigator\.languages?|Intl\.\w*Locale|toLocale/);
});

test('spanish: a budget made in Spanish has the suggested names, and opens', () => {
  const s = newBudget('2026-12-01', { envelopes: [{ key: 'savings' }, { key: 'food' }] });
  assert.equal(s.envelopes.map((e) => e.name).join(), 'Ahorros,Comida');
  assert.deepEqual(Object.keys(B.openSaved(JSON.stringify(s))).sort(), Object.keys(s).sort());
  assert.ok(B.balancesHold(s, s));
});
