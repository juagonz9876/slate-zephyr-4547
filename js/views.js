// Each function turns saved data into the HTML for one screen. Nothing here changes data.

import { backLink, fill, h } from './html.js';
import { formatMoney, toInput } from './money.js';
import { WEEKDAYS, addDays, daysBetween, describeSchedule, fullDate, nextPayday, shortDate, showDate } from './dates.js';
import { FEATURES, LEFTOVER_CHOICES, LEVELS, lockAfterField, colorPicker, dayField, resetFields, scheduleFields } from './gate.js';
import { MAX_DIM, MODES, THEMES, lookColors } from './theme.js';
import { TYPE, entryLabel, findEntries, matcher, moveLabel } from './search.js';
import {
  activeEnvelopes, backupDue, budgetPeriod, canAfford, canChangeEnvelope, defaultPurchaseEnvelope, findPurchases, getEnvelope, hasFeature, isMove, lastLeftover, leavingProtected, leftToSpend, leftoverChoices, listPaydays,
  nextPayoutDate, payoutIsPaused, pendingLeftover, readMove, readyQuickAdds, sortedHistory, summarize,
} from './engine.js';
import { totalIOwe } from './debts.js';
import { planNotices } from './plan-views.js';
import { totalOnPlans } from './plans.js';
import { lentOut, owedOn } from './tabs.js';
import { newKept, notesOf } from './cash.js';
import { cashMoves, checklistLink, checklistNotices, keptField, moveButton, noteText, noteTitle, placeField, placeWord, splitLine } from './cash-views.js';
import { inOutButton, quickAmountRow, undoAllPart } from './in-out.js';
import { language, t } from './text.js';

export const option = (value, label, selected) => h`<option value="${value}" ${value === selected ? h`selected` : ''}>${label}</option>`;
const range = ({ start, end }) => t.dates.range(shortDate(start), shortDate(end));
/** Which of two texts to show, such as t.homePage.over.week: 'week' for weekly budgets, otherwise 'period'. The word itself is never shown. */
export const weekOrPeriod = (state) => (state.settings.paySchedule.frequency === 'weekly' ? 'week' : 'period');

