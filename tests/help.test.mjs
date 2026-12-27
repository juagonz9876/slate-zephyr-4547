import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as B from '../js/engine.js';
import * as V from '../js/views.js';
import * as G from '../js/gate.js';
import * as TV from '../js/tab-views.js';
import * as DV from '../js/debt-views.js';
import * as PV from '../js/plan-views.js';
import * as CV from '../js/cash-views.js';
import { interestScreen, rateSheet } from '../js/interest-views.js';
import { statement, termsSheet } from '../js/statement-views.js';
import { findTopics, help, helpResults, topics } from '../js/help.js';
import * as IO from '../js/in-out.js';
import { COLORS, ICONS, PRESETS } from '../js/seed.js';
import { TEXT } from '../js/text.js';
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

test('help: 31 topics, each complete and short', () => {
  assert.equal(topics.length, 31);
  assert.equal(new Set(topics.map((x) => x.id)).size, 31);
  for (const x of topics) {
    assert.ok(x.title && x.words, x.id);
    if (x.id === 'whats-new') continue;
    assert.ok(x.steps.length >= 2 && x.steps.length <= 6, x.id);
    for (const line of linesOf(x)) {
      assert.ok(line.length <= 200, `${x.id}: ${line}`);
      assert.match(line, /^[^a-z\s].*[.?!*]$/, `${x.id}: ${line}`);
      assert.equal(line.split('**').length % 2, 1, `${x.id}: a name is not closed in "${line}"`);
    }
  }
});

/** Every name the app can show on a button, field, choice or page, from its real screens and forms with everything turned on. */
function labels() {
  const { state } = releases.findLast((r) => r.state.settings.features.protect);
  const s = B.openSaved(JSON.stringify(state));
  const day = '2027-01-08';
  for (const id of ['payday', 'payouts', 'weekly', 'cushion', 'reset', 'lending', 'statements', 'interest', 'owing', 'payoff', 'cash', 'checklist', 'totals', 'protect', 'inout']) if (!B.hasFeature(s, id)) B.setFeature(s, id, true, day);
  const noPayday = structuredClone(s);
  B.setFeature(noPayday, 'payday', false, day);
  const [env] = B.activeEnvelopes(s);
  const cushion = s.envelopes.find((e) => e.cushion);
  const person = s.people.find((p) => TV.personTab(s, p.id, day).toString().includes('data-act="pay"'));
  const debt = s.debts.find((x) => !x.voided);
  const plan = s.plans.find((x) => !x.voided);
  const entry = s.history.find((x) => x.type === 'purchase' && !x.voided);
  const gone = s.history.find((x) => x.type === 'purchase' && x.voided);
  const pay = { payCents: 90000, date: day, askCents: {}, shortIds: [] };
  const form = { step: 'amount', payText: '', date: day, askText: {}, ...pay };
  const filter = { search: 'x', period: '', categoryId: '', envelopeId: '', historySearch: 'x', historyEnvelopeId: '', historyFrom: '', historyTo: '' };
  const list = B.listPaydays(s).find((p) => CV.checklistPage(s, p.groupId, day));
  const pending = B.pendingLeftover({ ...s, settings: { ...s.settings, reset: { ...s.settings.reset, handledWeek: '2026-11-01' } } }, day);
  const screens = [
    V.tabBar(s, 'home'), V.home(s, day), V.spending(s, filter, day), V.history(s, filter, day, 50), V.envelope(s, env.id, day, 50),
    V.settings(s, day, '1.0.0'), ...[s, noPayday].map((x) => V.settingsPage(x, 'features', day)), V.settingsPage(s, 'envelopes', day), V.settingsPage(s, 'start-over', day),
    ...['strong', 'short', 'none'].map((level) => V.settingsPage(s, 'security', day, level)), V.appearance(s, false, false),
    ...['amount', 'ask', 'plan'].map((step) => V.payday(s, { ...form, step }, step === 'amount' ? null : B.previewPayday(s, pay), day)),
    V.purchaseSheet(s, day), V.transferSheet(s, env.id, day), ...['in', 'out'].map((dir) => V.moveSheet(s, cushion, dir, day)), V.quickSheet(s, {}), V.leftSheet(s), V.affordSheet(s),
    V.entrySheet(s, entry, day), V.entrySheet(s, gone, day), V.envelopeSheet(s, env, COLORS, ICONS), V.envelopeSheet(s, { withdrawalNeeds: null }, COLORS, ICONS),
    V.payoutSheet(s, { name: '', dayOfMonth: 1 }), V.payoutSheet(s, s.scheduledPayouts[0]), V.scheduleSheet(s, day), V.leftoverSheet(s, pending),
    TV.owedToMe(s, day), TV.personTab(s, person.id, day), TV.moreSheet(s, person.id, day), TV.lendSheet(s, {}, day), TV.paymentSheet(s, person.id, day),
    statement(s, person.id, {}, day), statement({ ...s, people: s.people.map((p) => ({ ...p, terms: null })) }, person.id, {}, day), termsSheet(null, day),
    interestScreen(s, person.id, day), interestScreen({ ...s, people: s.people.map((p) => ({ ...p, interest: [] })) }, person.id, day), rateSheet(null, day),
    DV.iOwe(s, day), DV.debtPage(s, debt.id, day), DV.debtSheet(s, null, day), DV.paySheet(s, debt, day),
    PV.planList(s, day), PV.planPage(s, plan.id, day), PV.planSheet(null, day), PV.planPaySheet(s, plan, day),
    CV.startSheet(), CV.moveCashSheet(s, env.id, day), CV.totalPage(s, day), CV.checklistPage(s, list.groupId, day),
    IO.onePage(s, IO.newDraft(), day), IO.severalPage(s, IO.newDraft('out'), day), IO.undoAllPart(s, B.moveSeveral(s, { dir: 'in', date: day, today: day, amounts: B.activeEnvelopes(s).slice(0, 2).map((e) => ({ envelopeId: e.id, amountCents: 100 })) })[0]),
    G.welcome(), G.setup(false, day), G.firstBackup(false), G.currentPasscode('strong'),
  ].map(String);
  // Small forms and questions that app.js writes itself, and the few names that only text.js or a list holds.
  const app = code('app');
  const inApp = [...app.matchAll(/<button[^>]*>([A-Z][^<$]*)<\/button>/g), ...app.matchAll(/, '([A-Z][^']*)'(?:, true)?\)/g)].map((m) => m[1]);
  const { saveAnyway, cash } = TEXT.en;
  const found = new Set([...inApp, ...(app.includes('t.saveAnyway') ? [saveAnyway] : []), ...Object.values(PRESETS).map((p) => p.title), cash.allHand]);
  const clean = (html) => html.replace(/<[^>]*>/g, ' ').replaceAll('&#39;', '’').replaceAll('&amp;', '&').replace(/\s+/g, ' ').trim();
  for (const page of screens) {
    for (const tag of ['button', 'summary', 'option', 'legend', 'span', 'strong', 'h1', 'h2']) {
      for (const [, inside] of page.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'g'))) found.add(clean(inside));
    }
    for (const [, inside] of page.matchAll(/<span>([^<]+)<br>/g)) found.add(clean(inside)); // the switches
    for (const [, inside] of page.matchAll(/<label[^>]*>([^<]+)</g)) found.add(clean(inside));
    for (const [, inside] of page.matchAll(/<input[^>]*>([^<]+)<\/label>/g)) found.add(clean(inside));
  }
  return found;
}

