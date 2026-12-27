// Each function turns saved data into the HTML for one screen. Nothing here changes data.

import { h } from './html.js';
import { formatMoney, toInput } from './money.js';
import { WEEKDAYS, addDays, describeSchedule, nextPayday, shortDate, showDate } from './dates.js';
import { welcomeText } from './welcome.js';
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
import { cashMoves, checklistLink, checklistNotices, keptField, moveButton, noteText, noteTitle, placeField, placeWord, splitLine, totalButton } from './cash-views.js';
import { inOutButton, quickAmountRow, undoAllPart } from './in-out.js';
import { t } from './text.js';

export const option = (value, label, selected) => h`<option value="${value}" ${value === selected ? h`selected` : ''}>${label}</option>`;
const range = ({ start, end }) => `${shortDate(start)} to ${shortDate(end)}`;
/** "week" for weekly budgets, otherwise "period". */
export const periodWord = (state) => (state.settings.paySchedule.frequency === 'weekly' ? 'week' : 'period');

const TABS = [
  ['home', 'Home', 'M3 11.5 12 4l9 7.5M5.5 9.8V20h13V9.8'],
  ['payday', 'Payday', 'M3 6.5h18v11H3zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5M6 12h.01M18 12h.01'],
  ['spending', 'Spending', 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9.5 8h5M9.5 12h5'],
  ['settings', 'Settings', 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4'],
];

export const tabBar = (state, route) => h`${TABS.filter(([id]) => id !== 'payday' || hasFeature(state, 'payday')).map(([id, label, path]) => h`
  <button data-act="go" data-to="${id}" ${route === id ? h`aria-current="page"` : ''}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>${label}
  </button>`)}`;

export const icon = (env) => h`<span class="icon" style="--c:${env.color}" aria-hidden="true">${env.icon}</span>`;

/** Paychecks and money added get a plus. Everything else shows its envelope. */
const entryIcon = (env, entry) => (['deposit', 'payday'].includes(entry.type)
  ? h`<span class="icon plus" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></span>` : icon(env));

function entryRow(state, entry, today, { showEnvelope = true } = {}) {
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
      <span class="sub">${[showDate(entry.date, today), ...facts].join(' · ')}
        ${entry.voided ? h`<span class="tag">deleted</span>` : entry.edited ? h`<span class="tag">edited</span>` : ''}
        ${entry.sample ? h`<span class="tag">sample</span>` : ''}
        ${entry.shortfallCents && !entry.edited ? h`<span class="bad">short by ${formatMoney(entry.shortfallCents)}</span>` : ''}</span>
    </span>
    <span class="num ${entry.amountCents > 0 ? 'good' : ''}">${formatMoney(entry.amountCents, { plus: true })}</span>
  </button></li>`;
}

/** The big number on Home: what the chosen envelopes hold, and what this period has used so far. */
function leftHero(state, today) {
  const { envelopes, cents } = leftToSpend(state);
  const choose = (label) => h`<button class="btn small-btn" data-act="choose-left">${label}<svg viewBox="0 0 12 8" aria-hidden="true"><path d="m1 1.5 5 5 5-5"/></svg></button>`;
  if (!envelopes.length) return h`<h1 class="lead">Left to spend</h1><p>Choose which envelopes hold your spending money.</p>${choose('Choose envelopes')}`;
  const period = hasFeature(state, 'weekly') && budgetPeriod(state, today);
  const spent = period && summarize(state, findPurchases(state, { period }).filter((p) => envelopes.some((e) => e.id === p.envelopeId))).totalCents;
  return h`<h1 class="lead">Left to spend${period ? ` this ${periodWord(state)}` : ''}</h1>
    <span class="big num ${cents < 0 ? 'bad' : ''}">${formatMoney(cents)}</span>
    ${period ? h`<p class="muted">Until ${showDate(period.end, today)}. Spent so far: <span class="num">${formatMoney(spent)}</span></p>` : ''}
    ${hasFeature(state, 'payday') ? h`<p class="muted">Next payday: ${showDate(nextPayday(state.settings.paySchedule, today), today)}</p>` : ''}
    ${envelopes.length > 1 ? h`<ul class="parts">${envelopes.map((e) => h`<li><span>${e.icon} ${e.name}</span><span class="num ${e.balanceCents < 0 ? 'bad' : ''}">${formatMoney(e.balanceCents)}</span></li>`)}</ul>`
      : h`<p class="muted">From ${envelopes[0].name}</p>`}
    ${choose('Choose what counts')}`;
}

const QUICK_SHOWN = 4;
const quickGrid = (buttons) => h`<div class="quick" role="group" aria-label="Quick-add purchases">${buttons.map((q) => h`
    <button type="button" class="btn" data-act="quick" data-id="${q.id}" aria-label="Add ${q.name}, ${formatMoney(q.amountCents)}"><span>${q.name}</span><span class="num muted">${formatMoney(q.amountCents)}</span></button>`)}</div>`;

/** The first four buttons, in the order set in Settings. More opens the rest. */
const quickButtons = (state) => {
  const ready = readyQuickAdds(state);
  return ready.length ? h`${quickGrid(ready.slice(0, QUICK_SHOWN))}
    ${ready.length > QUICK_SHOWN ? h`<button class="btn" style="margin-top:10px" data-act="quick-more">More quick-adds (${ready.length - QUICK_SHOWN})</button>` : ''}` : '';
};

export const quickMoreSheet = (state) => h`${quickGrid(readyQuickAdds(state).slice(QUICK_SHOWN))}
  <p class="muted small">The first ${QUICK_SHOWN} buttons show on Home. Change their order in Settings.</p>`;

export function home(state, today) {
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
    .filter(Boolean).map(([to, name, says]) => h`<button class="btn split" style="margin-top:10px" data-act="go" data-to="${to}"><span>${name}</span><span class="muted">${says}</span></button>`);
  return h`
    ${state.isSample ? h`<div class="notice"><strong>This is sample data.</strong> The numbers are made up so you can look around.
      <br><button class="link" data-act="go" data-to="settings/start-over">Reset to empty in Settings</button></div>` : ''}
    ${due ? h`<div class="notice"><strong>${{
      never: 'Your budget has no backup yet.',
      changed: 'You changed your passcode after your last backup.',
      old: `Your last backup is from ${showDate(state.settings.lastBackupAt ?? today, today)}.`,
    }[due]}</strong> ${due === 'changed' ? 'That backup still needs the old one.' : 'If you lose this phone, a backup is the only way to get your budget back.'}
      <br><button class="link" data-act="backup">Save a backup now</button></div>` : ''}
    ${waiting && (waiting.leftoverCents || !waiting.fromId) ? h`<div class="notice"><strong>Your budget ${periodWord(state)} is over.</strong>
      <br><button class="link" data-act="leftover">${waiting.leftoverCents ? h`Decide about ${formatMoney(waiting.leftoverCents)} left over` : `Finish the ${periodWord(state)}`}</button></div>` : ''}
    ${below.map((e) => h`<div class="notice alert"><strong>${e.name} is below zero.</strong>
      It is short by <span class="num">${formatMoney(-e.balanceCents)}</span>.</div>`)}
    ${plansOn ? planNotices(state, today) : ''}
    ${hasFeature(state, 'checklist') ? checklistNotices(state) : ''}
    <section class="hero">
      ${envelopes.length ? h`${leftHero(state, today)}
        <div class="pair even"><button class="btn main" data-act="purchase">Add purchase</button>
          <button class="btn" data-act="afford">Can I afford this?</button></div>${hasFeature(state, 'inout') ? inOutButton() : ''}
        ${quickButtons(state)}
        ${owing.length > 1 ? h`<div class="pair even">${owing.slice(0, 2)}</div>${owing.slice(2)}` : owing}${hasFeature(state, 'totals') ? totalButton() : ''}` : h`<h1>Home</h1>${oweOn || plansOn ? owing : ''}`}
    </section>
    <h2 style="margin-top:8px">Envelopes</h2>
    ${envelopes.length ? '' : h`<div class="card stack"><p>An envelope holds money for one purpose, such as groceries or a trip.</p>
      <button class="btn main" data-act="edit-envelope">Add your first envelope</button></div>`}
    <div class="envelopes">${envelopes.map((e) => h`
      <button class="envelope" style="--c:${e.color}" data-act="go" data-to="envelope/${e.id}">
        <span class="emoji" aria-hidden="true">${e.icon}</span>
        <span class="name">${e.name}</span>
        <span class="amount num ${e.balanceCents < 0 ? 'bad' : ''}">${formatMoney(e.balanceCents)}</span>
        ${lentOn && lentOut(state, e.id) ? h`<span class="lent num">${t.lentOut(formatMoney(lentOut(state, e.id)))}</span>` : ''}
        ${meter(e)}
      </button>`)}</div>
    ${state.history.length ? h`<button class="btn" style="margin-top:20px" data-act="go" data-to="history">${t.searchAndHistory}</button>` : ''}
    ${envelopes.length ? h`<h2>Latest history</h2>` : ''}
    ${!envelopes.length ? '' : recent.length ? h`<ul class="rows">${recent.map((x) => entryRow(state, x, today))}</ul>`
      : h`<div class="card muted">No history yet. Tap an envelope and choose Add money to enter what you have in it now.</div>`}`;
}

const meter = (e) => (e.targetCents ? h`
  <span class="small">of ${formatMoney(e.targetCents)}</span>
  <span class="meter" style="--c:${e.color}"><i style="width:${percent(e.balanceCents, e.targetCents)}%"></i></span>` : '');
const percent = (part, whole) => Math.max(0, Math.min(100, Math.round((part * 100) / whole)));

export function describeRule(state, env) {
  const { rule } = env;
  if (!rule) return 'Nothing added on payday';
  if (rule.type === 'ask') return 'Asks how much each payday';
  if (rule.type === 'remainder') return 'Gets everything left on payday';
  const over = state.envelopes.find((e) => e.id === rule.overflowToId);
  const cap = rule.capAtTarget ? `, stops at ${formatMoney(env.targetCents)}${over ? `, extra goes to ${over.name}` : ''}` : '';
  return `${formatMoney(rule.amountCents)} each payday${cap}`;
}

export function envelope(state, id, today, limit) {
  const e = getEnvelope(state, id);
  const entries = sortedHistory(state, (x) => x.envelopeId === id);
  const lentOn = hasFeature(state, 'lending');
  const lent = lentOn ? lentOut(state, id) : 0;
  return h`
    <button class="link" data-act="go" data-to="home">‹ Home</button>
    <section class="hero" style="padding-bottom:12px">
      <div class="top"><h1>${e.icon} ${e.name}</h1>${e.archived ? '' : h`<button class="btn small-btn" data-act="edit-envelope" data-id="${id}">${t.changeEnvelope}</button>`}</div>
      <span class="big num ${e.balanceCents < 0 ? 'bad' : ''}">${formatMoney(e.balanceCents)}</span>
      ${lent ? h`<p style="margin-top:6px"><strong>${t.available(formatMoney(e.balanceCents), formatMoney(lent))}</strong></p>` : ''}
      ${splitLine(state, id)}
      ${meter(e)}
      <p class="muted" style="margin:8px 0 14px">${hasFeature(state, 'payday') ? h`${describeRule(state, e)}. ` : ''}${e.countsTowardSpendable ? 'Counts in Left to spend.' : 'Not counted in Left to spend.'}${hasFeature(state, 'protect') && e.protected ? ` ${t.protect.isProtected}` : ''}</p>
      ${e.archived ? h`<p class="tag">archived</p>` : h`<div class="pair">
        <button class="btn main" data-act="move" data-id="${id}" data-dir="in">Add money</button>
        <button class="btn" data-act="move" data-id="${id}" data-dir="out">Take money out</button></div>
        ${activeEnvelopes(state).length > 1 ? h`<button class="btn" style="margin-top:10px" data-act="transfer" data-id="${id}">Move to another envelope</button>` : ''}
        ${lentOn ? h`<button class="btn" style="margin-top:10px" data-act="lend" data-id="${id}">${t.lendFrom}</button>` : ''}
        ${hasFeature(state, 'cash') ? moveButton(id) : ''}`}
    </section>
    ${hasFeature(state, 'cash') ? cashMoves(state, id, today) : ''}
    <h2>History</h2>
    ${entries.length ? h`<ul class="rows">${entries.slice(0, limit).map((x) => entryRow(state, x, today, { showEnvelope: false }))}</ul>`
      : h`<div class="card muted">No history yet.</div>`}
    ${entries.length > limit ? h`<button class="btn" style="margin-top:12px" data-act="more">Show older entries</button>` : ''}`;
}

// ---------- All history ----------

/** A menu of envelopes to filter by. Archived ones are listed only if they have entries to show. */
function envelopeFilter(state, key, selected, type) {
  const used = new Set(state.history.filter((x) => !type || x.type === type).map((x) => x.envelopeId));
  const shown = state.envelopes.filter((e) => !e.archived || used.has(e.id));
  return h`<label class="field"><span>Envelope</span><select data-filter="${key}">${option('', 'All envelopes', selected)}
    ${shown.map((e) => option(e.id, e.name, selected))}</select></label>`;
}

export const history = (state, filter, today, limit) => h`
  <button class="link" data-act="go" data-to="home">‹ Home</button>
  <h1>${t.searchAndHistory}</h1>
  <div class="card stack">
    <label class="field"><span>Search everything</span><input type="search" data-filter="historySearch" placeholder="coffee, 12.50, Food or Dec 18" value="${filter.historySearch}" enterkeyhint="search" autocomplete="off">
      <small>Notes, amounts, envelopes, categories and dates.</small></label>
    ${envelopeFilter(state, 'historyEnvelopeId', filter.historyEnvelopeId)}
    <div class="pair">
      <label class="field"><span>From</span><input type="date" data-filter="historyFrom" value="${filter.historyFrom}"></label>
      <label class="field"><span>To</span><input type="date" data-filter="historyTo" value="${filter.historyTo}"></label></div></div>
  <div id="history-results" style="margin-top:16px">${historyResults(state, filter, today, limit)}</div>`;

export function historyResults(state, filter, today, limit) {
  const { historySearch: search, historyEnvelopeId: envelopeId, historyFrom: from, historyTo: to } = filter;
  const filtered = [search?.trim(), envelopeId, from, to].some(Boolean);
  const found = findEntries(state, { search, envelopeId, from, to }, today);
  const none = !filtered ? 'No history yet.' : from && to && from > to ? 'The From date is after the To date.' : 'Nothing matches. Try fewer words, or clear the filters.';
  return h`${filtered ? h`<div class="found"><p aria-live="polite">${found.length === 1 ? '1 result' : `${found.length} results`}</p><button class="link" data-act="clear-search">Clear</button></div>` : ''}
    ${found.length ? h`<ul class="rows">${found.slice(0, limit).map((x) => entryRow(state, x, today))}</ul>` : h`<div class="card muted">${none}</div>`}
    ${found.length > limit ? h`<button class="btn" style="margin-top:12px" data-act="more">Show older entries</button>` : ''}`;
}

// ---------- Payday ----------

const line = (state, envelopeId, cents, sub) => {
  const env = getEnvelope(state, envelopeId);
  return h`<li><div class="row">${icon(env)}<span class="grow"><span class="title">${env.name}</span>
    ${sub ? h`<span class="sub">${sub}</span>` : ''}</span><strong class="num">${formatMoney(cents)}</strong></div></li>`;
};
const back = h`<button type="button" class="btn" data-act="pay-back">Back</button>`;

export function payday(state, form, plan, today) {
  if (form.step === 'amount') {
    const recent = listPaydays(state).slice(0, 5);
    return h`<h1>Payday</h1>
      <form class="card stack" data-form="pay-amount" novalidate>
        <label class="field"><span>Paycheck amount</span>
          <input class="money" name="amount" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${form.payText}"></label>
        <label class="field"><span>Date</span><input type="date" name="date" value="${form.date}" max="${today}">
          <small>You get paid ${describeSchedule(state.settings.paySchedule)}.</small></label>
        <p class="error" role="alert"></p>
        <button class="btn main">Next</button>
      </form>
      <h2>How it gets split</h2>
      ${orderedRules(state).length ? '' : h`<div class="card muted">No envelope has a payday rule yet.</div>`}
      <ul class="rows">${orderedRules(state).map((e) => h`<li><div class="row">${icon(e)}<span class="grow">
        <span class="title">${e.name}</span><span class="sub">${describeRule(state, e)}</span></span></div></li>`)}</ul>
      <p class="muted small" style="margin-top:8px">Tap an envelope in Settings to change its rule.</p>
      ${recent.length ? h`<h2>Recent paychecks</h2><ul class="rows">${recent.map((p) => h`
        <li><div class="row ${p.voided ? 'void' : ''}"><span class="grow"><span class="title num">${formatMoney(p.totalCents)}</span>
          <span class="sub">${showDate(p.date, today)}${p.voided ? ' · undone' : ''}</span></span>
          ${p.voided || !hasFeature(state, 'checklist') ? '' : checklistLink(state, p.groupId)}
          ${p.voided ? '' : h`<button class="link" data-act="undo-payday" data-id="${p.groupId}">Undo</button>`}</div></li>`)}</ul>` : ''}`;
  }

  const title = h`<h1>${formatMoney(form.payCents)} paycheck</h1>`;
  if (form.step === 'ask') {
    const asks = activeEnvelopes(state).filter((e) => e.rule?.type === 'ask');
    return h`${title}<form class="card stack" data-form="pay-ask" novalidate>
      <p class="muted">${plan.availableCents > 0
        ? h`After the fixed amounts you have <strong class="num">${formatMoney(plan.availableCents)}</strong> left to split.`
        : 'The fixed amounts use up this whole check. Leave this at 0 unless you want to give another envelope less.'}</p>
      ${asks.map((e) => h`<label class="field"><span>How much goes to ${e.name} this payday?</span>
        <input class="money" name="${e.id}" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${form.askText[e.id] ?? ''}"></label>`)}
      <p class="error" role="alert"></p>
      <div class="pair">${back}<button class="btn main">Next</button></div></form>`;
  }
  if (form.step === 'short') {
    return h`${title}<div class="notice alert"><strong>This check is too small for every rule.</strong>
        You still need to cut <span class="num">${formatMoney(plan.shortfallCents)}</span>.</div>
      <h2>Which envelope should get less?</h2>
      <ul class="rows">${plan.choices.map((c) => {
        const env = getEnvelope(state, c.envelopeId);
        const cut = Math.min(c.amountCents, plan.shortfallCents);
        return h`<li><button class="row" data-act="pay-short" data-id="${env.id}">${icon(env)}<span class="grow">
          <span class="title">${env.name}</span><span class="sub">${formatMoney(c.amountCents)} becomes ${formatMoney(c.amountCents - cut)}</span></span>
          <span class="num bad">${formatMoney(-cut)}</span></button></li>`;
      })}</ul><div style="margin-top:14px">${back}</div>`;
  }
  return h`${title}<p class="muted" style="margin-bottom:12px">${showDate(form.date, today)}. Nothing is saved until you confirm.</p>
    ${form.duplicate ? h`<div class="notice">You already saved a paycheck for this date.</div>` : ''}
    <ul class="rows">${plan.lines.filter((l) => l.amountCents || l.cutCents).map((l) => line(state, l.envelopeId, l.amountCents,
      l.cutCents ? `${l.note} · cut by ${formatMoney(l.cutCents)}` : l.note))}
      <li><div class="row"><strong class="grow">Total</strong><strong class="num">${formatMoney(plan.lines.reduce((n, l) => n + l.amountCents, 0))}</strong></div></li></ul>
    ${plan.unassignedCents ? h`<p class="error" style="margin-top:12px">${formatMoney(plan.unassignedCents)} has nowhere to go. In Settings, set one envelope to get everything left over.</p>` : ''}
    <div class="pair" style="margin-top:14px">${back}
      <button class="btn main" data-act="pay-save" ${plan.unassignedCents ? h`disabled` : ''}>Save payday</button></div>`;
}

const orderedRules = (state) => ['fixed', 'ask', 'remainder']
  .flatMap((type) => activeEnvelopes(state).filter((e) => e.rule?.type === type));

// ---------- Spending ----------

export function periodChoices(state, today) {
  const current = budgetPeriod(state, today);
  const previous = budgetPeriod(state, addDays(current.start, -1));
  const all = new Map([current, previous].map((p) => [p.start, p]));
  state.history.forEach((x) => { if (x.type === 'purchase') { const p = budgetPeriod(state, x.date); all.set(p.start, p); } });
  return [...all.values()].sort((a, b) => (a.start < b.start ? 1 : -1)).map((p) => {
    const name = p.start === current.start ? 'This' : p.start === previous.start ? 'Last' : '';
    return { start: p.start, label: name ? `${name} ${periodWord(state)} (${range(p)})` : range(p) };
  });
}

export function spending(state, filter, today) {
  if (!activeEnvelopes(state).length) {
    return h`<h1>Spending</h1><div class="card stack"><p>Add an envelope first. Your purchases will come out of it.</p>
      <button class="btn main" data-act="edit-envelope">Add envelope</button></div>`;
  }
  const env = state.settings.spendingEnvelopeId && getEnvelope(state, state.settings.spendingEnvelopeId);
  const moved = hasFeature(state, 'reset') && lastLeftover(state, today);
  return h`<h1>Spending</h1>
    ${env ? h`<div class="card" style="display:flex;align-items:center;gap:12px;margin-bottom:12px">${icon(env)}
      <span class="grow">${env.name}</span><strong class="num ${env.balanceCents < 0 ? 'bad' : ''}" style="font-size:22px">${formatMoney(env.balanceCents)}</strong></div>` : ''}
    ${hasFeature(state, 'weekly') ? h`<div class="card" style="margin-bottom:12px"><span class="muted small">This budget ${periodWord(state)}</span><br>
      <strong>${range(budgetPeriod(state, today))}</strong></div>` : ''}
    <button class="btn main" data-act="purchase">Add purchase</button>
    ${quickButtons(state)}
    ${moved ? h`<div class="card" style="display:flex;align-items:center;gap:12px;margin-top:12px"><span class="grow">Weekly leftover:
      ${formatMoney(moved.amountCents)} moved to ${getEnvelope(state, moved.envelopeId).name}</span>
      <button class="link" data-act="undo-leftover" data-id="${moved.groupId}">Undo</button></div>` : ''}
    <div class="card stack" style="margin-top:20px">
      ${hasFeature(state, 'weekly') ? h`<label class="field"><span>Budget ${periodWord(state)}</span><select data-filter="period">
        ${periodChoices(state, today).map((p) => option(p.start, p.label, filter.period))}
        ${option('', `All ${periodWord(state)}s`, filter.period || '')}</select></label>` : ''}
      ${envelopeFilter(state, 'envelopeId', filter.envelopeId, 'purchase')}
      <label class="field"><span>Category</span><select data-filter="categoryId"><option value="">All categories</option>
        ${state.categories.map((c) => h`<option value="${c.id}" ${filter.categoryId === c.id ? h`selected` : ''}>${c.name}</option>`)}</select></label>
      <label class="field"><span>Search purchases</span><input type="search" data-filter="search" placeholder="protein bar, 6.49 or Dec 18" value="${filter.search}" enterkeyhint="search"></label>
    </div>
    <div id="spending-results">${spendingResults(state, filter, today)}</div>`;
}

const spendingFrom = (state) => h`<label class="field"><span>Main spending envelope</span><select data-setting="spendingEnvelopeId">
  <option value="">None</option>
  ${activeEnvelopes(state).map((e) => option(e.id, e.name, state.settings.spendingEnvelopeId))}</select>
  <small>New purchases start here until you’ve used another one${hasFeature(state, 'reset') ? ', and leftover money comes from it' : ''}. To choose what counts in Left to spend, use “Choose what counts” on Home.</small></label>`;

export function spendingResults(state, filter, today) {
  const period = filter.period ? budgetPeriod(state, filter.period) : null;
  const found = findPurchases(state, { ...filter, period }).filter(matcher(state, filter.search, today));
  const { totalCents, byCategory } = summarize(state, found);
  return h`<h2>${period ? `Summary, ${range(period)}` : 'Summary'}</h2>
    <div class="card"><span class="muted">Total spent</span>
      <div class="num" style="font-size:30px;font-weight:700">${formatMoney(totalCents)}</div>
      ${byCategory.map(({ category, cents }) => h`<div class="bar"><div><span>${category.name}</span><span class="num">${formatMoney(cents)}</span></div>
        <div class="meter" style="--c:${category.color}"><i style="width:${percent(cents, totalCents)}%"></i></div></div>`)}</div>
    <h2>Purchases</h2>
    ${found.length ? h`<ul class="rows">${found.slice(0, 200).map((x) => entryRow(state, x, today))}</ul>
      ${found.length > 200 ? h`<p class="muted small center" style="margin-top:10px">Showing the newest 200. Search to see others.</p>` : ''}`
      : h`<div class="card muted">No purchases match. Try clearing the filters.</div>`}`;
}

// ---------- Settings ----------

const REMIND_DAYS = [1, 3, 7, 14, 30, 60, 90];

const page = (title, body) => h`<button class="link" data-act="go" data-to="settings">${t.settings.back}</button><h1>${title}</h1>${body}`;

function envelopeSettings(state) {
  const active = activeEnvelopes(state);
  // A switched-off cushion is listed only if it has history worth looking back at.
  const archived = state.envelopes.filter((e) => e.archived && (!e.cushion || state.history.some((x) => x.envelopeId === e.id)));
  return h`<h2>Envelopes</h2>
    <ul class="rows">${active.map((e, i) => h`<li style="display:flex;align-items:center;padding-right:6px">
      <button class="row grow" data-act="edit-envelope" data-id="${e.id}">${icon(e)}<span class="grow"><span class="title">${e.name}</span>
        ${hasFeature(state, 'payday') ? h`<span class="sub">${describeRule(state, e)}</span>` : ''}</span></button>
      <button class="move" data-act="reorder" data-id="${e.id}" data-dir="-1" aria-label="Move ${e.name} up" ${i === 0 ? h`disabled` : ''}>↑</button>
      <button class="move" data-act="reorder" data-id="${e.id}" data-dir="1" aria-label="Move ${e.name} down" ${i === active.length - 1 ? h`disabled` : ''}>↓</button></li>`)}</ul>
    <button class="btn" style="margin-top:12px" data-act="edit-envelope">Add envelope</button>
    ${archived.length ? h`<h2>Archived envelopes</h2><ul class="rows">${archived.map((e) => h`<li style="display:flex;padding-right:16px">
      <button class="row grow" data-act="go" data-to="envelope/${e.id}">${icon(e)}<span class="grow">${e.name}</span></button>
      <button class="link" data-act="unarchive" data-id="${e.id}">Bring back</button></li>`)}</ul>` : ''}

    <h2>Quick-add buttons</h2>
    ${state.quickAdds.length ? h`<ul class="rows" style="margin-bottom:12px">${state.quickAdds.map((q, i) => { const env = getEnvelope(state, q.envelopeId); return h`<li style="display:flex;align-items:center;padding-right:6px">
      <button class="row grow" data-act="edit-quick" data-id="${q.id}">${icon(env)}<span class="grow"><span class="title">${q.name}</span>
        <span class="sub">${env.archived ? h`<span class="bad">${env.name} is archived. Tap to choose another.</span>` : `${formatMoney(q.amountCents)} from ${env.name}`}</span></span></button>
      <button class="move" data-act="reorder-quick" data-id="${q.id}" data-dir="-1" aria-label="Move ${q.name} up" ${i === 0 ? h`disabled` : ''}>↑</button>
      <button class="move" data-act="reorder-quick" data-id="${q.id}" data-dir="1" aria-label="Move ${q.name} down" ${i === state.quickAdds.length - 1 ? h`disabled` : ''}>↓</button></li>`; })}</ul>`
      : h`<p class="muted small" style="margin-bottom:10px">Save a purchase you make often, and add it from Home with one tap.</p>`}
    ${active.length ? h`<button class="btn" data-act="edit-quick">Add quick-add button</button>` : h`<div class="card muted">Add an envelope first.</div>`}${hasFeature(state, 'inout') ? quickAmountRow(state) : ''}

    <div class="card" style="margin-top:24px">${spendingFrom(state)}</div>

    <h2>Spending categories</h2>
    <ul class="rows">${state.categories.map((c) => h`<li><button class="row" data-act="edit-category" data-id="${c.id}">
      <span class="dot" style="--c:${c.color}"></span><span class="grow">${c.name}</span>${c.archived ? h`<span class="tag">hidden</span>` : ''}</button></li>`)}</ul>
    <button class="btn" style="margin-top:12px" data-act="edit-category">Add category</button>`;
}

function featureSettings(state, today) {
  const active = activeEnvelopes(state);
  const on = (name) => hasFeature(state, name);
  const { settings: s } = state;
  const resetTo = ['ask', 'leave', ...leftoverChoices(state).map((e) => e.id)].includes(s.reset.to) ? s.reset.to : 'ask';
  return h`<div class="card">${Object.entries(FEATURES).map(([id, [name, about]]) => h`<label class="check" style="padding:6px 0">
      <input type="checkbox" data-feature="${id}" ${on(id) ? h`checked` : ''}><span>${name}<br><span class="muted small">${about}</span></span></label>`)}
      ${on('reset') ? h`<label class="field" style="margin-top:8px"><span>Leftover money goes to</span><select data-setting="resetTo">
        ${Object.entries(LEFTOVER_CHOICES).map(([id, label]) => option(id, label, resetTo))}
        ${leftoverChoices(state).map((e) => option(e.id, e.name, resetTo))}</select>
        <small>${!s.spendingEnvelopeId ? 'Nothing will move until you choose a main spending envelope in Envelopes and buttons.'
          : resetTo === 'leave' ? `Money stays in ${getEnvelope(state, s.spendingEnvelopeId).name} and you won’t be asked.`
            : `Comes from ${getEnvelope(state, s.spendingEnvelopeId).name} when a budget ${periodWord(state)} ends. You confirm it each time.`}</small></label>
      ${resetTo === 'leave' ? '' : h`<button class="link" data-act="edit-reset">Amount to offer: ${s.reset.mode === 'fixed' ? `up to ${formatMoney(s.reset.amountCents)}` : 'everything left over'}</button>`}` : ''}</div>

    ${on('payday') || on('weekly') ? h`<h2>${on('payday') ? 'Payday' : 'Budget period'}</h2>
    <ul class="rows"><li><button class="row" data-act="edit-schedule"><span class="grow"><span class="title">${on('payday') ? 'Pay schedule' : 'How often it starts over'}</span>
      <span class="sub">${on('payday') ? `You get paid ${describeSchedule(s.paySchedule)}. Next: ${showDate(nextPayday(s.paySchedule, today), today)}. ` : ''}${
        on('weekly') ? `This budget ${periodWord(state)}: ${range(budgetPeriod(state, today))}` : ''}</span></span></button></li></ul>` : ''}
    ${on('weekly') && ['weekly', 'biweekly'].includes(s.paySchedule.frequency) ? h`<div class="card" style="margin-top:12px"><label class="field"><span>Weeks start on</span><select data-setting="weekStartsOn">
        ${WEEKDAYS.map((d, i) => h`<option value="${i}" ${s.weekStartsOn === i ? h`selected` : ''}>${d}</option>`)}</select>
        <small>Budget periods start on this day.</small></label></div>` : ''}

    ${on('payouts') ? h`<h2>Recurring payouts</h2>
    ${state.scheduledPayouts.length ? h`<ul class="rows" style="margin-bottom:12px">${state.scheduledPayouts.map((p) => h`<li><button class="row" data-act="edit-payout" data-id="${p.id}"><span class="grow">
      <span class="title">${p.name}</span><span class="sub">${payoutIsPaused(state, p) ? 'Paused, because its envelope is archived. Tap to choose another.'
        : !p.amountCents ? 'No amount yet. Tap to set it up.' : `From ${getEnvelope(state, p.envelopeId).name}. Next: ${showDate(nextPayoutDate(p), today)}`}</span></span>
      <span class="num">${formatMoney(p.amountCents)}</span></button></li>`)}</ul>` : ''}
    ${active.length ? h`<button class="btn" data-act="edit-payout">Add recurring payout</button>` : h`<div class="card muted">Add an envelope first.</div>`}` : ''}`;
}

function securitySettings(state, today, level) {
  const { settings: s } = state;
  return h`<h2>Security</h2>
    <div class="card stack"><p><strong>${LEVELS[level][0]}</strong><br><span class="muted small">${LEVELS[level][1]}</span></p>
      ${level === 'none' ? '' : h`${lockAfterField(s.lockAfter, h`data-setting="lockAfter"`)}
      <button class="btn" data-act="lock">Lock now</button>`}
      <button class="btn" data-act="change-passcode">${level === 'none' ? 'Add a passcode' : 'Change passcode or lock type'}</button></div>

    <h2>Backup</h2>
    <div class="card stack">
      <p>Your data lives only on this device. Save an encrypted backup now and then, because losing the phone or deleting the app deletes the data.</p>
      <p>Last backup: <strong>${s.lastBackupAt ? showDate(s.lastBackupAt, today) : 'never'}</strong></p>
      <label class="field"><span>Remind me when my last backup is older than</span><select data-setting="backupEvery">
        ${[...new Set([...REMIND_DAYS, ...(s.backupEvery ? [s.backupEvery] : [])])].sort((a, b) => a - b).map((d) => option(d, d === 1 ? '1 day' : `${d} days`, s.backupEvery))}
        ${option('', 'Never remind me', s.backupEvery ?? '')}</select></label>
      <p class="muted small">${level === 'strong' ? 'A backup opens with the passcode you had when you made it.' : 'A backup opens with the backup password you had when you made it, not your app passcode.'}</p>
      ${s.appearance.photo ? h`<label class="check"><input type="checkbox" data-look="backupPhoto" ${s.appearance.backupPhoto ? h`checked` : ''}>
        <span>Include my background photo<br><span class="muted small">The file may then contain your photo. Anyone who has the file and its passcode can see it.</span></span></label>` : ''}
      <button class="btn main" data-act="backup">Save encrypted backup</button>
      ${level === 'strong' ? '' : h`<button class="btn" data-act="backup-password">Change backup password</button>`}
      <label class="btn" style="position:relative">Restore from a file
        <input type="file" data-restore accept=".json,application/json" style="position:absolute;inset:0;opacity:0;width:100%"></label></div>`;
}

const startOver = (state) => h`<div class="card stack">
      ${state.isSample ? '' : h`<p>Clear every balance and all history, but keep your envelopes, rules and categories.</p>
        <button class="btn danger" data-act="reset">Reset to empty</button>`}
      <p>${state.isSample ? 'Clear the sample data and choose how to start.' : 'Or choose a new starting setup. This replaces everything, including your envelopes.'}</p>
      <button class="btn danger" data-act="setup-again">Set up again</button></div>
    <button class="btn" style="margin-top:24px" data-act="story-replay">${welcomeText().replay}</button>`;

/** One of the pages behind the Settings menu, or nothing if there is no such page. */
export const settingsPage = (state, id, today, level = 'strong') => ({
  envelopes: () => page(t.settings.envelopes[0], envelopeSettings(state)),
  features: () => page(t.settings.features[0], featureSettings(state, today)),
  security: () => page(t.settings.security, securitySettings(state, today, level)),
  'start-over': () => page(t.settings.startOver[0], startOver(state)),
  'whats-new': () => page(t.whatsNew.title, whatsNew()),
}[id]?.());

/** Every version and what it changed, newest first. Only shows words from text.js. */
const whatsNew = () => t.whatsNew.versions.map(([version, changes]) => h`<h2>${t.whatsNew.version(version)}</h2>
  <div class="card"><ul style="margin:0;padding-left:20px;list-style:disc">${changes.map((c) => h`<li>${c}</li>`)}</ul></div>`);

export function settings(state, today, version) {
  const { appearance: look, lastBackupAt } = state.settings;
  const row = (to, title, about) => h`<li><button class="row" data-act="go" data-to="${to}"><span class="grow"><span class="title">${title}</span>
    <span class="sub">${about}</span></span><span aria-hidden="true">›</span></button></li>`;
  return h`<h1>Settings</h1>
    <ul class="rows">${row('settings/envelopes', ...t.settings.envelopes)}${row('settings/features', ...t.settings.features)}
      ${row('appearance', t.settings.look, `${THEMES[look.theme]?.name ?? 'Custom'}, ${MODES[look.mode].toLowerCase()}${look.photo ? ', photo background' : ''}`)}
      ${row('settings/security', t.settings.security, t.settings.lastBackup(lastBackupAt ? showDate(lastBackupAt, today) : 'never'))}
      ${row('settings/start-over', ...t.settings.startOver)}</ul>
    <ul class="rows" style="margin-top:24px">${row('help', t.help.title, t.help.about)}<li><button class="row" data-act="go" data-to="settings/whats-new"><span class="grow">${t.whatsNew.open(version)}</span><span aria-hidden="true">›</span></button></li></ul>`;
}

// ---------- Appearance ----------

export function appearance(state, photoReady, deviceIsLight) {
  const look = state.settings.appearance;
  const { mode } = lookColors(look, deviceIsLight);
  const color = (key, label, now, hint) => h`<div><label class="field"><span>${label}</span><input type="color" data-look="${key}" value="${now}"><small>${hint}</small></label>
    ${look[key] ? h`<button class="link" data-act="look" data-key="${key}" data-value="">Use the theme’s color</button>` : ''}</div>`;
  return h`<button class="link" data-act="go" data-to="settings">‹ Settings</button>
    <h1>${t.settings.look}</h1>
    <h2>Theme</h2>
    <div class="card themes">${Object.entries(THEMES).map(([id, t]) => h`<button class="btn" data-act="look" data-key="theme" data-value="${id}" aria-pressed="${id === look.theme}">
      <span class="swatches" style="background:linear-gradient(135deg,${t[mode].bg},${t[mode].to})" aria-hidden="true"><i style="background:${t[mode].accent}"></i></span>${t.name}</button>`)}</div>
    <h2>Light or dark</h2>
    <div class="card presets">${Object.entries(MODES).map(([id, label]) => h`<button class="btn" data-act="look" data-key="mode" data-value="${id}" aria-pressed="${id === look.mode}">${label}</button>`)}</div>
    <h2>Your own colors</h2>
    <div class="card stack">
      ${color('background', 'Background color', look.background ?? THEMES[look.theme]?.[mode].bg ?? '#12141c', look.photo ? 'Hidden behind your photo.' : 'Text gets a solid panel when it would be hard to read.')}
      ${color('accent', 'Accent color', look.accent ?? THEMES[look.theme]?.[mode].accent ?? '#f3e6cd', 'Used for main buttons and links.')}</div>
    <h2>Background photo</h2>
    <div class="card stack">
      <p>The app keeps a smaller copy, encrypted, only on this device. Location and camera details are removed from it.</p>
      <label class="btn" style="position:relative">${look.photo ? 'Choose another photo' : 'Choose a photo'}
        <input type="file" data-photo accept="image/jpeg,image/png,image/webp" style="position:absolute;inset:0;opacity:0;width:100%"></label>
      ${look.photo ? h`${photoReady ? '' : h`<p class="muted small">Your photo could not be opened. Choose it again or remove it.</p>`}
        <label class="field"><span>Dim the photo</span><input type="range" data-look="dim" min="0" max="${MAX_DIM}" step="5" value="${look.dim}"></label>
        <button class="btn danger" data-act="remove-photo">Remove photo</button>` : ''}
      <p class="error" role="alert"></p></div>
    <h2>Start over</h2>
    <div class="card stack"><p>Go back to the look the app came with. Your money and history are not touched.</p>
      <button class="btn" data-act="reset-look">Reset to default</button></div>
    <p class="muted small" style="margin-top:16px">The lock screen always stays plain.</p>`;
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
  const says = (e) => `has ${formatMoney(e.before)} now and would end at ${formatMoney(e.after)}.`;
  const belowTitle = first && (more.length ? 'Envelopes will go below zero' : `${first.name} will go below zero`);
  if (leaving.length) {
    const others = below.filter((e) => !leaving.some((x) => x.id === e.id));
    return {
      title: belowTitle ?? t.protect.title(leaving.map((e) => e.name).join(t.and)),
      message: [...leaving.map((e) => t.protect.leaves(e.name, formatMoney(e.before - e.after), formatMoney(e.before), formatMoney(e.after))),
        ...others.map((e) => `${e.name} ${says(e)}`), ...notes.map((n) => noteText(state, n))].join(' '),
    };
  }
  if (first) return { title: belowTitle, message: [`${more.length ? first.name : 'It'} ${says(first)}`, ...more.map((e) => `${e.name} ${says(e)}`)].join(' ') };
  return notes.length ? { title: noteTitle(notes[0]), message: notes.map((n) => noteText(state, n)).join(' ') } : null;
}

// ---------- Sheets ----------

export const amountField = (cents) => h`<label class="field"><span>Amount</span>
  <input class="money" name="amount" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${cents ? toInput(cents) : ''}"></label>`;
export const noteField = (label, value = '', hint = '') => h`<label class="field"><span>${label}</span>
  <input name="note" value="${value}" maxlength="120" autocomplete="off" placeholder="${hint}"></label>`;
export const dateField = (value, today) => h`<label class="field"><span>Date</span><input type="date" name="date" value="${value}" max="${today}"></label>`;
export const finish = (label) => h`<p class="error" role="alert"></p><button class="btn main">${label}</button>`;
const categoryField = (state, selected) => h`<label class="field"><span>Category</span><select name="categoryId">
  ${state.categories.filter((c) => !c.archived || c.id === selected).map((c) => h`<option value="${c.id}" ${c.id === selected ? h`selected` : ''}>${c.name}</option>`)}</select></label>`;

/** Shows each balance, so it is clear what is left before choosing. */
const envelopeField = (state, selected, label = 'Comes out of', name = 'envelopeId') => h`<label class="field"><span>${label}</span><select name="${name}">
  ${state.envelopes.filter((e) => !e.archived || e.id === selected).map((e) => option(e.id, `${e.name} (${formatMoney(e.balanceCents)})`, selected))}</select></label>`;

export const purchaseSheet = (state, today) => h`${amountField()}${envelopeField(state, defaultPurchaseEnvelope(state))}${placeField(state, defaultPurchaseEnvelope(state))}
  ${noteField('What did it go toward?', '', 'protein bar at gym')}${categoryField(state)}${dateField(today, today)}${finish('Save purchase')}`;

export const moveSheet = (state, env, dir, today) => h`${amountField()}${placeField(state, env.id, { incoming: dir === 'in', from: '' })}
  ${noteField(dir === 'out' && env.withdrawalNeeds ? (env.withdrawalNeeds === 'reason' ? 'Reason' : 'Note') : 'Note (optional)')}
  ${dateField(today, today)}${finish(dir === 'in' ? 'Add money' : 'Take money out')}`;

const moveFields = (state, fromId, toId) => h`${envelopeField(state, fromId, 'From', 'fromId')}${envelopeField(state, toId, 'To', 'toId')}`;

export const transferSheet = (state, fromId, today) => h`${amountField()}
  ${moveFields(state, fromId, activeEnvelopes(state).find((e) => e.id !== fromId)?.id)}${placeField(state, fromId, { from: 'fromId' })}
  ${noteField(getEnvelope(state, fromId).withdrawalNeeds ? 'Note' : 'Note (optional)')}${dateField(today, today)}${finish('Move money')}`;

export const quickSheet = (state, item) => h`
  <label class="field"><span>Name on the button</span><input name="name" value="${item.name ?? ''}" maxlength="30" autocomplete="off" placeholder="Coffee"></label>
  ${amountField(item.amountCents)}${envelopeField(state, item.envelopeId ?? defaultPurchaseEnvelope(state))}${categoryField(state, item.categoryId)}
  ${noteField('Note (optional)', item.note, 'Uses the name if empty')}
  <p class="muted small">Tapping the button adds the purchase right away, dated today. You can undo it. Changes here don’t touch past purchases.</p>
  ${finish(item.id ? 'Save button' : 'Add button')}
  ${item.id ? h`<button type="button" class="btn danger" data-act="delete-quick" data-id="${item.id}">Delete button</button>` : ''}`;

export const leftSheet = (state) => h`<p>Tick the envelopes that hold your spending money. Home adds up what is in them.</p>
  ${activeEnvelopes(state).map((e) => h`<label class="check"><input type="checkbox" name="counted" value="${e.id}" ${leftToSpend(state).envelopes.includes(e) ? h`checked` : ''}>
    <span class="grow">${e.icon} ${e.name}</span><span class="num muted">${formatMoney(e.balanceCents)}</span></label>`)}
  ${finish('Save')}`;

export const affordSheet = (state) => h`<label class="field"><span>How much is it?</span>
    <input class="money" name="amount" data-afford inputmode="decimal" autocomplete="off" placeholder="0.00"></label>
  <label class="field"><span>Which envelope?</span><select name="envelopeId" data-afford>
    ${activeEnvelopes(state).map((e) => option(e.id, `${e.name} (${formatMoney(e.balanceCents)})`, defaultPurchaseEnvelope(state)))}</select></label>
  <div id="afford-result" aria-live="polite">${affordResult(state, defaultPurchaseEnvelope(state), null)}</div>
  <p class="muted small">This only checks. It never changes a balance.</p>`;

/** The answer, updated while typing. `cents` is null until there is a valid amount above zero. */
export function affordResult(state, envelopeId, cents) {
  const env = getEnvelope(state, envelopeId);
  if (!cents) return h`<p class="muted">Enter an amount like 12.50 to see what would be left.</p>`;
  const { afterCents, enough, others } = canAfford(state, envelopeId, cents);
  if (enough) return h`<div class="notice"><strong class="good">Yes.</strong> ${env.name} would have <strong class="num">${formatMoney(afterCents)}</strong> left.</div>`;
  return h`<div class="notice alert"><strong>Not from ${env.name}.</strong> It would go below $0.00, to <strong class="num">${formatMoney(afterCents)}</strong>.</div>
    ${others.length ? h`<h3>These have enough</h3><ul class="parts">${others.map((e) => h`<li><span>${e.icon} ${e.name}</span><span class="num">${formatMoney(e.balanceCents - cents)} left after</span></li>`)}</ul>`
      : h`<p>No single envelope has enough for this.</p>`}`;
}

export function entrySheet(state, entry, today) {
  const env = getEnvelope(state, entry.envelopeId);
  const before = (entry.edits ?? []).map((e) => h`<li class="small muted">${e.voided ? 'Was deleted' : h`Was ${formatMoney(e.amountCents, { plus: true })}, ${showDate(e.date, today)}${
    e.envelopeId && e.envelopeId !== entry.envelopeId ? `, in ${getEnvelope(state, e.envelopeId).name}` : ''}${e.note ? `, “${e.note}”` : ''}`}</li>`);
  const what = { deposit: 'deposit', purchase: 'purchase', transfer: 'transfer', leftover: 'leftover move', payout: 'payout' }[entry.type] ?? 'entry';
  const remove = h`<button type="button" class="btn danger" data-act="void" data-id="${entry.id}">Delete this ${what}</button>`;
  const earlier = before.length ? h`<h3>Earlier versions</h3><ul style="padding-left:18px">${before}</ul>` : '';
  if (isMove(entry)) {
    const { out, into, amountCents } = readMove(state, entry);
    const name = (x) => getEnvelope(state, x.envelopeId).name;
    if (entry.voided) return h`<p class="muted">${TYPE[entry.type]} · ${showDate(entry.date, today)}</p>
      <p>${formatMoney(amountCents)} from ${name(out)} to ${name(into)} was deleted, so it counts as $0.00.</p>${bringBack(entry)}${earlier}`;
    return h`<p class="muted">${TYPE[entry.type]} · ${showDate(entry.date, today)}</p>
      ${amountField(amountCents)}${moveFields(state, out.envelopeId, into.envelopeId)}${placeField(state, out.envelopeId, { from: 'fromId', entry: out })}
      ${entry.type === 'transfer' ? h`${noteField('Note', entry.note)}${dateField(entry.date, today)}` : h`<p class="muted small">It keeps its date, the last day of its budget period.</p>`}
      <p class="muted small">Both envelopes change together.</p>${finish('Save changes')}${remove}${earlier}`;
  }
  return h`<p class="muted">${TYPE[entry.type]} · ${env.name}</p>
    ${entry.voided ? h`<p>This ${what} was deleted, so it counts as $0.00.</p>${bringBack(entry)}` : h`
      ${amountField(entry.amountCents)}${noteField('Note', entry.note)}
      ${canChangeEnvelope(entry) ? envelopeField(state, entry.envelopeId, entry.type === 'deposit' ? 'Goes into' : 'Comes out of') : ''}
      ${canChangeEnvelope(entry) ? placeField(state, entry.envelopeId, { incoming: entry.type === 'deposit', entry }) : ''}
      ${entry.type === 'purchase' ? categoryField(state, entry.categoryId) : ''}${dateField(entry.date, today)}
      ${entry.type === 'payday' ? h`<p class="muted small">This changes only ${env.name}. To redo the whole paycheck, use Undo on the Payday tab.</p>` : ''}
      ${finish('Save changes')}${remove}${hasFeature(state, 'inout') ? undoAllPart(state, entry) : ''}`}
    ${earlier}`;
}

const bringBack = (entry) => h`<button type="button" class="btn main" data-act="bring-back" data-id="${entry.id}">Bring it back</button>`;

export function envelopeSheet(state, env, colors, icons) {
  const rule = env.rule ?? { type: 'none' };
  return h`<label class="field"><span>Name</span><input name="name" value="${env.name}" maxlength="40" autocomplete="off"></label>
    <fieldset><legend>Icon</legend><div class="picker">${[...new Set([...icons, env.icon])].map((i) => h`
      <label><input type="radio" name="icon" value="${i}" ${i === env.icon ? h`checked` : ''}><span>${i}</span></label>`)}</div></fieldset>
    ${colorPicker(colors, env.color)}
    <label class="field"><span>Target (optional)</span><input name="target" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${env.targetCents ? toInput(env.targetCents) : ''}"></label>
    <label class="check"><input type="checkbox" name="spendable" ${env.countsTowardSpendable ? h`checked` : ''}> Count in Left to spend</label>
    <label class="field"><span>Taking money out</span><select name="needs">
      ${option('', 'Note is optional', env.withdrawalNeeds ?? '')}${option('note', 'Needs a note', env.withdrawalNeeds)}${option('reason', 'Needs a reason', env.withdrawalNeeds)}</select></label>
    ${hasFeature(state, 'protect') ? h`<label class="check"><input type="checkbox" name="protected" ${env.protected ? h`checked` : ''}> ${t.protect.tick}</label>` : ''}
    ${hasFeature(state, 'cash') ? keptField(env.id ? env : newKept(state)) : ''}
    ${hasFeature(state, 'payday') ? h`<label class="field"><span>On payday</span><select name="ruleType">
      ${option('none', 'Add nothing', rule.type)}${option('fixed', 'Add a fixed amount', rule.type)}${option('ask', 'Ask me how much', rule.type)}${option('remainder', 'Add everything left over', rule.type)}</select></label>
    <div class="stack" data-when="ruleType:fixed">
      <label class="field"><span>Amount each payday</span><input name="ruleAmount" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${rule.amountCents ? toInput(rule.amountCents) : ''}"></label>
      <label class="check"><input type="checkbox" name="cap" ${rule.capAtTarget ? h`checked` : ''}> Stop at the target</label>
      <label class="field"><span>When it’s full, send the extra to</span><select name="overflow">
        ${option('', 'Whatever gets the leftovers', rule.overflowToId ?? '')}
        ${activeEnvelopes(state).filter((e) => e.id !== env.id).map((e) => option(e.id, e.name, rule.overflowToId))}</select></label></div>` : ''}
    <p class="muted small">Changes apply from now on. Past history stays the same.</p>
    ${finish(env.id ? 'Save envelope' : 'Add envelope')}
    ${env.id ? h`<button type="button" class="btn danger" data-act="archive" data-id="${env.id}">Archive envelope</button>` : ''}`;
}

export const categorySheet = (category, colors) => h`
  <label class="field"><span>Name</span><input name="name" value="${category.name}" maxlength="30" autocomplete="off"></label>
  ${colorPicker(colors, category.color)}
  ${category.id ? h`<label class="check"><input type="checkbox" name="archived" ${category.archived ? h`checked` : ''}> Hide from new purchases</label>` : ''}
  ${finish(category.id ? 'Save category' : 'Add category')}`;

export const payoutSheet = (state, payout) => h`
  <label class="field"><span>Name</span><input name="name" value="${payout.name}" maxlength="40" autocomplete="off" placeholder="What is it for?"></label>
  ${amountField(payout.amountCents)}
  ${dayField('dayOfMonth', 'Day of the month', payout.dayOfMonth)}
  <label class="field"><span>Comes out of</span><select name="envelopeId">
    ${activeEnvelopes(state).map((e) => h`<option value="${e.id}" ${e.id === payout.envelopeId ? h`selected` : ''}>${e.name}</option>`)}</select></label>
  <p class="muted small">It happens every month, weekends included. In shorter months, a late day moves to the last day. Days already past, and today, are not charged.</p>
  ${finish(payout.id ? 'Save payout' : 'Add payout')}
  ${payout.id ? h`<button type="button" class="btn danger" data-act="delete-payout" data-id="${payout.id}">Delete payout</button>` : ''}`;

export const scheduleSheet = (state, today) => h`${scheduleFields(state.settings.paySchedule, today, hasFeature(state, 'payday'))}${finish('Save schedule')}`;

export const resetSheet = (state) => h`${resetFields(state.settings.reset)}${finish('Save')}`;

/** What the move would do, in words. Shown before anything is saved and updated while typing. */
export function leftoverPreview(state, { fromId }, cents, toId) {
  const from = getEnvelope(state, fromId);
  if (!toId) return h`<strong>${formatMoney(cents)} is left in ${from.name}.</strong> Choose where it goes, or leave it.`;
  return h`<strong>${formatMoney(cents)} leftover will move to ${getEnvelope(state, toId).name}.</strong>
    ${from.name} will have ${formatMoney(from.balanceCents - cents)}.`;
}

export function leftoverSheet(state, pending) {
  const { period, fromId, toId, leftoverCents, suggestedCents, latePayCents } = pending;
  const dates = h`<p class="muted">${range(period)}</p>`;
  const choices = leftoverChoices(state);
  const keep = (label, main) => h`<button type="button" class="btn ${main ? 'main' : ''}" data-act="leftover-keep">${label}</button>`;
  if (!fromId) {
    return h`${dates}<p>You don’t have a main spending envelope, so there is no leftover to move. Your money can stay where it is.</p>
      ${keep('Leave everything where it is', true)}<button type="button" class="btn" data-act="go" data-to="settings/envelopes">Choose one in Settings</button>`;
  }
  const from = getEnvelope(state, fromId);
  if (!choices.length) {
    return h`${dates}<p><strong>${formatMoney(leftoverCents)} is left in ${from.name}.</strong> It is your only envelope, so the money can stay where it is.</p>
      ${keep(`Leave it in ${from.name}`, true)}`;
  }
  return h`${dates}<p id="leftover-preview" aria-live="polite">${leftoverPreview(state, pending, suggestedCents, toId)}</p>
    ${latePayCents ? h`<p class="notice" style="margin-bottom:0">This includes ${formatMoney(latePayCents)} from a paycheck in the last days of the ${periodWord(state)}. If it is meant for the new one, move less.</p>` : ''}
    <label class="field"><span>Move it to</span><select name="toId" data-leftover>${toId ? '' : option('', 'Choose an envelope', '')}${choices.map((e) => option(e.id, e.name, toId))}</select></label>
    <label class="field"><span>Amount to move</span><input class="money" name="amount" data-leftover inputmode="decimal" autocomplete="off" value="${toInput(suggestedCents)}">
      <small>Up to ${formatMoney(leftoverCents)}, everything left from the ${periodWord(state)}.</small></label>
    ${finish('Move it')}${keep(`Leave it in ${from.name}`)}`;
}