const TABS = [
  ['home', t.nav.home, 'M3 11.5 12 4l9 7.5M5.5 9.8V20h13V9.8'],
  ['payday', t.nav.payday, 'M3 6.5h18v11H3zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5M6 12h.01M18 12h.01'],
  ['spending', t.nav.spending, 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9.5 8h5M9.5 12h5'],
  ['settings', t.nav.settings, 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4'],
];

export const tabBar = (state, route) => h`${TABS.filter(([id]) => id !== 'payday' || hasFeature(state, 'payday')).map(([id, label, path]) => h`
  <button data-act="go" data-to="${id}" ${route === id ? h`aria-current="page"` : ''}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>${label}
  </button>`)}`;

export const icon = (env) => h`<span class="icon" style="--c:${env.color}" aria-hidden="true">${env.icon}</span>`;

/** Paychecks and money added get a plus. Everything else shows its envelope. */
const entryIcon = (env, entry) => (['deposit', 'payday'].includes(entry.type)
  ? h`<span class="icon plus" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></span>` : icon(env));

function entryRow(state, entry, today, { showEnvelope = true, showDay = true } = {}) {
  const env = getEnvelope(state, entry.envelopeId);
  const category = state.categories.find((c) => c.id === entry.categoryId);
  const label = entryLabel(state, entry);
  const title = entry.note || (entry.type === 'transfer' ? moveLabel(state, entry) : label);
  const said = new Set([title.toLowerCase()]); // never says the same thing twice, such as "Food · Food"
  const facts = [showEnvelope && env.name, category?.name ?? label, hasFeature(state, 'cash') && placeWord(entry)].filter((x) => x && !said.has(x.toLowerCase()) && said.add(x.toLowerCase()));
  return h`<li><button class="row ${entry.voided ? 'void' : ''}" data-act="entry" data-id="${entry.id}">
    ${entryIcon(env, entry)}
    <span class="grow">
      <span class="title">${title}</span>
      <span class="sub">${[...(showDay ? [showDate(entry.date, today)] : []), ...facts].join(' · ')}
        ${entry.voided ? h`<span class="tag">${t.deleted}</span>` : entry.edited ? h`<span class="tag">${t.edited}</span>` : ''}
        ${entry.sample ? h`<span class="tag">${t.sample}</span>` : ''}
        ${entry.shortfallCents && !entry.edited ? h`<span class="bad">${t.rowShort(formatMoney(entry.shortfallCents))}</span>` : ''}</span>
    </span>
    <span class="num ${entry.amountCents > 0 ? 'good' : ''}">${formatMoney(entry.amountCents, { plus: true })}</span>
  </button></li>`;
}

/** An amount with smaller cents. The parts are only for the eyes: VoiceOver reads the whole amount, which lies unseen over them, as one number. */
function bigMoney(cents) {
  const text = formatMoney(cents);
  const [whole, rest] = [text.slice(0, -3), text.slice(-3)];
  return h`<span class="big num ${cents < 0 ? 'bad' : ''}" style="--long:${whole.length + rest.length / 2}"><span class="whole">${text}</span><span aria-hidden="true">${whole}<span class="cents">${rest}</span></span></span>`;
}

const DAYS_SHOWN = 16; // a longer period, such as a month, gets one solid bar
function dayBar({ start, end }, today) {
  const [day, days] = [daysBetween(start, today) + 1, daysBetween(start, end) + 1];
  const bar = days <= DAYS_SHOWN ? h`<div class="days" aria-hidden="true">${Array.from({ length: days }, (_, i) => h`<i class="${i < day ? 'on' : ''}"></i>`)}</div>`
    : h`<div class="days solid" aria-hidden="true"><i class="on" style="width:${percent(day, days)}%"></i></div>`;
  return h`${bar}<p class="muted small">${end === today ? t.homePage.lastDay(days) : t.homePage.day(day, days, showDate(end, today))}</p>`;
}

/** The card at the top of Home: what the chosen envelopes hold, what this period has used so far, and how far along it is. */
function summaryCard(state, today) {
  const say = t.homePage;
  const { envelopes, cents } = leftToSpend(state);
  const choose = (label) => h`<button class="btn small-btn" data-act="choose-left">${label}<svg viewBox="0 0 12 8" aria-hidden="true"><path d="m1 1.5 5 5 5-5"/></svg></button>`;
  if (!envelopes.length) return h`<section class="summary"><h1>${say.left}</h1><p>${say.chooseFirst}</p>${choose(say.chooseEnvelopes)}</section>`;
  const period = hasFeature(state, 'weekly') && budgetPeriod(state, today);
  const spent = period && summarize(state, findPurchases(state, { period }).filter((p) => envelopes.some((e) => e.id === p.envelopeId))).totalCents;
  const facts = [period && [say.spent, formatMoney(spent)], hasFeature(state, 'payday') && [say.nextPayday, showDate(nextPayday(state.settings.paySchedule, today), today)]].filter(Boolean);
  return h`<section class="summary"><h1>${period ? say.leftThis[weekOrPeriod(state)] : say.left}</h1>
    ${bigMoney(cents)}
    ${facts.length ? h`<div class="facts">${facts.map(([name, value]) => h`<p><span class="muted small">${name}</span> <strong>${value}</strong></p>`)}</div>` : ''}
    ${period ? dayBar(period, today) : ''}
    <div class="from"><p class="muted small">${say.from(envelopes.map((e) => e.name).join(', '))}</p>${choose(say.chooseCounts)}</div></section>`;
}

const QUICK_SHOWN = 4;
const quickGrid = (buttons) => h`<div class="quick" role="group" aria-label="${t.homePage.quickGroup}">${buttons.map((q) => h`
    <button type="button" class="btn" data-act="quick" data-id="${q.id}" aria-label="${t.homePage.quickLabel(q.name, formatMoney(q.amountCents))}"><span>${q.name}</span><span class="num muted">${formatMoney(q.amountCents)}</span></button>`)}</div>`;

/** The first four buttons, in the order set in Settings. More opens the rest. */
const quickButtons = (state) => {
  const ready = readyQuickAdds(state);
  return ready.length ? h`${quickGrid(ready.slice(0, QUICK_SHOWN))}
    ${ready.length > QUICK_SHOWN ? h`<button class="btn" style="margin-top:10px" data-act="quick-more">${t.homePage.quickMore(ready.length - QUICK_SHOWN)}</button>` : ''}` : '';
};

export const quickMoreSheet = (state) => h`${quickGrid(readyQuickAdds(state).slice(QUICK_SHOWN))}
  <p class="muted small">${t.homePage.quickHelp(QUICK_SHOWN)}</p>`;

export function home(state, today) {
  const say = t.homePage;
  const envelopes = activeEnvelopes(state);
  const below = envelopes.filter((e) => e.balanceCents < 0);
  const recent = sortedHistory(state).slice(0, 5);
  const waiting = pendingLeftover(state, today);
  const due = backupDue(state, today);
  const lentOn = hasFeature(state, 'lending');
  const owed = lentOn ? owedOn(state, today).all : 0;
  const [oweOn, iOwe] = [hasFeature(state, 'owing'), totalIOwe(state)];
  const [plansOn, onPlans] = [hasFeature(state, 'payoff'), totalOnPlans(state)];
  const owing = [lentOn && ['owed-to-me', t.owedToMe, owed ? formatMoney(owed) : t.nobodyOwes], oweOn && ['i-owe', t.debts.title, iOwe ? formatMoney(iOwe) : t.debts.nothing],
    plansOn && ['plans', t.plans.title, onPlans ? formatMoney(onPlans) : t.plans.nothing]]
    .filter(Boolean);
  // With no envelopes yet, only what doesn't need one shows.
  const others = envelopes.length ? [...owing, hasFeature(state, 'totals') && ['total', t.cash.totals]].filter(Boolean) : oweOn || plansOn ? owing : [];
  return h`<div class="home">
    ${state.isSample ? h`<div class="notice"><strong>${say.sample}</strong> ${say.sampleAbout}
      <br><button class="link" data-act="go" data-to="settings/start-over">${say.sampleReset}</button></div>` : ''}
    ${due ? h`<div class="notice"><strong>${{
      never: say.noBackup,
      changed: say.passcodeChanged,
      old: say.oldBackup(showDate(state.settings.lastBackupAt ?? today, today)),
    }[due]}</strong> ${due === 'changed' ? say.needsOld : say.backupWhy}
      <br><button class="link" data-act="backup">${say.backupNow}</button></div>` : ''}
    ${waiting && (waiting.leftoverCents || !waiting.fromId) ? h`<div class="notice"><strong>${say.over[weekOrPeriod(state)]}</strong>
      <br><button class="link" data-act="leftover">${waiting.leftoverCents ? say.decide(formatMoney(waiting.leftoverCents)) : say.finish[weekOrPeriod(state)]}</button></div>` : ''}
    ${below.map((e) => h`<div class="notice alert"><strong>${say.below(e.name)}</strong>
      ${fill(say.shortBy, h`<span class="num">${formatMoney(-e.balanceCents)}</span>`)}</div>`)}
    ${plansOn ? planNotices(state, today) : ''}
    ${hasFeature(state, 'checklist') ? checklistNotices(state) : ''}
    ${envelopes.length ? h`${summaryCard(state, today)}
      <section class="actions">
        <div class="pair even"><button class="btn main" data-act="purchase">${t.addPurchase}</button>
          <button class="btn" data-act="afford">${say.afford}</button></div>
        ${quickButtons(state)}
        ${hasFeature(state, 'inout') ? inOutButton() : ''}</section>` : h`<h1>${t.nav.home}</h1>`}
    <h2>${say.envelopes}</h2>
    ${envelopes.length ? '' : h`<div class="card stack"><p>${say.whatIs}</p>
      <button class="btn main" data-act="edit-envelope">${say.addFirst}</button></div>`}
    <div class="envelopes">${envelopes.map((e) => h`
      <button class="envelope" style="--c:${e.color}" data-act="go" data-to="envelope/${e.id}">
        <span class="emoji" aria-hidden="true">${e.icon}</span>
        <span class="name">${e.name}</span>
        <span class="amount num ${e.balanceCents < 0 ? 'bad' : ''}">${formatMoney(e.balanceCents)}</span>
        ${lentOn && lentOut(state, e.id) ? h`<span class="lent num">${t.lentOut(formatMoney(lentOut(state, e.id)))}</span>` : ''}
        ${meter(e)}
      </button>`)}</div>
    ${others.length ? h`<h2>${say.others}</h2><ul class="rows">${others.map(([to, name, says]) => h`<li><button class="row" data-act="go" data-to="${to}">
      <span class="grow">${name}</span>${says ? h`<span class="muted">${says}</span>` : ''}<span class="muted" aria-hidden="true">›</span></button></li>`)}</ul>` : ''}
    ${envelopes.length ? h`<h2>${say.latest}</h2>` : ''}
    ${!envelopes.length ? '' : recent.length ? h`<ul class="rows">${recent.map((x) => entryRow(state, x, today))}</ul>`
      : h`<div class="card muted">${say.noHistory}</div>`}
    ${state.history.length ? h`<button class="btn" data-act="go" data-to="history">${t.searchAndHistory}</button>` : ''}</div>`;
}

const meter = (e) => (e.targetCents ? h`
  <span class="small">${t.homePage.of(formatMoney(e.targetCents))}</span>
  <span class="meter" style="--c:${e.color}"><i style="width:${percent(e.balanceCents, e.targetCents)}%"></i></span>` : '');
const percent = (part, whole) => Math.max(0, Math.min(100, Math.round((part * 100) / whole)));

export function describeRule(state, env) {
  const { rule } = env;
  if (!rule || rule.type !== 'fixed') return t.rules[rule?.type ?? 'none'];
  const amount = formatMoney(rule.amountCents);
  if (!rule.capAtTarget) return t.rules.fixed(amount);
  const over = state.envelopes.find((e) => e.id === rule.overflowToId);
  const target = formatMoney(env.targetCents);
  return over ? t.rules.stopsAndSends(amount, target, over.name) : t.rules.stops(amount, target);
}

export function envelope(state, id, today, limit) {
  const say = t.envelopePage;
  const e = getEnvelope(state, id);
  const entries = sortedHistory(state, (x) => x.envelopeId === id);
  const lentOn = hasFeature(state, 'lending');
  const lent = lentOn ? lentOut(state, id) : 0;
  return h`
    ${backLink('home', t.home)}
    <section class="hero" style="padding-bottom:12px">
      <div class="top"><h1>${e.icon} ${e.name}</h1>${e.archived ? '' : h`<button class="btn small-btn" data-act="edit-envelope" data-id="${id}">${t.changeEnvelope}</button>`}</div>
      <span class="big num ${e.balanceCents < 0 ? 'bad' : ''}">${formatMoney(e.balanceCents)}</span>
      ${lent ? h`<p style="margin-top:6px"><strong>${t.available(formatMoney(e.balanceCents), formatMoney(lent))}</strong></p>` : ''}
      ${splitLine(state, id)}
      ${meter(e)}
      <p class="muted" style="margin:8px 0 14px">${hasFeature(state, 'payday') ? h`${say.rule(describeRule(state, e))} ` : ''}${e.countsTowardSpendable ? say.counted : say.notCounted}${hasFeature(state, 'protect') && e.protected ? ` ${t.protect.isProtected}` : ''}</p>
      ${e.archived ? h`<p class="tag">${say.archived}</p>` : h`<div class="pair">
        <button class="btn main" data-act="move" data-id="${id}" data-dir="in">${t.addMoney}</button>
        <button class="btn" data-act="move" data-id="${id}" data-dir="out">${t.takeMoneyOut}</button></div>
        ${activeEnvelopes(state).length > 1 ? h`<button class="btn" style="margin-top:10px" data-act="transfer" data-id="${id}">${say.moveToAnother}</button>` : ''}
        ${lentOn ? h`<button class="btn" style="margin-top:10px" data-act="lend" data-id="${id}">${t.lendFrom}</button>` : ''}
        ${hasFeature(state, 'cash') ? moveButton(id) : ''}`}
    </section>
    ${hasFeature(state, 'cash') ? cashMoves(state, id, today) : ''}
    <h2>${say.history}</h2>
    ${entries.length ? h`<ul class="rows">${entries.slice(0, limit).map((x) => entryRow(state, x, today, { showEnvelope: false }))}</ul>`
      : h`<div class="card muted">${say.noHistory}</div>`}
    ${entries.length > limit ? h`<button class="btn" style="margin-top:12px" data-act="more">${t.envelopePage.older}</button>` : ''}`;
}

// ---------- All history ----------

/** A menu of envelopes to filter by. Archived ones are listed only if they have entries to show. */
function envelopeFilter(state, key, selected, type) {
  const used = new Set(state.history.filter((x) => !type || x.type === type).map((x) => x.envelopeId));
  const shown = state.envelopes.filter((e) => !e.archived || used.has(e.id));
  return h`<label class="field"><span>${t.historyPage.envelope}</span><select data-filter="${key}">${option('', t.historyPage.allEnvelopes, selected)}
    ${shown.map((e) => option(e.id, e.name, selected))}</select></label>`;
}

export const history = (state, filter, today, limit) => h`
  ${backLink('home', t.home)}
  <h1>${t.searchAndHistory}</h1>
  <div class="card stack">
    <label class="field"><span>${t.historyPage.search}</span><input type="search" data-filter="historySearch" placeholder="${t.historyPage.hint}" value="${filter.historySearch}" enterkeyhint="search" autocomplete="off">
      <small>${t.historyPage.help}</small></label>
    ${envelopeFilter(state, 'historyEnvelopeId', filter.historyEnvelopeId)}
    <div class="pair">
      <label class="field"><span>${t.historyPage.from}</span><input type="date" data-filter="historyFrom" value="${filter.historyFrom}"></label>
      <label class="field"><span>${t.historyPage.to}</span><input type="date" data-filter="historyTo" value="${filter.historyTo}"></label></div></div>
  <div id="history-results" style="margin-top:16px">${historyResults(state, filter, today, limit)}</div>`;

export function historyResults(state, filter, today, limit) {
  const say = t.historyPage;
  const { historySearch: search, historyEnvelopeId: envelopeId, historyFrom: from, historyTo: to } = filter;
  const filtered = [search?.trim(), envelopeId, from, to].some(Boolean);
  const found = findEntries(state, { search, envelopeId, from, to }, today);
  const none = !filtered ? t.envelopePage.noHistory : from && to && from > to ? say.wrongDates : say.nothing;
  return h`${filtered ? h`<div class="found"><p aria-live="polite">${say.results(found.length)}</p><button class="link" data-act="clear-search">${say.clear}</button></div>` : ''}
    ${found.length ? h`<ul class="rows">${found.slice(0, limit).map((x) => entryRow(state, x, today))}</ul>` : h`<div class="card muted">${none}</div>`}
    ${found.length > limit ? h`<button class="btn" style="margin-top:12px" data-act="more">${t.envelopePage.older}</button>` : ''}`;
}

// ---------- Payday ----------

const line = (state, envelopeId, cents, sub) => {
  const env = getEnvelope(state, envelopeId);
  return h`<li><div class="row">${icon(env)}<span class="grow"><span class="title">${env.name}</span>
    ${sub ? h`<span class="sub">${sub}</span>` : ''}</span><strong class="num">${formatMoney(cents)}</strong></div></li>`;
};
const back = h`<button type="button" class="btn" data-act="pay-back">${t.paydayPage.back}</button>`;

/** The open envelope at the top of every step: the paycheck is a slip of paper coming out of it, with the step beside its name. */
const openEnvelope = (state, step, slip, inside) => {
  const steps = activeEnvelopes(state).some((e) => e.rule?.type === 'ask') ? 3 : 2; // choosing which envelope gets less is part of the last one
  return h`<section class="pocket ${step === 'ask' ? 'low' : ''}"><div class="paper"><div class="slip"><div class="slip-top"><h1>${t.paydayPage.amount}</h1>
    <span class="step small">${t.paydayPage.step({ amount: 1, ask: 2 }[step] ?? steps, steps)}</span></div>${slip}</div></div>
    <div class="front"><div class="inside">${inside}</div></div></section>`;
};

const totalLine = (label, cents) => h`<li class="day"><h3>${label}</h3><strong class="num">${formatMoney(cents)}</strong></li>`;

const FIXED_SHOWN = 4; // lines. With more, three envelopes and one line for the others, so Undo is never far. Envelopes that ask, and the one that gets the rest, always show
/** Every rule, with its amount on the right, and what the fixed ones add up to. */
function splitRules(state) {
  const say = t.paydayPage;
  const rules = orderedRules(state);
  if (!rules.length) return h`<div class="card muted">${say.noRules}</div>`;
  const isFixed = (e) => e.rule.type === 'fixed';
  const fixed = rules.filter(isFixed);
  const sendsTo = (e) => activeEnvelopes(state).find((x) => x.id === e.rule.overflowToId);
  const row = (e) => {
    const over = isFixed(e) && e.rule.capAtTarget ? sendsTo(e) : null;
    const sub = !isFixed(e) ? describeRule(state, e) : !e.rule.capAtTarget ? '' : over ? say.stopsAndSends(formatMoney(e.targetCents), over.name) : say.stops(formatMoney(e.targetCents));
    return h`<li><div class="row">${icon(e)}<span class="grow"><span class="title">${e.name}</span>${sub ? h`<span class="sub">${sub}</span>` : ''}</span>
      ${isFixed(e) ? h`<span class="num">${formatMoney(e.rule.amountCents)}</span>` : ''}</div></li>`;
  };
  // An envelope that stops at its target, with nowhere to send the extra, can take less than its amount.
  const canBeLess = fixed.some((e) => e.rule.capAtTarget && !sendsTo(e));
  const top = fixed.length > FIXED_SHOWN ? fixed.slice(0, FIXED_SHOWN - 1) : fixed;
  const more = fixed.slice(top.length);
  return h`<ul class="rows slim">${fixed.length ? totalLine(canBeLess ? say.fixedAtMost : say.fixedTotal, fixed.reduce((sum, e) => sum + e.rule.amountCents, 0)) : ''}
    ${top.map(row)}${more.length ? h`<li><details class="more"><summary>${t.spendingPage.more(more.length)}</summary><ul>${more.map(row)}</ul></details></li>` : ''}
    ${rules.filter((e) => !isFixed(e)).map(row)}</ul>`;
}

/** A picture of a split: a piece for each envelope, as long as its share. What has no envelope yet stays empty. The list says the same, so VoiceOver skips it. */
function splitBar(state, lines, emptyCents) {
  const shares = new Map();
  for (const l of lines) if (l.amountCents) shares.set(l.envelopeId, (shares.get(l.envelopeId) ?? 0) + l.amountCents);
  return h`<div class="stripe" style="--n:${shares.size + (emptyCents ? 1 : 0)}" aria-hidden="true">${[...shares].map(([id, cents]) => h`<i style="--c:${getEnvelope(state, id).color};flex-grow:${cents}"></i>`)}${
    emptyCents ? h`<i class="empty" style="flex-grow:${emptyCents}"></i>` : ''}</div>`;
}

/** What is left to split, for the page and again after every letter typed. It only reads the plan from `previewPayday`, so it can't disagree with the review. */
export function paySoFar(state, plan) {
  const say = t.paydayPage;
  const rest = plan.lines.find((l) => l.note === t.notes.paydayRest);
  const left = rest?.amountCents ?? plan.unassignedCents;
  const asked = plan.lines.some((l) => l.note === t.notes.paydayAsked);
  const catchAll = activeEnvelopes(state).find((e) => e.rule?.type === 'remainder');
  return h`${splitBar(state, plan.lines.filter((l) => l !== rest), left)}
    <p class="left"><span>${say.left}</span> <strong class="num">${formatMoney(left)}</strong></p>
    ${plan.availableCents <= 0 && !asked ? h`<p class="small">${say.usedUp}</p>`
      : plan.shortfallCents ? h`<p class="small bad">${say.stillToCut(formatMoney(plan.shortfallCents))}</p>`
        : catchAll ? h`<p class="small muted">${say.rest(catchAll.name)}</p>` : ''}`;
}

export function payday(state, form, plan, today) {
  const say = t.paydayPage;
  if (form.step === 'amount') {
    const recent = listPaydays(state).slice(0, 5);
    return h`<div class="pay"><form data-form="pay-amount" novalidate>${openEnvelope(state, form.step,
      h`<input class="money" name="amount" inputmode="decimal" autocomplete="off" placeholder="0.00" aria-label="${say.amount}" value="${form.payText}">`,
      h`<div class="dates"><label class="field"><span>${t.date}</span><input type="date" name="date" value="${form.date}" max="${today}"></label>
          <p class="next"><span class="muted small">${t.homePage.nextPayday}</span> <strong>${showDate(nextPayday(state.settings.paySchedule, today), today)}</strong></p></div>
        <p class="muted small">${say.getPaid(describeSchedule(state.settings.paySchedule))}</p>
        <p class="error" role="alert"></p>
        <button class="btn main">${say.next}</button>`)}</form>
      <h2>${say.split}</h2>
      ${splitRules(state)}
      <p class="muted small" style="margin-top:8px">${say.changeRule}</p>
      ${recent.length ? h`<h2>${say.recent}</h2><ul class="rows recent">${recent.map((p) => h`
        <li><div class="row ${p.voided ? 'void' : ''}"><span class="grow"><span class="title num">${formatMoney(p.totalCents)}</span>
          <span class="sub">${showDate(p.date, today)}${p.voided ? ` · ${say.undone}` : ''}</span></span>
          ${p.voided || !hasFeature(state, 'checklist') ? '' : checklistLink(state, p)}
          ${p.voided ? '' : h`<button class="link" data-act="undo-payday" data-id="${p.groupId}" aria-label="${say.undoLabel(fullDate(p.date), formatMoney(p.totalCents))}">${t.undo}</button>`}</div></li>`)}</ul>` : ''}</div>`;
  }

  const amount = bigMoney(form.payCents);
  if (form.step === 'ask') {
    const asks = activeEnvelopes(state).filter((e) => e.rule?.type === 'ask');
    return h`<div class="pay"><form data-form="pay-ask" novalidate>${openEnvelope(state, form.step, amount, h`<div id="pay-so-far">${paySoFar(state, plan)}</div>`)}
      <h2>${say.eachOne}</h2>
      <ul class="rows asks">${asks.map((e) => h`<li><label class="row">${icon(e)}<span class="grow title">${e.name}</span>
        <input class="amount-box" name="${e.id}" inputmode="decimal" autocomplete="off" placeholder="0.00" aria-label="${say.howMuch(e.name)}" value="${form.askText[e.id] ?? ''}"></label></li>`)}</ul>
      <p class="error" role="alert"></p>
      <div class="pair">${back}<button class="btn main">${say.next}</button></div></form></div>`;
  }
  if (form.step === 'short') {
    return h`<div class="pay">${openEnvelope(state, form.step, amount, h`<p class="warn alert"><strong>${say.tooSmall}</strong>
        ${fill(say.stillToCut, h`<span class="num">${formatMoney(plan.shortfallCents)}</span>`)}</p>`)}
      <h2>${say.whichLess}</h2>
      <ul class="rows">${plan.choices.map((c) => {
        const env = getEnvelope(state, c.envelopeId);
        const cut = Math.min(c.amountCents, plan.shortfallCents);
        return h`<li><button class="row" data-act="pay-short" data-id="${env.id}">${icon(env)}<span class="grow">
          <span class="title">${env.name}</span><span class="sub">${say.becomes(formatMoney(c.amountCents), formatMoney(c.amountCents - cut))}</span></span>
          <span class="num bad">${formatMoney(-cut)}</span></button></li>`;
      })}</ul><div style="margin-top:14px">${back}</div></div>`;
  }
  const lines = plan.lines.filter((l) => l.amountCents || l.cutCents);
  return h`<div class="pay">${openEnvelope(state, form.step, amount, h`${splitBar(state, lines, plan.unassignedCents)}
      <p class="muted small">${say.notSavedYet(showDate(form.date, today))}</p>
      ${form.duplicate ? h`<p class="warn">${say.duplicate}</p>` : ''}
      ${plan.unassignedCents ? h`<p class="error">${say.nowhere(formatMoney(plan.unassignedCents))}</p>` : ''}`)}
    <h2>${say.split}</h2>
    <ul class="rows slim">${totalLine(say.total, lines.reduce((sum, l) => sum + l.amountCents, 0))}
      ${lines.map((l) => line(state, l.envelopeId, l.amountCents, l.cutCents ? say.cutBy(l.note, formatMoney(l.cutCents)) : l.note === t.notes.payday ? '' : l.note))}</ul>
    <div class="pair save-bar">${back}
      <button class="btn main" data-act="pay-save" ${plan.unassignedCents ? h`disabled` : ''}>${say.save}</button></div></div>`;
}

const orderedRules = (state) => ['fixed', 'ask', 'remainder']
  .flatMap((type) => activeEnvelopes(state).filter((e) => e.rule?.type === type));

// ---------- Spending ----------

export function periodChoices(state, today) {
  const { current: now, previous: last } = t.spendingPage;
  const current = budgetPeriod(state, today);
  const previous = budgetPeriod(state, addDays(current.start, -1));
  const all = new Map([current, previous].map((p) => [p.start, p]));
  state.history.forEach((x) => { if (x.type === 'purchase') { const p = budgetPeriod(state, x.date); all.set(p.start, p); } });
  return [...all.values()].sort((a, b) => (a.start < b.start ? 1 : -1)).map((p) => {
    const say = p.start === current.start ? now : p.start === previous.start ? last : null;
    return { start: p.start, label: say ? say[weekOrPeriod(state)](range(p)) : range(p) };
  });
}

export function spending(state, filter, today) {
  const say = t.spendingPage;
  if (!activeEnvelopes(state).length) {
    return h`<h1>${t.nav.spending}</h1><div class="card stack"><p>${say.addFirst}</p>
      <button class="btn main" data-act="edit-envelope">${t.addEnvelope}</button></div>`;
  }
  const env = state.settings.spendingEnvelopeId && getEnvelope(state, state.settings.spendingEnvelopeId);
  const moved = hasFeature(state, 'reset') && lastLeftover(state, today);
  const { total, kinds, results } = spendingParts(state, filter, today);
  return h`<div class="spend">
    <section class="summary"><h1>${say.total}</h1>
      <div id="spending-total">${total}</div>
      ${hasFeature(state, 'weekly') ? h`<label class="when"><span class="offscreen">${say.budget[weekOrPeriod(state)]}</span><select data-filter="period">
        ${periodChoices(state, today).map((p) => option(p.start, p.label, filter.period))}
        ${option('', say.all[weekOrPeriod(state)], filter.period || '')}</select></label>` : ''}
      <div id="spending-kinds">${kinds}</div>
      ${env ? h`<div class="main-envelope">${icon(env)}<span class="grow">${env.name}</span><strong class="num ${env.balanceCents < 0 ? 'bad' : ''}">${formatMoney(env.balanceCents)}</strong></div>` : ''}</section>
    <section class="actions"><button class="btn main" data-act="purchase">${t.addPurchase}</button>
      ${quickButtons(state)}</section>
    ${moved ? h`<div class="card moved"><span class="grow">${say.moved(formatMoney(moved.amountCents), getEnvelope(state, moved.envelopeId).name)}</span>
      <button class="link" data-act="undo-leftover" data-id="${moved.groupId}">${t.undo}</button></div>` : ''}
    <h2>${say.purchases}</h2>
    <div class="card stack find">
      <label class="field"><span>${say.search}</span><input type="search" data-filter="search" placeholder="${say.hint}" value="${filter.search}" enterkeyhint="search"></label>
      <div class="menus">${envelopeFilter(state, 'envelopeId', filter.envelopeId, 'purchase')}
        <label class="field"><span>${t.forms.category}</span><select data-filter="categoryId"><option value="">${say.allCategories}</option>
        ${state.categories.map((c) => h`<option value="${c.id}" ${filter.categoryId === c.id ? h`selected` : ''}>${c.name}</option>`)}</select></label></div>
    </div>
    <div id="spending-results">${results}</div></div>`;
}

const spendingFrom = (state) => h`<label class="field"><span>${t.envelopesPage.main}</span><select data-setting="spendingEnvelopeId">
  <option value="">${t.envelopesPage.none}</option>
  ${activeEnvelopes(state).map((e) => option(e.id, e.name, state.settings.spendingEnvelopeId))}</select>
  <small>${hasFeature(state, 'reset') ? t.envelopesPage.mainHelpLeftover : t.envelopesPage.mainHelp}</small></label>`;

const PURCHASES_SHOWN = 200;

const KINDS_SHOWN = 5; // lines. With more, the largest categories in four lines and one for the rest, so "Add purchase" stays on the first screen
const linesOf = ({ category }) => Math.ceil(category.name.length / 20); // a long name takes more than one
const kindRow = ({ category, cents }) => h`<li><span class="dot" style="--c:${category.color}"></span><span class="name">${category.name}</span><i aria-hidden="true"></i><strong class="num">${formatMoney(cents)}</strong></li>`;
function spendingKinds(byCategory) {
  if (!byCategory.length) return '';
  const lines = byCategory.map((_, i) => byCategory.slice(0, i + 1).reduce((sum, x) => sum + linesOf(x), 0));
  const top = lines.at(-1) > KINDS_SHOWN ? byCategory.filter((_, i) => !i || lines[i] < KINDS_SHOWN) : byCategory;
  const rest = byCategory.slice(top.length);
  return h`<div class="stripe" style="--n:${byCategory.length}" aria-hidden="true">${byCategory.map(({ category, cents }) => h`<i style="--c:${category.color};flex-grow:${cents}"></i>`)}</div>
    <ul class="kinds">${top.map(kindRow)}</ul>
    ${rest.length ? h`<details class="more"><summary>${t.spendingPage.more(rest.length)} <span class="num">${formatMoney(rest.reduce((sum, x) => sum + x.cents, 0))}</span></summary><ul class="kinds">${rest.map(kindRow)}</ul></details>` : ''}`;
}

/** Purchases under the day they were made, newest first. A day is always shown whole, so its total is the sum of what is listed under it. */
function purchasesByDay(state, found, today) {
  const days = [];
  for (const x of found) {
    if (days.at(-1)?.date !== x.date) {
      if (days.reduce((n, day) => n + day.list.length, 0) >= PURCHASES_SHOWN) break;
      days.push({ date: x.date, list: [] });
    }
    days.at(-1).list.push(x);
  }
  const shown = days.reduce((n, day) => n + day.list.length, 0);
  return h`<ul class="rows">${days.map(({ date, list }) => h`<li class="day"><h3>${showDate(date, today)}</h3><span class="num">${formatMoney(list.reduce((sum, x) => sum - x.amountCents, 0))}</span></li>
    ${list.map((x) => entryRow(state, x, today, { showDay: false }))}`)}</ul>
    ${found.length > shown ? h`<p class="muted small center" style="margin-top:10px">${t.spendingPage.newest(shown)}</p>` : ''}`;
}

/** The parts of Spending that follow the filters. They are always made together, from the same purchases, so they can't disagree. */
export function spendingParts(state, filter, today) {
  const period = filter.period ? budgetPeriod(state, filter.period) : null;
  const found = findPurchases(state, { ...filter, period }).filter(matcher(state, filter.search, today));
  const { totalCents, byCategory } = summarize(state, found);
  return {
    total: bigMoney(totalCents),
    kinds: h`${period ? h`<p class="range muted small">${range(period)}</p>` : ''}${spendingKinds(byCategory)}`,
    results: found.length ? purchasesByDay(state, found, today) : h`<div class="card muted">${t.spendingPage.nothing}</div>`,
  };
}

// ---------- Settings ----------

const REMIND_DAYS = [1, 3, 7, 14, 30, 60, 90];

const page = (title, body) => h`${backLink('settings', t.settings.back)}<h1>${title}</h1>${body}`;

function envelopeSettings(state) {
  const say = t.envelopesPage;
  const active = activeEnvelopes(state);
  // A switched-off cushion is listed only if it has history worth looking back at.
  const archived = state.envelopes.filter((e) => e.archived && (!e.cushion || state.history.some((x) => x.envelopeId === e.id)));
  return h`<h2>${t.homePage.envelopes}</h2>
    <ul class="rows">${active.map((e, i) => h`<li style="display:flex;align-items:center;padding-right:6px">
      <button class="row grow" data-act="edit-envelope" data-id="${e.id}">${icon(e)}<span class="grow"><span class="title">${e.name}</span>
        ${hasFeature(state, 'payday') ? h`<span class="sub">${describeRule(state, e)}</span>` : ''}</span></button>
      <button class="move" data-act="reorder" data-id="${e.id}" data-dir="-1" aria-label="${say.up(e.name)}" ${i === 0 ? h`disabled` : ''}>↑</button>
      <button class="move" data-act="reorder" data-id="${e.id}" data-dir="1" aria-label="${say.down(e.name)}" ${i === active.length - 1 ? h`disabled` : ''}>↓</button></li>`)}</ul>
    <button class="btn" style="margin-top:12px" data-act="edit-envelope">${t.addEnvelope}</button>
    ${archived.length ? h`<h2>${say.archived}</h2><ul class="rows">${archived.map((e) => h`<li style="display:flex;padding-right:16px">
      <button class="row grow" data-act="go" data-to="envelope/${e.id}">${icon(e)}<span class="grow">${e.name}</span></button>
      <button class="link" data-act="unarchive" data-id="${e.id}" aria-label="${say.bringBackLabel(e.name)}">${say.bringBack}</button></li>`)}</ul>` : ''}

    <h2>${say.quick}</h2>
    ${state.quickAdds.length ? h`<ul class="rows" style="margin-bottom:12px">${state.quickAdds.map((q, i) => { const env = getEnvelope(state, q.envelopeId); return h`<li style="display:flex;align-items:center;padding-right:6px">
      <button class="row grow" data-act="edit-quick" data-id="${q.id}">${icon(env)}<span class="grow"><span class="title">${q.name}</span>
        <span class="sub">${env.archived ? h`<span class="bad">${say.quickArchived(env.name)}</span>` : say.quickFrom(formatMoney(q.amountCents), env.name)}</span></span></button>
      <button class="move" data-act="reorder-quick" data-id="${q.id}" data-dir="-1" aria-label="${say.up(q.name)}" ${i === 0 ? h`disabled` : ''}>↑</button>
      <button class="move" data-act="reorder-quick" data-id="${q.id}" data-dir="1" aria-label="${say.down(q.name)}" ${i === state.quickAdds.length - 1 ? h`disabled` : ''}>↓</button></li>`; })}</ul>`
      : h`<p class="muted small" style="margin-bottom:10px">${say.quickAbout}</p>`}
    ${active.length ? h`<button class="btn" data-act="edit-quick">${say.addQuick}</button>` : h`<div class="card muted">${t.addEnvelopeFirst}</div>`}${hasFeature(state, 'inout') ? quickAmountRow(state) : ''}

    <div class="card" style="margin-top:24px">${spendingFrom(state)}</div>

    <h2>${say.categories}</h2>
    <ul class="rows">${state.categories.map((c) => h`<li><button class="row" data-act="edit-category" data-id="${c.id}">
      <span class="dot" style="--c:${c.color}"></span><span class="grow">${c.name}</span>${c.archived ? h`<span class="tag">${say.hidden}</span>` : ''}</button></li>`)}</ul>
    <button class="btn" style="margin-top:12px" data-act="edit-category">${say.addCategory}</button>`;
}

function featureSettings(state, today) {
  const say = t.featuresPage;
  const active = activeEnvelopes(state);
  const on = (name) => hasFeature(state, name);
  const { settings: s } = state;
  const resetTo = ['ask', 'leave', ...leftoverChoices(state).map((e) => e.id)].includes(s.reset.to) ? s.reset.to : 'ask';
  return h`<div class="card">${Object.entries(FEATURES).map(([id, [name, about]]) => h`<label class="check" style="padding:6px 0">
      <input type="checkbox" data-feature="${id}" ${on(id) ? h`checked` : ''}><span>${name}<br><span class="muted small">${about}</span></span></label>`)}
      ${on('reset') ? h`<label class="field" style="margin-top:8px"><span>${say.leftoverTo}</span><select data-setting="resetTo">
        ${Object.entries(LEFTOVER_CHOICES).map(([id, label]) => option(id, label, resetTo))}
        ${leftoverChoices(state).map((e) => option(e.id, e.name, resetTo))}</select>
        <small>${!s.spendingEnvelopeId ? say.leftoverNoMain
          : (resetTo === 'leave' ? say.leftoverStays : say.leftoverFrom[weekOrPeriod(state)])(getEnvelope(state, s.spendingEnvelopeId).name)}</small></label>
      ${resetTo === 'leave' ? '' : h`<button class="link" data-act="edit-reset">${s.reset.mode === 'fixed' ? say.offerUpTo(formatMoney(s.reset.amountCents)) : say.offerAll}</button>`}` : ''}</div>

    ${on('payday') || on('weekly') ? h`<h2>${on('payday') ? t.nav.payday : say.period}</h2>
    <ul class="rows"><li><button class="row" data-act="edit-schedule"><span class="grow"><span class="title">${on('payday') ? say.schedule : say.startsOver}</span>
      <span class="sub">${on('payday') ? `${say.paidAndNext(describeSchedule(s.paySchedule), showDate(nextPayday(s.paySchedule, today), today))} ` : ''}${
        on('weekly') ? say.thisBudget[weekOrPeriod(state)](range(budgetPeriod(state, today))) : ''}</span></span></button></li></ul>` : ''}
    ${on('weekly') && ['weekly', 'biweekly'].includes(s.paySchedule.frequency) ? h`<div class="card" style="margin-top:12px"><label class="field"><span>${say.weeksStart}</span><select data-setting="weekStartsOn">
        ${WEEKDAYS.map((d, i) => h`<option value="${i}" ${s.weekStartsOn === i ? h`selected` : ''}>${d}</option>`)}</select>
        <small>${say.weeksStartHelp}</small></label></div>` : ''}

    ${on('payouts') ? h`<h2>${say.payouts}</h2>
    ${state.scheduledPayouts.length ? h`<ul class="rows" style="margin-bottom:12px">${state.scheduledPayouts.map((p) => h`<li><button class="row" data-act="edit-payout" data-id="${p.id}"><span class="grow">
      <span class="title">${p.name}</span><span class="sub">${payoutIsPaused(state, p) ? say.payoutPaused
        : !p.amountCents ? say.payoutEmpty : say.payoutNext(getEnvelope(state, p.envelopeId).name, showDate(nextPayoutDate(p), today))}</span></span>
      <span class="num">${formatMoney(p.amountCents)}</span></button></li>`)}</ul>` : ''}
    ${active.length ? h`<button class="btn" data-act="edit-payout">${say.addPayout}</button>` : h`<div class="card muted">${t.addEnvelopeFirst}</div>`}` : ''}`;
}

function securitySettings(state, today, level) {
  const say = t.securityPage;
  const { settings: s } = state;
  return h`<h2>${say.security}</h2>
    <div class="card stack"><p><strong>${LEVELS[level][0]}</strong><br><span class="muted small">${LEVELS[level][1]}</span></p>
      ${level === 'none' ? '' : h`${lockAfterField(s.lockAfter, h`data-setting="lockAfter"`)}
      <button class="btn" data-act="lock">${say.lockNow}</button>`}
      <button class="btn" data-act="change-passcode">${level === 'none' ? say.addPasscode : say.changePasscode}</button></div>

    <h2>${say.backup}</h2>
    <div class="card stack">
      <p>${say.onlyHere}</p>
      <p>${fill(say.lastBackup, h`<strong>${s.lastBackupAt ? showDate(s.lastBackupAt, today) : t.never}</strong>`)}</p>
      <label class="field"><span>${say.remind}</span><select data-setting="backupEvery">
        ${[...new Set([...REMIND_DAYS, ...(s.backupEvery ? [s.backupEvery] : [])])].sort((a, b) => a - b).map((d) => option(d, say.days(d), s.backupEvery))}
        ${option('', say.neverRemind, s.backupEvery ?? '')}</select></label>
      <p class="muted small">${level === 'strong' ? say.opensWithPasscode : say.opensWithPassword}</p>
      ${s.appearance.photo ? h`<label class="check"><input type="checkbox" data-look="backupPhoto" ${s.appearance.backupPhoto ? h`checked` : ''}>
        <span>${say.includePhoto}<br><span class="muted small">${say.includePhotoWhy}</span></span></label>` : ''}
      <button class="btn main" data-act="backup">${t.saveBackup}</button>
      ${level === 'strong' ? '' : h`<button class="btn" data-act="backup-password">${say.changePassword}</button>`}
      <label class="btn" style="position:relative">${t.restoreFile}
        <input type="file" data-restore accept=".json,application/json" style="position:absolute;inset:0;opacity:0;width:100%"></label></div>`;
}

const startOver = (state) => h`<div class="card stack">
      ${state.isSample ? '' : h`<p>${t.startOverPage.clear}</p>
        <button class="btn danger" data-act="reset">${t.startOverPage.reset}</button>`}
      <p>${state.isSample ? t.startOverPage.sample : t.startOverPage.again}</p>
      <button class="btn danger" data-act="setup-again">${t.startOverPage.setUpAgain}</button></div>
    <button class="btn" style="margin-top:24px" data-act="story-replay">${t.welcome.replay}</button>`;

/** One of the pages behind the Settings menu, or nothing if there is no such page. */
export const settingsPage = (state, id, today, level = 'strong') => ({
  envelopes: () => page(t.settings.envelopes[0], envelopeSettings(state)),
  features: () => page(t.settings.features[0], featureSettings(state, today)),
  security: () => page(t.settings.security, securitySettings(state, today, level)),
  'start-over': () => page(t.settings.startOver[0], startOver(state)),
  language: () => page(t.language.title, languages()),
  'whats-new': () => page(t.whatsNew.title, whatsNew()),
}[id]?.());

const languages = () => h`<div class="card stack"><p>${t.language.about}</p>
    ${Object.entries(t.language.names).map(([id, name]) => h`<button class="btn" lang="${id}" data-act="language" data-to="${id}" aria-pressed="${String(id === language)}">${name}</button>`)}
    <p class="muted small">${t.language.stays}</p></div>`;

/** Every version and what it changed, newest first. Only shows words from text.js. */
const whatsNew = () => t.whatsNew.versions.map(([version, changes]) => h`<h2>${t.whatsNew.version(version)}</h2>
  <div class="card"><ul style="margin:0;padding-left:20px;list-style:disc">${changes.map((c) => h`<li>${c}</li>`)}</ul></div>`);

export function settings(state, today, version) {
  const { appearance: look, lastBackupAt } = state.settings;
  const row = (to, title, about) => h`<li><button class="row" data-act="go" data-to="${to}"><span class="grow"><span class="title">${title}</span>
    <span class="sub">${about}</span></span><span aria-hidden="true">›</span></button></li>`;
  return h`<h1>${t.nav.settings}</h1>
    <ul class="rows">${row('settings/envelopes', ...t.settings.envelopes)}${row('settings/features', ...t.settings.features)}
      ${row('appearance', t.settings.look, (look.photo ? t.lookPage.nowWithPhoto : t.lookPage.now)(THEMES[look.theme]?.name ?? t.lookPage.custom, MODES[look.mode]))}
      ${row('settings/security', t.settings.security, t.settings.lastBackup(lastBackupAt ? showDate(lastBackupAt, today) : t.never))}
      ${row('settings/start-over', ...t.settings.startOver)}</ul>
    <ul class="rows" style="margin-top:24px">${row('help', t.help.title, t.help.about)}${row('settings/language', t.language.title, t.language.names[language])}<li><button class="row" data-act="go" data-to="settings/whats-new"><span class="grow">${t.whatsNew.open(version)}</span><span aria-hidden="true">›</span></button></li></ul>`;
}

// ---------- Appearance ----------

export function appearance(state, photoReady, deviceIsLight) {
  const say = t.lookPage;
  const look = state.settings.appearance;
  const { mode } = lookColors(look, deviceIsLight);
  const color = (key, label, now, hint) => h`<div><label class="field"><span>${label}</span><input type="color" data-look="${key}" value="${now}"><small>${hint}</small></label>
    ${look[key] ? h`<button class="link" data-act="look" data-key="${key}" data-value="">${say.useTheme}</button>` : ''}</div>`;
  return h`${backLink('settings', t.settings.back)}
    <h1>${t.settings.look}</h1>
    <h2>${say.theme}</h2>
    <div class="card themes">${Object.entries(THEMES).map(([id, theme]) => h`<button class="btn" data-act="look" data-key="theme" data-value="${id}" aria-pressed="${id === look.theme}">
      <span class="swatches" style="background:linear-gradient(135deg,${theme[mode].bg},${theme[mode].to})" aria-hidden="true"><i style="background:${theme[mode].accent}"></i></span>${theme.name}</button>`)}</div>
    <h2>${say.mode}</h2>
    <div class="card presets">${Object.entries(MODES).map(([id, label]) => h`<button class="btn" data-act="look" data-key="mode" data-value="${id}" aria-pressed="${id === look.mode}">${label}</button>`)}</div>
    <h2>${say.colors}</h2>
    <div class="card stack">
      ${color('background', say.background, look.background ?? THEMES[look.theme]?.[mode].bg ?? '#12141c', look.photo ? say.backgroundHidden : say.backgroundHelp)}
      ${color('accent', say.accent, look.accent ?? THEMES[look.theme]?.[mode].accent ?? '#f3e6cd', say.accentHelp)}</div>
    <h2>${say.photo}</h2>
    <div class="card stack">
      <p>${say.photoAbout}</p>
      <label class="btn" style="position:relative">${look.photo ? say.chooseAnother : say.choosePhoto}
        <input type="file" data-photo accept="image/jpeg,image/png,image/webp" style="position:absolute;inset:0;opacity:0;width:100%"></label>
      ${look.photo ? h`${photoReady ? '' : h`<p class="muted small">${say.photoBroken}</p>`}
        <label class="field"><span>${say.dim}</span><input type="range" data-look="dim" min="0" max="${MAX_DIM}" step="5" value="${look.dim}"></label>
        <button class="btn danger" data-act="remove-photo">${say.removePhoto}</button>` : ''}
      <p class="error" role="alert"></p></div>
    <h2>${say.startOver}</h2>
    <div class="card stack"><p>${say.startOverAbout}</p>
      <button class="btn" data-act="reset-look">${say.reset}</button></div>
    <p class="muted small" style="margin-top:16px">${say.lockPlain}</p>`;
}

// ---------- Warnings before saving ----------

/**
 * The one question to ask before saving a change, or null. `draft` is a copy of the budget with the change made to it.
 * It covers going below zero, taking money from the place that wasn't chosen, and money leaving a protected envelope.
 * `fixing` is for Undo and Delete: they correct a mistake, so they don't warn about protected envelopes.
 */
export function warningFor(state, draft, { fixing = false } = {}) {
  const below = draft.envelopes.map((e) => ({ id: e.id, name: e.name, after: e.balanceCents, before: state.envelopes.find((x) => x.id === e.id)?.balanceCents ?? 0 }))
    .filter((e) => e.after < 0 && e.after < e.before);
  const leaving = fixing ? [] : leavingProtected(state, draft);
  const notes = notesOf(draft);
  const [first, ...more] = below;
  const say = t.belowZero;
  const ends = (e) => say.ends(e.name, formatMoney(e.before), formatMoney(e.after));
  const belowTitle = first && (more.length ? say.several : say.one(first.name));
  if (leaving.length) {
    const others = below.filter((e) => !leaving.some((x) => x.id === e.id));
    return {
      title: belowTitle ?? t.protect.title(leaving.map((e) => e.name).join(t.and)),
      message: [...leaving.map((e) => t.protect.leaves(e.name, formatMoney(e.before - e.after), formatMoney(e.before), formatMoney(e.after))),
        ...others.map(ends), ...notes.map((n) => noteText(state, n))].join(' '),
    };
  }
  if (first) return { title: belowTitle, message: more.length ? below.map(ends).join(' ') : say.itEnds(formatMoney(first.before), formatMoney(first.after)) };
  return notes.length ? { title: noteTitle(notes[0]), message: notes.map((n) => noteText(state, n)).join(' ') } : null;
}

// ---------- Sheets ----------

export const amountField = (cents) => h`<label class="field"><span>${t.amount}</span>
  <input class="money" name="amount" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${cents ? toInput(cents) : ''}"></label>`;
export const noteField = (label, value = '', hint = '') => h`<label class="field"><span>${label}</span>
  <input name="note" value="${value}" maxlength="120" autocomplete="off" placeholder="${hint}"></label>`;
export const dateField = (value, today) => h`<label class="field"><span>${t.date}</span><input type="date" name="date" value="${value}" max="${today}"></label>`;
export const finish = (label) => h`<p class="error" role="alert"></p><button class="btn main">${label}</button>`;
const categoryField = (state, selected) => h`<label class="field"><span>${t.forms.category}</span><select name="categoryId">
  ${state.categories.filter((c) => !c.archived || c.id === selected).map((c) => h`<option value="${c.id}" ${c.id === selected ? h`selected` : ''}>${c.name}</option>`)}</select></label>`;

/** Shows each balance, so it is clear what is left before choosing. */
const envelopeField = (state, selected, label = t.comesFrom, name = 'envelopeId') => h`<label class="field"><span>${label}</span><select name="${name}">
  ${state.envelopes.filter((e) => !e.archived || e.id === selected).map((e) => option(e.id, t.forms.envelopeWith(e.name, formatMoney(e.balanceCents)), selected))}</select></label>`;

export const purchaseSheet = (state, today) => h`${amountField()}${envelopeField(state, defaultPurchaseEnvelope(state))}${placeField(state, defaultPurchaseEnvelope(state))}
  ${noteField(t.forms.whatFor, '', t.forms.whatForHint)}${categoryField(state)}${dateField(today, today)}${finish(t.forms.savePurchase)}`;

export const moveSheet = (state, env, dir, today) => h`${amountField()}${placeField(state, env.id, { incoming: dir === 'in', from: '' })}
  ${noteField(dir === 'out' && env.withdrawalNeeds ? t.forms.needs[env.withdrawalNeeds] : t.noteOptional)}
  ${dateField(today, today)}${finish(dir === 'in' ? t.addMoney : t.takeMoneyOut)}`;

const moveFields = (state, fromId, toId) => h`${envelopeField(state, fromId, t.forms.from, 'fromId')}${envelopeField(state, toId, t.forms.to, 'toId')}`;

export const transferSheet = (state, fromId, today) => h`${amountField()}
  ${moveFields(state, fromId, activeEnvelopes(state).find((e) => e.id !== fromId)?.id)}${placeField(state, fromId, { from: 'fromId' })}
  ${noteField(getEnvelope(state, fromId).withdrawalNeeds ? t.forms.note : t.noteOptional)}${dateField(today, today)}${finish(t.moveMoney)}`;

export const quickSheet = (state, item) => h`
  <label class="field"><span>${t.quickForm.name}</span><input name="name" value="${item.name ?? ''}" maxlength="30" autocomplete="off" placeholder="${t.quickForm.nameHint}"></label>
  ${amountField(item.amountCents)}${envelopeField(state, item.envelopeId ?? defaultPurchaseEnvelope(state))}${categoryField(state, item.categoryId)}
  ${noteField(t.noteOptional, item.note, t.quickForm.noteHint)}
  <p class="muted small">${t.quickForm.about}</p>
  ${finish(item.id ? t.quickForm.save : t.quickForm.addButton)}
  ${item.id ? h`<button type="button" class="btn danger" data-act="delete-quick" data-id="${item.id}">${t.quickForm.delete}</button>` : ''}`;

export const leftSheet = (state) => h`<p>${t.leftForm}</p>
  ${activeEnvelopes(state).map((e) => h`<label class="check"><input type="checkbox" name="counted" value="${e.id}" ${leftToSpend(state).envelopes.includes(e) ? h`checked` : ''}>
    <span class="grow">${e.icon} ${e.name}</span><span class="num muted">${formatMoney(e.balanceCents)}</span></label>`)}
  ${finish(t.save)}`;

export const affordSheet = (state) => h`<label class="field"><span>${t.affordForm.howMuch}</span>
    <input class="money" name="amount" data-afford inputmode="decimal" autocomplete="off" placeholder="0.00"></label>
  <label class="field"><span>${t.affordForm.which}</span><select name="envelopeId" data-afford>
    ${activeEnvelopes(state).map((e) => option(e.id, t.forms.envelopeWith(e.name, formatMoney(e.balanceCents)), defaultPurchaseEnvelope(state)))}</select></label>
  <div id="afford-result" aria-live="polite">${affordResult(state, defaultPurchaseEnvelope(state), null)}</div>
  <p class="muted small">${t.affordForm.onlyChecks}</p>`;

/** The answer, updated while typing. `cents` is null until there is a valid amount above zero. */
export function affordResult(state, envelopeId, cents) {
  const say = t.affordForm;
  const env = getEnvelope(state, envelopeId);
  if (!cents) return h`<p class="muted">${say.empty}</p>`;
  const { afterCents, enough, others } = canAfford(state, envelopeId, cents);
  if (enough) return h`<div class="notice"><strong class="good">${say.yes}</strong> ${fill(say.wouldHave, env.name, h`<strong class="num">${formatMoney(afterCents)}</strong>`)}</div>`;
  return h`<div class="notice alert"><strong>${say.no(env.name)}</strong> ${fill(say.wouldGo, h`<strong class="num">${formatMoney(afterCents)}</strong>`)}</div>
    ${others.length ? h`<h3>${say.enough}</h3><ul class="parts">${others.map((e) => h`<li><span>${e.icon} ${e.name}</span><span class="num">${say.leftAfter(formatMoney(e.balanceCents - cents))}</span></li>`)}</ul>`
      : h`<p>${say.noneEnough}</p>`}`;
}

export function entrySheet(state, entry, today) {
  const say = t.entryForm;
  const env = getEnvelope(state, entry.envelopeId);
  const before = (entry.edits ?? []).map((e) => h`<li class="small muted">${e.voided ? t.wasDeleted : say.was(formatMoney(e.amountCents, { plus: true }), showDate(e.date, today),
    e.envelopeId && e.envelopeId !== entry.envelopeId ? getEnvelope(state, e.envelopeId).name : '', e.note)}</li>`);
  const kind = Object.hasOwn(say.delete, entry.type) ? entry.type : 'other';
  const remove = h`<button type="button" class="btn danger" data-act="void" data-id="${entry.id}">${say.delete[kind]}</button>`;
  const earlier = before.length ? h`<h3>${t.earlier}</h3><ul style="padding-left:18px">${before}</ul>` : '';
  if (isMove(entry)) {
    const { out, into, amountCents } = readMove(state, entry);
    const name = (x) => getEnvelope(state, x.envelopeId).name;
    if (entry.voided) return h`<p class="muted">${TYPE[entry.type]} · ${showDate(entry.date, today)}</p>
      <p>${say.moveDeleted(formatMoney(amountCents), name(out), name(into))}</p>${bringBack(entry)}${earlier}`;
    return h`<p class="muted">${TYPE[entry.type]} · ${showDate(entry.date, today)}</p>
      ${amountField(amountCents)}${moveFields(state, out.envelopeId, into.envelopeId)}${placeField(state, out.envelopeId, { from: 'fromId', entry: out })}
      ${entry.type === 'transfer' ? h`${noteField(t.forms.note, entry.note)}${dateField(entry.date, today)}` : h`<p class="muted small">${say.keepsDate}</p>`}
      <p class="muted small">${say.together}</p>${finish(t.saveChanges)}${remove}${earlier}`;
  }
  return h`<p class="muted">${TYPE[entry.type]} · ${env.name}</p>
    ${entry.voided ? h`<p>${say.deleted[kind]}</p>${bringBack(entry)}` : h`
      ${amountField(entry.amountCents)}${noteField(t.forms.note, entry.note)}
      ${canChangeEnvelope(entry) ? envelopeField(state, entry.envelopeId, entry.type === 'deposit' ? t.forms.goesInto : t.comesFrom) : ''}
      ${canChangeEnvelope(entry) ? placeField(state, entry.envelopeId, { incoming: entry.type === 'deposit', entry }) : ''}
      ${entry.type === 'purchase' ? categoryField(state, entry.categoryId) : ''}${dateField(entry.date, today)}
      ${entry.type === 'payday' ? h`<p class="muted small">${say.onlyThis(env.name)}</p>` : ''}
      ${finish(t.saveChanges)}${remove}${hasFeature(state, 'inout') ? undoAllPart(state, entry) : ''}`}
    ${earlier}`;
}

const bringBack = (entry) => h`<button type="button" class="btn main" data-act="bring-back" data-id="${entry.id}">${t.bringBack}</button>`;

export function envelopeSheet(state, env, colors, icons) {
  const say = t.envelopeForm;
  const rule = env.rule ?? { type: 'none' };
  return h`<label class="field"><span>${t.forms.name}</span><input name="name" value="${env.name}" maxlength="40" autocomplete="off"></label>
    <fieldset><legend>${say.icon}</legend><div class="picker">${[...new Set([...icons, env.icon])].map((i) => h`
      <label><input type="radio" name="icon" value="${i}" ${i === env.icon ? h`checked` : ''}><span>${i}</span></label>`)}</div></fieldset>
    ${colorPicker(colors, env.color)}
    <label class="field"><span>${say.target}</span><input name="target" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${env.targetCents ? toInput(env.targetCents) : ''}"></label>
    <label class="check"><input type="checkbox" name="spendable" ${env.countsTowardSpendable ? h`checked` : ''}> ${say.count}</label>
    <label class="field"><span>${say.takingOut}</span><select name="needs">
      ${option('', say.needs.none, env.withdrawalNeeds ?? '')}${option('note', say.needs.note, env.withdrawalNeeds)}${option('reason', say.needs.reason, env.withdrawalNeeds)}</select></label>
    ${hasFeature(state, 'protect') ? h`<label class="check"><input type="checkbox" name="protected" ${env.protected ? h`checked` : ''}> ${t.protect.tick}</label>` : ''}
    ${hasFeature(state, 'cash') ? keptField(env.id ? env : newKept(state)) : ''}
    ${hasFeature(state, 'payday') ? h`<label class="field"><span>${say.onPayday}</span><select name="ruleType">
      ${['none', 'fixed', 'ask', 'remainder'].map((type) => option(type, say.rules[type], rule.type))}</select></label>
    <div class="stack" data-when="ruleType:fixed">
      <label class="field"><span>${say.amount}</span><input name="ruleAmount" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${rule.amountCents ? toInput(rule.amountCents) : ''}"></label>
      <label class="check"><input type="checkbox" name="cap" ${rule.capAtTarget ? h`checked` : ''}> ${say.stop}</label>
      <label class="field"><span>${say.overflow}</span><select name="overflow">
        ${option('', say.overflowDefault, rule.overflowToId ?? '')}
        ${activeEnvelopes(state).filter((e) => e.id !== env.id).map((e) => option(e.id, e.name, rule.overflowToId))}</select></label></div>` : ''}
    <p class="muted small">${say.fromNowOn}</p>
    ${finish(env.id ? say.save : t.addEnvelope)}
    ${env.id ? h`<button type="button" class="btn danger" data-act="archive" data-id="${env.id}">${say.archive}</button>` : ''}`;
}

export const categorySheet = (category, colors) => h`
  <label class="field"><span>${t.forms.name}</span><input name="name" value="${category.name}" maxlength="30" autocomplete="off"></label>
  ${colorPicker(colors, category.color)}
  ${category.id ? h`<label class="check"><input type="checkbox" name="archived" ${category.archived ? h`checked` : ''}> ${t.categoryForm.hide}</label>` : ''}
  ${finish(category.id ? t.categoryForm.save : t.categoryForm.add)}`;

export const payoutSheet = (state, payout) => h`
  <label class="field"><span>${t.forms.name}</span><input name="name" value="${payout.name}" maxlength="40" autocomplete="off" placeholder="${t.payoutForm.nameHint}"></label>
  ${amountField(payout.amountCents)}
  ${dayField('dayOfMonth', t.payoutForm.day, payout.dayOfMonth)}
  <label class="field"><span>${t.comesFrom}</span><select name="envelopeId">
    ${activeEnvelopes(state).map((e) => h`<option value="${e.id}" ${e.id === payout.envelopeId ? h`selected` : ''}>${e.name}</option>`)}</select></label>
  <p class="muted small">${t.payoutForm.about}</p>
  ${finish(payout.id ? t.payoutForm.save : t.payoutForm.addPayout)}
  ${payout.id ? h`<button type="button" class="btn danger" data-act="delete-payout" data-id="${payout.id}">${t.payoutForm.delete}</button>` : ''}`;

export const scheduleSheet = (state, today) => h`${scheduleFields(state.settings.paySchedule, today, hasFeature(state, 'payday'))}${finish(t.scheduleForm.save)}`;

export const resetSheet = (state) => h`${resetFields(state.settings.reset)}${finish(t.save)}`;

/** What the move would do, in words. Shown before anything is saved and updated while typing. */
export function leftoverPreview(state, { fromId }, cents, toId) {
  const say = t.leftoverForm;
  const from = getEnvelope(state, fromId);
  if (!toId) return h`<strong>${say.isLeft(formatMoney(cents), from.name)}</strong> ${say.chooseWhere}`;
  return h`<strong>${say.willMove(formatMoney(cents), getEnvelope(state, toId).name)}</strong>
    ${say.willHave(from.name, formatMoney(from.balanceCents - cents))}`;
}

export function leftoverSheet(state, pending) {
  const say = t.leftoverForm;
  const { period, fromId, toId, leftoverCents, suggestedCents, latePayCents } = pending;
  const dates = h`<p class="muted">${range(period)}</p>`;
  const choices = leftoverChoices(state);
  const keep = (label, main) => h`<button type="button" class="btn ${main ? 'main' : ''}" data-act="leftover-keep">${label}</button>`;
  if (!fromId) {
    return h`${dates}<p>${say.noMain}</p>
      ${keep(say.leaveAll, true)}<button type="button" class="btn" data-act="go" data-to="settings/envelopes">${say.chooseInSettings}</button>`;
  }
  const from = getEnvelope(state, fromId);
  if (!choices.length) {
    return h`${dates}<p><strong>${say.isLeft(formatMoney(leftoverCents), from.name)}</strong> ${say.onlyOne}</p>
      ${keep(say.leaveIn(from.name), true)}`;
  }
  return h`${dates}<p id="leftover-preview" aria-live="polite">${leftoverPreview(state, pending, suggestedCents, toId)}</p>
    ${latePayCents ? h`<p class="notice" style="margin-bottom:0">${say.latePay[weekOrPeriod(state)](formatMoney(latePayCents))}</p>` : ''}
    <label class="field"><span>${say.moveTo}</span><select name="toId" data-leftover>${toId ? '' : option('', say.chooseEnvelope, '')}${choices.map((e) => option(e.id, e.name, toId))}</select></label>
    <label class="field"><span>${say.amount}</span><input class="money" name="amount" data-leftover inputmode="decimal" autocomplete="off" value="${toInput(suggestedCents)}">
      <small>${say.upTo[weekOrPeriod(state)](formatMoney(leftoverCents))}</small></label>
    ${finish(say.move)}${keep(say.leaveIn(from.name))}`;
}
