import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as B from '../js/engine.js';
import * as G from '../js/gate.js';
import { findTopics, help, helpResults, homeScreen, topics } from '../js/help.js';
import { TEXT } from '../js/text.js';
import { ES } from '../js/text-es.js';
import { labels } from './labels.mjs';
import { releases } from '../tools/releases.mjs';

const { groups } = TEXT.en.help;
const lists = groups.flatMap(([, list]) => list);
const code = (f) => readFileSync(new URL(`../js/${f}.js`, import.meta.url), 'utf8');
const linesOf = (x) => [x.about, x.on, ...(x.steps ?? []), ...(x.notes ?? [])].filter(Boolean);
const marked = (text) => text.split('**').filter((_, i) => i % 2);

/** What is wrong between the topics and the app's own list of features. */
function problems(list, features) {
  const tied = list.filter((x) => 'feature' in x).map((x) => x.feature);
  return [...Object.keys(features).filter((id) => !tied.includes(id)).map((id) => `no topic for ${id}`),
    ...tied.filter((id) => !(id in features)).map((id) => `no such feature: ${id}`),
    ...tied.filter((id, i) => tied.indexOf(id) !== i).map((id) => `two topics for ${id}`)];
}

test('help: every feature has one topic, and no topic is about a feature that doesn’t exist', () => {
  assert.deepEqual(problems(lists, G.FEATURES), [], 'add or remove the topic in help.groups in js/text.js');
  // The check itself notices each mistake.
  assert.deepEqual(problems(lists.filter((x) => x.feature !== 'protect'), G.FEATURES), ['no topic for protect']);
  assert.deepEqual(problems([...lists, { feature: 'made-up' }], G.FEATURES), ['no such feature: made-up']);
  // Every switch a budget can have is a feature, and the titles are the features' own names.
  for (const id of Object.keys(releases.at(-1).state.settings.features)) assert.ok(id in G.FEATURES, id);
  for (const x of topics.filter((y) => y.feature)) assert.equal(x.title, G.FEATURES[x.feature][0]);
});

test('help: 33 topics, each complete and short', () => {
  assert.equal(topics.length, 33);
  assert.equal(new Set(topics.map((x) => x.id)).size, 33);
  for (const x of topics) {
    assert.ok(x.title && x.words, x.id);
    if (['whats-new', 'legal'].includes(x.id)) continue;
    assert.ok(x.steps.length >= 2 && x.steps.length <= 6, x.id);
    for (const line of linesOf(x)) {
      assert.ok(line.length <= 200, `${x.id}: ${line}`);
      assert.match(line, /^[^a-z\s].*[.?!*]$/, `${x.id}: ${line}`);
      assert.equal(line.split('**').length % 2, 1, `${x.id}: a name is not closed in "${line}"`);
    }
  }
});

test('help: every button, field and page it names is really in the app', () => {
  const real = labels();
  const missing = (list) => list.flatMap((x) => linesOf(x).flatMap(marked).filter((name) => !real.has(name)).map((name) => `${x.id}: ${name}`));
  assert.deepEqual(missing(topics), []);
  assert.deepEqual(missing([{ id: 'made', steps: ['Tap **Made up button**.'] }]), ['made: Made up button']);
  for (const name of marked(TEXT.en.help.turnOnHow('x')).slice(0, -1)) assert.ok(real.has(name), name);
});

test('help: the list, the search and a topic page', () => {
  const all = String(help(undefined, ''));
  assert.equal(all.match(/data-to="(help|settings)\/[a-z-]+"/g).length, 33);
  for (const [group] of groups) assert.ok(all.includes(`<h2>${group}</h2>`), group);
  assert.match(all, /data-to="settings\/whats-new"/);
  const ids = (search) => findTopics(search).map((x) => x.id);
  assert.ok(ids('loan').includes('lending') && ids('RENT').includes('bill') && ids('forgot').includes('lock'));
  assert.ok(!ids('rent').includes('lock')); // not the end of "current"
  assert.doesNotMatch(String(helpResults('')), /<\/ul>,/); // nothing between the groups
  assert.deepEqual(ids('  '), topics.map((x) => x.id));
  assert.ok(ids('I’ll set').length && ids("I'll set").length === ids('I’ll set').length); // either apostrophe
  assert.match(String(helpResults('qqqq')), /Nothing matches/);
  assert.doesNotMatch(String(help(undefined, '"><img src=x>')), /<img/);
  for (const x of topics.filter((y) => y.steps)) {
    const page = String(help(x.id, ''));
    assert.ok(page.includes(`<h1>${x.title}</h1>`) && !page.includes('**') && page.includes('<span aria-hidden="true">‹ </span>Help'), x.id);
    assert.equal(page.includes('Turn it on'), !!x.feature, x.id);
  }
  assert.equal(String(help('nothing', '')), all);
  assert.match(String(help('money', '')), /data-to="help\/in-out"/); // the link between the two
  for (const x of lists) for (const id of x.see ?? []) assert.ok(topics.some((y) => y.id === id), id);
});