test('help: every button, field and page it names is really in the app', () => {
  const real = labels();
  const missing = (list) => list.flatMap((x) => linesOf(x).flatMap(marked).filter((name) => !real.has(name)).map((name) => `${x.id}: ${name}`));
  assert.deepEqual(missing(topics), []);
  assert.deepEqual(missing([{ id: 'made', steps: ['Tap **Made up button**.'] }]), ['made: Made up button']);
  for (const name of marked(TEXT.en.help.turnOnHow('x')).slice(0, -1)) assert.ok(real.has(name), name);
});

test('help: the list, the search and a topic page', () => {
  const all = String(help(undefined, ''));
  assert.equal(all.match(/data-to="(help|settings)\/[a-z-]+"/g).length, 31);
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
    assert.ok(page.includes(`<h1>${x.title}</h1>`) && !page.includes('**') && page.includes('‹ Help'), x.id);
    assert.equal(page.includes('Turn it on'), !!x.feature, x.id);
  }
  assert.equal(String(help('nothing', '')), all);
  assert.match(String(help('money', '')), /data-to="help\/in-out"/); // the link between the two
  for (const x of lists) for (const id of x.see ?? []) assert.ok(topics.some((y) => y.id === id), id);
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

test('help: its words are only in text.js, it saves nothing and asks for nothing', () => {
  const source = code('help').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
  assert.deepEqual([...source.matchAll(/>\s*([A-Za-z][a-z]+[^<>$`()]*)<\//g)].map((m) => m[1]), []);
  assert.doesNotMatch(source, /engine|store|fetch|commit|indexedDB|localStorage/);
});
