// Load this only after choosing the language, because the screens read their words while they load.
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
import * as IO from '../js/in-out.js';
import { COLORS, ICONS, PRESETS } from '../js/seed.js';
import { t } from '../js/text.js';
import { releases } from '../tools/releases.mjs';

const code = (f) => readFileSync(new URL(`../js/${f}.js`, import.meta.url), 'utf8');

/** Every name the app can show on a button, field, choice or page, from its real screens and forms with everything turned on. */
export function labels() {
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
  const inApp = [...code('app').matchAll(/(?<![\w.])t\.(\w+(?:\.\w+)*)/g)].map(([, path]) => path.split('.').reduce((v, key) => v?.[key], t)).filter((v) => typeof v === 'string');
  const found = new Set([...inApp, ...Object.values(PRESETS).map((p) => p.title), t.cash.allHand]);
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