test('help: Legal and privacy is the last topic, says every point in both languages, and has nothing to accept', () => {
  const [en, es] = [groups, ES.help.groups].map((list) => list.at(-1)[1][0]);
  assert.deepEqual([en.id, es.id, topics.at(-1).id], ['legal', 'legal', 'legal']);
  assert.deepEqual(en.sections.map(([, lines]) => lines.length), es.sections.map(([, lines]) => lines.length));
  for (const x of [en, es]) for (const line of x.sections.flatMap(([, lines]) => lines)) { assert.ok(line.length <= 200, line); assert.match(line, /^[A-Z].*\.$/); assert.doesNotMatch(line, /\*\*/); }
  for (const fact of [/“as is”, with no warranty/, /not responsible/, /financial, legal or tax advice/, /No accounts, ads or trackers/, /GitHub records each visitor’s IP address/, /browser may erase/, /no permission to copy/]) assert.match(en.sections.flat(2).join(' '), fact);
  for (const fact of [/“tal cual”, sin garantías/, /no responde por pérdidas/, /asesoría financiera, legal ni de impuestos/, /Sin cuentas, anuncios ni rastreadores/, /GitHub registra la dirección IP/, /navegador puede borrarlo/, /no da permiso para copiarla/]) assert.match(es.sections.flat(2).join(' '), fact);
  const page = String(help('legal', ''));
  for (const text of [en.title, ...en.sections.flat(2)]) assert.ok(page.includes(text), text);
  assert.deepEqual([...page.matchAll(/data-act="([^"]+)" data-to="([^"]+)"/g)].map((m) => m.slice(1)), [['go', 'help']]); // only the way back
  assert.doesNotMatch(page, /<input|<form|<ol/);
  for (const word of ['privacy', 'warranty', 'as is', 'license', 'github', 'tax advice']) assert.ok(findTopics(word).some((x) => x.id === 'legal'), word);
  const license = readFileSync(new URL('../LICENSE', import.meta.url), 'utf8');
  assert.match(license, /^Copyright, the author of this app\. All rights reserved\./);
  assert.match(license, /"as is", without warranty/);
});

test('help: the monthly bill topic says what happens on the day', () => {
  const text = linesOf(topics.find((x) => x.id === 'bill')).join(' ');
  for (const fact of [/Reaching the target resets nothing/, /only limits what Payday adds/, /the next time you open the app, even if that is days later/, /doesn’t pay the bill/, /\$300 still comes out/, /-\$75, and the app tells you it was short/]) assert.match(text, fact);
  // The same numbers in the app's own rules.
  const day = '2026-12-20';
  const s = structuredClone(B.openSaved(JSON.stringify(releases.at(-1).state)));
  s.scheduledPayouts = [];
  B.setFeature(s, 'payouts', true, day);
  B.saveEnvelope(s, null, { name: 'Rent', color: '#123456', icon: '🏠', targetCents: 30000, countsTowardSpendable: false, withdrawalNeeds: null, rule: { type: 'fixed', amountCents: 7500, capAtTarget: true, overflowToId: null } });
  const rent = s.envelopes.at(-1);
  B.savePayout(s, null, { name: 'Rent', amountCents: 30000, dayOfMonth: 1, envelopeId: rent.id }, day);
  B.deposit(s, { envelopeId: rent.id, amountCents: 22500, date: day, today: day });
  assert.equal(B.runScheduledPayouts(s, '2026-12-31').length, 0);
  const [paid] = B.runScheduledPayouts(s, '2027-01-05');
  assert.deepEqual([paid.date, paid.shortfallCents, rent.balanceCents], ['2027-01-01', 7500, -7500]);
  B.deposit(s, { envelopeId: rent.id, amountCents: 37500, date: '2027-01-05', today: '2027-01-05' });
  const adds = B.previewPayday(s, { payCents: 100000, date: '2027-01-08' }).lines.filter((l) => l.envelopeId === rent.id);
  assert.deepEqual([adds.length, rent.balanceCents], [0, 30000]); // full, so Payday adds nothing and nothing resets
});

test('help: the Home Screen steps name the iPhone’s buttons as Apple’s guides do, in both languages', () => {
  const [en, es] = [groups, ES.help.groups].map((list) => list[0][1][2]);
  assert.deepEqual([en.id, es.id, en.steps.length, es.steps.length, en.notes.length, es.notes.length], ['home-screen', 'home-screen', 6, 6, 6, 6]);
  const quoted = (list) => list.flatMap((line) => [...line.matchAll(/“([^”]+)”/g)].map((m) => m[1]));
  assert.deepEqual(quoted(en.steps), ['Share', 'Add to Home Screen', 'Edit Actions', 'Open as Web App', 'Add']);
  assert.deepEqual(quoted(es.steps), ['Compartir', 'Agregar a Inicio', 'Editar acciones', 'Abrir como app web', 'Agregar']);
  assert.deepEqual(quoted(es.notes), quoted(en.steps)); // for an iPhone set to English
  assert.ok(en.notes.includes('The icon appears only on the device where you add it.') && es.notes.includes('El ícono aparece solo en el teléfono donde lo agregas.'));
});

test('help: the link on the lock choice opens the same steps, and only the lock choice before setup can have it', () => {
  const page = String(help('home-screen', ''));
  assert.equal(homeScreen.title, 'Put the app on your Home Screen');
  assert.ok(page.includes(String(homeScreen.body)) && page.includes(`<h1>${homeScreen.title}</h1>`));
  assert.match(String(G.welcome(false, homeScreen.title)), /data-act="home-screen">Put the app on your Home Screen<\/button><button [^>]*data-act="language"/);
  for (const screen of [G.welcome(), G.welcome(true), G.welcome(true, homeScreen.title), G.setup(false, '2026-12-27')]) assert.doesNotMatch(String(screen), /data-act="home-screen"/);
  const app = code('app');
  assert.equal(app.match(/G\.welcome\(false/g).length, 1);
  assert.match(app, /navigator\.standalone === false \? homeScreen\.title : ''/); // never opened from its icon, and never another kind of device
});

test('help: its words are only in text.js, it saves nothing and asks for nothing', () => {
  const source = code('help').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
  assert.deepEqual([...source.matchAll(/>\s*([A-Za-z][a-z]+[^<>$`()]*)<\//g)].map((m) => m[1]), []);
  assert.doesNotMatch(source, /engine|store|fetch|commit|indexedDB|localStorage/);
});
