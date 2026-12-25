// Each function turns saved data into the HTML for one screen. Nothing here changes data.

import { h } from './html.js';
import { formatMoney, toInput } from './money.js';
import { WEEKDAYS, addDays, describeSchedule, nextPayday, shortDate, showDate, weekOf } from './dates.js';
import { FEATURES, colorPicker, dayField, resetFields, scheduleFields } from './gate.js';
import {
  activeEnvelopes, findPurchases, getEnvelope, hasFeature, lastLeftover, listPaydays, nextPayoutDate, payoutIsPaused, sortedHistory, spendableTotal, summarize, weeklyLeftover,
} from './engine.js';

const TYPE = { deposit: 'Money in', withdrawal: 'Money out', purchase: 'Purchase', payday: 'Payday', payout: 'Recurring payout', leftover: 'Weekly reset' };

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

const icon = (env) => h`<span class="icon" style="--c:${env.color}" aria-hidden="true">${env.icon}</span>`;

function entryRow(state, entry, today, { showEnvelope = true } = {}) {
  const env = getEnvelope(state, entry.envelopeId);
  const category = state.categories.find((c) => c.id === entry.categoryId);
  const facts = [showDate(entry.date, today), showEnvelope && env.name, category?.name ?? TYPE[entry.type]].filter(Boolean);
  return h`<li><button class="row ${entry.voided ? 'void' : ''}" data-act="entry" data-id="${entry.id}">
    ${icon(env)}
    <span class="grow">
      <span class="title">${entry.note || TYPE[entry.type]}</span>
      <span class="sub">${facts.join(' · ')}
        ${entry.voided ? h`<span class="tag">canceled</span>` : entry.edited ? h`<span class="tag">edited</span>` : ''}
        ${entry.sample ? h`<span class="tag">sample</span>` : ''}
        ${entry.shortfallCents && !entry.edited ? h`<span class="bad">short by ${formatMoney(entry.shortfallCents)}</span>` : ''}</span>
    </span>
    <span class="num ${entry.amountCents > 0 ? 'good' : ''}">${formatMoney(entry.amountCents, { plus: true })}</span>
  </button></li>`;
}

export function home(state, today) {
  const envelopes = activeEnvelopes(state);
  const spendingId = state.settings.spendingEnvelopeId;
  const main = spendingId && getEnvelope(state, spendingId);
  const counted = envelopes.filter((e) => e.countsTowardSpendable);
  const below = envelopes.filter((e) => e.balanceCents < 0);
  const recent = sortedHistory(state).slice(0, 5);
  const waiting = weeklyLeftover(state, today);
  return h`
    ${state.isSample ? h`<div class="notice"><strong>This is sample data.</strong> The numbers are made up so you can look around.
      <br><button class="link" data-act="go" data-to="settings">Reset to empty in Settings</button></div>` : ''}
    ${!state.isSample && !state.settings.lastBackupAt ? h`<div class="notice"><strong>These numbers have no backup yet.</strong>
      <br><button class="link" data-act="go" data-to="settings">Save one in Settings</button></div>` : ''}
    ${waiting && (waiting.leftoverCents || !waiting.fromId) ? h`<div class="notice"><strong>Your budget week is over.</strong>
      <br><button class="link" data-act="leftover">${waiting.leftoverCents ? h`Decide about ${formatMoney(waiting.leftoverCents)} left over` : 'Finish the week'}</button></div>` : ''}
    ${below.map((e) => h`<div class="notice alert"><strong>${e.name} is below zero.</strong>
      It is short by <span class="num">${formatMoney(-e.balanceCents)}</span>.</div>`)}
    <section class="hero">
      ${main ? h`<h1 class="muted" style="font-size:17px;letter-spacing:0;margin:0">${main.name}</h1>
        <span class="big num ${main.balanceCents < 0 ? 'bad' : ''}">${formatMoney(main.balanceCents)}</span>` : h`<h1>Home</h1>`}
      ${hasFeature(state, 'payday') ? h`<p class="muted small" style="margin:4px 0 14px">Next payday: ${showDate(nextPayday(state.settings.paySchedule, today), today)}</p>` : ''}
      ${envelopes.length ? h`<div class="total"><span>Spendable total<br><span class="muted small">${counted.map((e) => e.name).join(', ') || 'No envelopes are marked spendable'}</span></span>
        <strong class="num">${formatMoney(spendableTotal(state))}</strong></div>` : ''}
      ${main ? h`<button class="btn main" data-act="purchase">Add purchase</button>`
        : envelopes.length ? h`<button class="btn main" data-act="go" data-to="spending">Set up spending</button>` : ''}
    </section>
    <h2 style="margin-top:8px">Envelopes</h2>
    ${envelopes.length ? '' : h`<div class="card stack"><p>An envelope holds money for one purpose, such as groceries or a trip.</p>
      <button class="btn main" data-act="edit-envelope">Add your first envelope</button></div>`}
    <div class="envelopes">${envelopes.map((e) => h`
      <button class="envelope" style="--c:${e.color}" data-act="go" data-to="envelope/${e.id}">
        <span class="emoji" aria-hidden="true">${e.icon}</span>
        <span class="name">${e.name}</span>
        <span class="amount num ${e.balanceCents < 0 ? 'bad' : ''}">${formatMoney(e.balanceCents)}</span>
        ${meter(e)}
      </button>`)}</div>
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
  return h`
    <button class="link" data-act="go" data-to="home">‹ Home</button>
    <section class="hero" style="padding-bottom:12px">
      <h1 style="margin:4px 0 0">${e.icon} ${e.name}</h1>
      <span class="big num ${e.balanceCents < 0 ? 'bad' : ''}">${formatMoney(e.balanceCents)}</span>
      ${meter(e)}
      <p class="muted" style="margin:8px 0 14px">${hasFeature(state, 'payday') ? h`${describeRule(state, e)}. ` : ''}${e.countsTowardSpendable ? 'Counts as spendable.' : 'Not counted as spendable.'}</p>
      ${e.archived ? h`<p class="tag">archived</p>` : h`<div class="pair">
        <button class="btn main" data-act="move" data-id="${id}" data-dir="in">Add money</button>
        <button class="btn" data-act="move" data-id="${id}" data-dir="out">Take money out</button></div>`}
    </section>
    <h2>History</h2>
    ${entries.length ? h`<ul class="rows">${entries.slice(0, limit).map((x) => entryRow(state, x, today, { showEnvelope: false }))}</ul>`
      : h`<div class="card muted">No history yet.</div>`}
    ${entries.length > limit ? h`<button class="btn" style="margin-top:12px" data-act="more">Show older entries</button>` : ''}`;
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
          ${p.voided ? '' : h`<button class="link" data-act="undo-payday" data-id="${p.groupId}">Undo</button>`}</div></li>`)}</ul>` : ''}`;
  }

  const title = h`<h1>${formatMoney(form.payCents)} paycheck</h1>`;
  if (form.step === 'ask') {
    const asks = activeEnvelopes(state).filter((e) => e.rule?.type === 'ask');
    return h`${title}<form class="card stack" data-form="pay-ask" novalidate>
      <p class="muted">${plan.availableCents > 0
        ? h`After the fixed amounts you have <strong class="num">${formatMoney(plan.availableCents)}</strong> left to split.`
        : 'The fixed amounts use up this whole check. Leave this at 0 unless you want to give another envelope less.'}</p>
      ${asks.map((e) => h`<label class="field"><span>How much goes to ${e.name} this week?</span>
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

export function weekChoices(state, today) {
  const startsOn = state.settings.weekStartsOn;
  const current = weekOf(today, startsOn).start;
  const starts = new Set([current, addDays(current, -7)]);
  state.history.forEach((x) => { if (x.type === 'purchase') starts.add(weekOf(x.date, startsOn).start); });
  return [...starts].sort().reverse().map((start) => {
    const range = `${shortDate(start)} to ${shortDate(addDays(start, 6))}`;
    const name = start === current ? 'This week' : start === addDays(current, -7) ? 'Last week' : '';
    return { start, label: name ? `${name} (${range})` : range };
  });
}

export function spending(state, filter, today) {
  if (!state.settings.spendingEnvelopeId) {
    return h`<h1>Spending</h1><div class="card stack">${activeEnvelopes(state).length ? h`
      <p>Choose the envelope your purchases come out of. You can change it later in Settings.</p>${spendingFrom(state)}` : h`
      <p>Add an envelope first. Your purchases will come out of it.</p>
      <button class="btn main" data-act="edit-envelope">Add envelope</button>`}</div>`;
  }
  const env = getEnvelope(state, state.settings.spendingEnvelopeId);
  const moved = hasFeature(state, 'reset') && lastLeftover(state, today);
  return h`<h1>Spending</h1>
    <div class="card" style="display:flex;align-items:center;gap:12px;margin-bottom:12px">${icon(env)}
      <span class="grow">${env.name}</span><strong class="num ${env.balanceCents < 0 ? 'bad' : ''}" style="font-size:22px">${formatMoney(env.balanceCents)}</strong></div>
    <button class="btn main" data-act="purchase">Add purchase</button>
    ${moved ? h`<div class="card" style="display:flex;align-items:center;gap:12px;margin-top:12px"><span class="grow">Weekly leftover:
      ${formatMoney(moved.amountCents)} moved to ${getEnvelope(state, moved.envelopeId).name}</span>
      <button class="link" data-act="undo-leftover" data-id="${moved.groupId}">Undo</button></div>` : ''}
    <div class="stack" style="margin-top:20px">
      ${hasFeature(state, 'weekly') ? h`<label class="field"><span>Week</span><select data-filter="week">
        ${weekChoices(state, today).map((w) => h`<option value="${w.start}" ${filter.week === w.start ? h`selected` : ''}>${w.label}</option>`)}
        <option value="" ${filter.week ? '' : h`selected`}>All weeks</option></select></label>` : ''}
      <label class="field"><span>Category</span><select data-filter="categoryId"><option value="">All categories</option>
        ${state.categories.map((c) => h`<option value="${c.id}" ${filter.categoryId === c.id ? h`selected` : ''}>${c.name}</option>`)}</select></label>
      <label class="field"><span>Search notes</span><input type="search" data-filter="search" placeholder="protein bar" value="${filter.search}" enterkeyhint="search"></label>
    </div>
    <div id="spending-results">${spendingResults(state, filter, today)}</div>`;
}

const spendingFrom = (state) => h`<label class="field"><span>Purchases come out of</span><select data-setting="spendingEnvelopeId">
  <option value="">None chosen</option>
  ${activeEnvelopes(state).map((e) => h`<option value="${e.id}" ${state.settings.spendingEnvelopeId === e.id ? h`selected` : ''}>${e.name}</option>`)}</select></label>`;

export function spendingResults(state, filter, today) {
  const week = filter.week ? { start: filter.week, end: addDays(filter.week, 6) } : null;
  const found = findPurchases(state, { ...filter, week });
  const { totalCents, byCategory } = summarize(state, found);
  return h`<h2>${week ? 'Weekly summary' : 'Summary'}</h2>
    <div class="card"><span class="muted">Total spent</span>
      <div class="num" style="font-size:30px;font-weight:700">${formatMoney(totalCents)}</div>
      ${byCategory.map(({ category, cents }) => h`<div class="bar"><div><span>${category.name}</span><span class="num">${formatMoney(cents)}</span></div>
        <div class="meter" style="--c:${category.color}"><i style="width:${percent(cents, totalCents)}%"></i></div></div>`)}</div>
    <h2>Purchases</h2>
    ${found.length ? h`<ul class="rows">${found.slice(0, 200).map((x) => entryRow(state, x, today, { showEnvelope: false }))}</ul>
      ${found.length > 200 ? h`<p class="muted small center" style="margin-top:10px">Showing the newest 200. Search to see others.</p>` : ''}`
      : h`<div class="card muted">No purchases match. Try clearing the filters.</div>`}`;
}

// ---------- Settings ----------

export function settings(state, today, version) {
  const active = activeEnvelopes(state);
  // A switched-off cushion is listed only if it has history worth looking back at.
  const archived = state.envelopes.filter((e) => e.archived && (!e.cushion || state.history.some((x) => x.envelopeId === e.id)));
  const on = (name) => hasFeature(state, name);
  const { settings: s } = state;
  return h`<h1>Settings</h1>
    <h2>Envelopes</h2>
    <ul class="rows">${active.map((e, i) => h`<li style="display:flex;align-items:center;padding-right:6px">
      <button class="row grow" data-act="edit-envelope" data-id="${e.id}">${icon(e)}<span class="grow"><span class="title">${e.name}</span>
        ${on('payday') ? h`<span class="sub">${describeRule(state, e)}</span>` : ''}</span></button>
      <button class="move" data-act="reorder" data-id="${e.id}" data-dir="-1" aria-label="Move ${e.name} up" ${i === 0 ? h`disabled` : ''}>↑</button>
      <button class="move" data-act="reorder" data-id="${e.id}" data-dir="1" aria-label="Move ${e.name} down" ${i === active.length - 1 ? h`disabled` : ''}>↓</button></li>`)}</ul>
    <button class="btn" style="margin-top:12px" data-act="edit-envelope">Add envelope</button>
    ${archived.length ? h`<h2>Archived envelopes</h2><ul class="rows">${archived.map((e) => h`<li style="display:flex;padding-right:16px">
      <button class="row grow" data-act="go" data-to="envelope/${e.id}">${icon(e)}<span class="grow">${e.name}</span></button>
      <button class="link" data-act="unarchive" data-id="${e.id}">Bring back</button></li>`)}</ul>` : ''}

    <h2>Features</h2>
    <div class="card">${Object.entries(FEATURES).map(([id, [name, about]]) => h`<label class="check" style="padding:6px 0">
      <input type="checkbox" data-feature="${id}" ${on(id) ? h`checked` : ''}><span>${name}<br><span class="muted small">${about}</span></span></label>`)}</div>

    ${on('payday') ? h`<h2>Payday</h2>
    <ul class="rows"><li><button class="row" data-act="edit-schedule"><span class="grow"><span class="title">Pay schedule</span>
      <span class="sub">You get paid ${describeSchedule(s.paySchedule)}. Next: ${showDate(nextPayday(s.paySchedule, today), today)}</span></span></button></li></ul>` : ''}

    ${on('reset') ? h`<h2>Weekly reset</h2>
    <ul class="rows"><li><button class="row" data-act="edit-reset"><span class="grow"><span class="title">Amount to offer</span>
      <span class="sub">${s.reset.mode === 'fixed' ? `Up to ${formatMoney(s.reset.amountCents)} of what’s left` : 'Everything left over'}. ${
        !s.spendingEnvelopeId ? 'Choose where purchases come out of, or nothing will move.' : !on('cushion') ? 'Turn on Money Cushion, or nothing will move.' : 'You confirm it each week.'}</span></span></button></li></ul>` : ''}

    ${on('payouts') ? h`<h2>Recurring payouts</h2>
    ${state.scheduledPayouts.length ? h`<ul class="rows" style="margin-bottom:12px">${state.scheduledPayouts.map((p) => h`<li><button class="row" data-act="edit-payout" data-id="${p.id}"><span class="grow">
      <span class="title">${p.name}</span><span class="sub">${payoutIsPaused(state, p) ? 'Paused, because its envelope is archived. Tap to choose another.'
        : !p.amountCents ? 'No amount yet. Tap to set it up.' : `From ${getEnvelope(state, p.envelopeId).name}. Next: ${showDate(nextPayoutDate(p), today)}`}</span></span>
      <span class="num">${formatMoney(p.amountCents)}</span></button></li>`)}</ul>` : ''}
    ${active.length ? h`<button class="btn" data-act="edit-payout">Add recurring payout</button>` : h`<div class="card muted">Add an envelope first.</div>`}` : ''}

    <h2>Spending categories</h2>
    <ul class="rows">${state.categories.map((c) => h`<li><button class="row" data-act="edit-category" data-id="${c.id}">
      <span class="dot" style="--c:${c.color}"></span><span class="grow">${c.name}</span>${c.archived ? h`<span class="tag">hidden</span>` : ''}</button></li>`)}</ul>
    <button class="btn" style="margin-top:12px" data-act="edit-category">Add category</button>

    <h2>Preferences</h2>
    <div class="card stack">${spendingFrom(state)}
      ${on('weekly') ? h`<label class="field"><span>Weeks start on</span><select data-setting="weekStartsOn">
        ${WEEKDAYS.map((d, i) => h`<option value="${i}" ${s.weekStartsOn === i ? h`selected` : ''}>${d}</option>`)}</select>
        <small>Used for the weekly spending summary.</small></label>` : ''}</div>

    <h2>Security</h2>
    <div class="card stack"><p>The app locks after 2 minutes without a tap, and each time you open it.</p>
      <button class="btn" data-act="lock">Lock now</button>
      <button class="btn" data-act="change-passcode">Change passcode</button></div>

    <h2>Backup</h2>
    <div class="card stack">
      <p>Your data lives only on this device. Save an encrypted backup now and then, because losing the phone or deleting the app deletes the data.</p>
      <p class="muted small">A backup opens with the passcode you had when you made it. Last backup: ${s.lastBackupAt ? showDate(s.lastBackupAt, today) : 'never'}</p>
      <button class="btn main" data-act="backup">Save encrypted backup</button>
      <label class="btn" style="position:relative">Restore from a file
        <input type="file" data-restore accept=".json,application/json" style="position:absolute;inset:0;opacity:0;width:100%"></label></div>

    <h2>Start over</h2>
    <div class="card stack">
      ${state.isSample ? '' : h`<p>Clear every balance and all history, but keep your envelopes, rules and categories.</p>
        <button class="btn danger" data-act="reset">Reset to empty</button>`}
      <p>${state.isSample ? 'Clear the sample data and choose how to start.' : 'Or choose a new starting setup. This replaces everything, including your envelopes.'}</p>
      <button class="btn danger" data-act="setup-again">Set up again</button></div>
    <p class="muted small center" style="margin-top:24px">Version ${version}</p>`;
}

// ---------- Sheets ----------

const amountField = (cents) => h`<label class="field"><span>Amount</span>
  <input class="money" name="amount" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${cents ? toInput(cents) : ''}"></label>`;
const noteField = (label, value = '', hint = '') => h`<label class="field"><span>${label}</span>
  <input name="note" value="${value}" maxlength="120" autocomplete="off" placeholder="${hint}"></label>`;
const dateField = (value, today) => h`<label class="field"><span>Date</span><input type="date" name="date" value="${value}" max="${today}"></label>`;
const finish = (label) => h`<p class="error" role="alert"></p><button class="btn main">${label}</button>`;
const categoryField = (state, selected) => h`<label class="field"><span>Category</span><select name="categoryId">
  ${state.categories.filter((c) => !c.archived || c.id === selected).map((c) => h`<option value="${c.id}" ${c.id === selected ? h`selected` : ''}>${c.name}</option>`)}</select></label>`;

export const purchaseSheet = (state, today) => h`${amountField()}
  ${noteField('What did it go toward?', '', 'protein bar at gym')}${categoryField(state)}${dateField(today, today)}${finish('Save purchase')}`;

export const moveSheet = (env, dir, today) => h`${amountField()}
  ${noteField(dir === 'out' && env.withdrawalNeeds ? (env.withdrawalNeeds === 'reason' ? 'Reason' : 'Note') : 'Note (optional)')}
  ${dateField(today, today)}${finish(dir === 'in' ? 'Add money' : 'Take money out')}`;

export function entrySheet(state, entry, today) {
  const env = getEnvelope(state, entry.envelopeId);
  const before = (entry.edits ?? []).map((e) => h`<li class="small muted">Was ${formatMoney(e.amountCents, { plus: true })}, ${showDate(e.date, today)}${e.note ? `, “${e.note}”` : ''}</li>`);
  if (entry.type === 'leftover' && !entry.voided) {
    return h`<p class="muted">${TYPE.leftover} · ${env.name} · ${showDate(entry.date, today)}</p>
      <p>${formatMoney(Math.abs(entry.amountCents))} of unspent money moved into your cushion.</p>
      <button type="button" class="btn danger" data-act="undo-leftover" data-id="${entry.groupId}">Undo weekly leftover</button>`;
  }
  return h`<p class="muted">${TYPE[entry.type]} · ${env.name}</p>
    ${entry.voided ? h`<p>This entry was canceled, so it counts as $0.00.</p>` : h`
      ${amountField(entry.amountCents)}${noteField('Note', entry.note)}
      ${entry.type === 'purchase' ? categoryField(state, entry.categoryId) : ''}${dateField(entry.date, today)}
      ${entry.type === 'payday' ? h`<p class="muted small">This changes only ${env.name}. To redo the whole paycheck, use Undo on the Payday tab.</p>` : ''}
      ${finish('Save changes')}<button type="button" class="btn danger" data-act="void" data-id="${entry.id}">Cancel this entry</button>`}
    ${before.length ? h`<h3>Earlier versions</h3><ul style="padding-left:18px">${before}</ul>` : ''}`;
}

export function envelopeSheet(state, env, colors, icons) {
  const rule = env.rule ?? { type: 'none' };
  const option = (value, label, current) => h`<option value="${value}" ${value === current ? h`selected` : ''}>${label}</option>`;
  return h`<label class="field"><span>Name</span><input name="name" value="${env.name}" maxlength="40" autocomplete="off"></label>
    <fieldset><legend>Icon</legend><div class="picker">${[...new Set([...icons, env.icon])].map((i) => h`
      <label><input type="radio" name="icon" value="${i}" ${i === env.icon ? h`checked` : ''}><span>${i}</span></label>`)}</div></fieldset>
    ${colorPicker(colors, env.color)}
    <label class="field"><span>Target (optional)</span><input name="target" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${env.targetCents ? toInput(env.targetCents) : ''}"></label>
    <label class="check"><input type="checkbox" name="spendable" ${env.countsTowardSpendable ? h`checked` : ''}> Count in Spendable total</label>
    <label class="field"><span>Taking money out</span><select name="needs">
      ${option('', 'Note is optional', env.withdrawalNeeds ?? '')}${option('note', 'Needs a note', env.withdrawalNeeds)}${option('reason', 'Needs a reason', env.withdrawalNeeds)}</select></label>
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

export const scheduleSheet = (state, today) => h`${scheduleFields(state.settings.paySchedule, today)}${finish('Save schedule')}`;

export const resetSheet = (state) => h`${resetFields(state.settings.reset)}${finish('Save')}`;

/** What the weekly move would do, in words. Shown before anything is saved and updated while typing. */
export function leftoverPreview(state, { fromId, toId }, cents) {
  const from = getEnvelope(state, fromId);
  return h`<strong>${formatMoney(cents)} leftover will move to ${getEnvelope(state, toId).name}.</strong>
    ${from.name} will have ${formatMoney(from.balanceCents - cents)}.`;
}

export function leftoverSheet(state, pending) {
  const { week, fromId, toId, leftoverCents, suggestedCents } = pending;
  const dates = h`<p class="muted">${shortDate(week.start)} to ${shortDate(week.end)}</p>`;
  const keep = (label, main) => h`<button type="button" class="btn ${main ? 'main' : ''}" data-act="leftover-keep">${label}</button>`;
  if (!fromId) {
    return h`${dates}<p>You haven’t chosen an envelope for purchases, so there is no leftover to move. Your money can stay where it is.</p>
      ${keep('Leave everything where it is', true)}<button type="button" class="btn" data-act="go" data-to="spending">Choose an envelope</button>`;
  }
  const from = getEnvelope(state, fromId);
  if (!toId) {
    return h`${dates}<p><strong>${formatMoney(leftoverCents)} is left in ${from.name}.</strong> There is no separate Money Cushion to move it to, so it can stay where it is.</p>
      ${keep(`Leave it in ${from.name}`, true)}
      ${hasFeature(state, 'cushion') ? '' : h`<button type="button" class="btn" data-act="leftover-cushion">Turn on Money Cushion</button>`}`;
  }
  return h`${dates}<p id="leftover-preview" aria-live="polite">${leftoverPreview(state, pending, suggestedCents)}</p>
    <label class="field"><span>Amount to move</span><input class="money" name="amount" data-leftover inputmode="decimal" autocomplete="off" value="${toInput(suggestedCents)}">
      <small>Up to ${formatMoney(leftoverCents)}, everything left from the week.</small></label>
    ${finish('Move it')}${keep(`Leave it in ${from.name}`)}`;
}
