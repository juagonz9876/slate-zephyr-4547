// Screens and forms for "I owe". Every word comes from text.js.

import { showDate } from './dates.js';
import { activeDebts, datesOf, getDebt, nextDate, suggestPayment, sumsOf, totalIOwe, undated } from './debts.js';
import { placeField } from './cash-views.js';
import { getEnvelope } from './engine.js';
import { backLink, h } from './html.js';
import { formatMoney, toInput } from './money.js';
import { t } from './text.js';
import { amountField, dateField, finish, option } from './views.js';

const d = t.debts;
const field = (label, inside, help = '') => h`<label class="field"><span>${label}</span>${inside}${help ? h`<small>${help}</small>` : ''}</label>`;

/** Never looks full before it is. */
function bar({ totalCents }, left) {
  const done = Math.floor(((totalCents - left) * 100) / totalCents);
  return h`<span class="meter" style="display:block;--c:var(--good)" role="img" aria-label="${d.done(done)}"><i style="width:${done}%"></i></span>`;
}
const progress = (debt, { paid, forgiven }) => d.progress(formatMoney(paid), formatMoney(debt.totalCents), forgiven ? formatMoney(forgiven) : '');

/** The next payment date, or that a passed one isn't marked paid. The app never assumes a payment happened. */
function nextLine(debt, today) {
  const next = nextDate(debt);
  if (!next) return '';
  return next.date < today ? h`<span class="sub bad">${d.notMarked(formatMoney(next.left), showDate(next.date, today))}</span>`
    : h`<span class="sub">${d.next(formatMoney(next.left), showDate(next.date, today))}</span>`;
}

// ---------- I owe ----------

function debtCard(debt, today) {
  const sums = sumsOf(debt);
  return h`<div class="card debt ${debt.voided ? 'void' : ''}"><button class="row" data-act="go" data-to="debt/${debt.id}"><span class="grow">
      <span class="title">${debt.name}${debt.voided ? h` <span class="tag">${t.deleted}</span>` : ''}</span>
      <span class="sub">${progress(debt, sums)}</span>${debt.voided ? '' : nextLine(debt, today)}${bar(debt, sums.left)}</span>
      <span class="num amount-side"><strong>${formatMoney(sums.left)}</strong><span class="sub">${d.left}</span></span></button>
    ${sums.left && !debt.voided ? h`<button class="btn" data-act="debt-pay" data-id="${debt.id}" aria-label="${t.labelFor(d.paid, debt.name)}">${d.paid}</button>` : ''}</div>`;
}

export function iOwe(state, today) {
  const open = activeDebts(state).filter((x) => sumsOf(x).left);
  const rest = state.debts.filter((x) => !open.includes(x)).reverse();
  return h`${backLink('home', t.home)}
    <section class="hero"><h1>${d.title}</h1><p class="muted">${t.totalOwed}</p>
      <span class="big num">${formatMoney(totalIOwe(state))}</span>
      <button class="btn main" style="margin-top:14px" data-act="debt-new">${d.add}</button></section>
    ${open.length ? open.map((x) => debtCard(x, today)) : h`<div class="card muted">${rest.length ? d.allDone : d.empty}</div>`}
    ${rest.length ? h`<details class="fold"><summary>${d.finished(rest.length)}</summary>${rest.map((x) => debtCard(x, today))}</details>` : ''}`;
}

// ---------- One debt ----------

const entryName = (state, x) => (x.kind === 'forgiven' ? d.forgiven : x.envelopeId ? d.paidFrom(getEnvelope(state, x.envelopeId).name) : d.paidBefore);

export function debtPage(state, id, today) {
  const debt = getDebt(state, id);
  const sums = sumsOf(debt);
  const dates = datesOf(debt);
  const loose = undated(debt);
  const entries = debt.entries.map((x, i) => ({ x, i })).sort((a, b) => (a.x.date === b.x.date ? b.i - a.i : a.x.date < b.x.date ? 1 : -1)).map(({ x }) => x);
  const dateRow = (x) => h`<li class="row"><span class="grow"><span class="title">${showDate(x.date, today)}</span></span>
      <span class="num amount-side">${formatMoney(x.cents)}<span class="sub ${x.left && x.date < today ? 'bad' : ''}">${!x.left ? d.covered
        : x.left < x.cents ? t.left(formatMoney(x.left)) : x.date < today ? d.notMarkedShort : d.open}</span></span></li>`;
  const row = (x) => {
    const inside = h`<span class="grow"><span class="title">${entryName(state, x)}</span><span class="sub">${showDate(x.date, today)}
        ${x.voided ? h`<span class="tag">${t.deleted}</span>` : x.edited ? h`<span class="tag">${t.edited}</span>` : ''}</span></span><span class="num">${formatMoney(x.amountCents)}</span>`;
    return debt.voided ? h`<li class="row void">${inside}</li>` : h`<li><button class="row ${x.voided ? 'void' : ''}" data-act="debt-entry" data-id="${x.id}">${inside}</button></li>`;
  };
  return h`${backLink('i-owe', d.back)}
    <section class="hero"><h1>${debt.name}</h1><p class="muted">${debt.voided ? d.deletedNote : d.leftToPay}</p>
      <span class="big num">${formatMoney(sums.left)}</span>
      <p class="muted">${progress(debt, sums)}</p>${bar(debt, sums.left)}
      ${debt.cash ? h`<p class="muted" style="margin-top:8px">${d.cashWent(formatMoney(debt.cash.cents), getEnvelope(state, debt.cash.envelopeId).name)}</p>` : ''}
      ${debt.voided ? h`<button class="btn main" style="margin-top:14px" data-act="debt-back" data-id="${id}">${t.bringBack}</button>`
        : h`<div class="pair" style="margin-top:14px">${sums.left ? h`<button class="btn main" data-act="debt-pay" data-id="${id}">${d.paid}</button>
          <button class="btn" data-act="debt-forgive" data-id="${id}">${d.forgiven}</button>` : ''}
          <button class="btn" data-act="debt-edit" data-id="${id}">${d.edit}</button></div>`}</section>
    ${dates.length ? h`<h2>${d.dates}</h2><ul class="rows">${dates.map(dateRow)}
      ${loose ? h`<li class="row"><span class="grow">${d.noDate}</span><span class="num">${formatMoney(loose)}</span></li>` : ''}</ul>` : ''}
    <h2>${d.entries}</h2>
    ${entries.length ? h`<ul class="rows">${entries.map(row)}</ul>` : h`<div class="card muted">${t.none}</div>`}`;
}

// ---------- Forms ----------

let rows = 0;
/** One payment date in the form. A new one starts with the amount of the one before it. `number` is only said by VoiceOver. */
export const dateRow = (date = '', amount = '', number = 1) => {
  const n = `date-row-${rows += 1}`;
  return h`<div class="pair" id="${n}"><label class="field"><span>${t.date}</span><input type="date" name="dueDate" value="${date}" aria-label="${d.numbered.dueDate(number)}"></label>
    <label class="field"><span>${t.amount}</span><input name="dueAmount" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${amount}" aria-label="${d.numbered.dueAmount(number)}"></label>
    <button type="button" class="btn drop" data-act="debt-drop-date" data-row="${n}" aria-label="${d.numbered.remove(number)}">✕</button></div>`;
};

const envelopeOptions = (state, selected) => state.envelopes.filter((e) => !e.archived || e.id === selected)
  .map((e) => option(e.id, `${e.name} (${formatMoney(e.balanceCents)})`, selected));
const money = (name, cents) => h`<input name="${name}" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${cents ? toInput(cents) : ''}">`;

export function debtSheet(state, debt, today) {
  const cashIds = state.envelopes.filter((e) => !e.archived || e.id === debt?.cash?.envelopeId).map((e) => e.id).join('|');
  return h`${field(d.name, h`<input name="name" value="${debt?.name ?? ''}" maxlength="40" autocomplete="off">`, d.nameHelp)}
    <label class="field"><span>${d.total}</span><input class="money" name="amount" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${debt ? toInput(debt.totalCents) : ''}">
      ${debt ? h`<small>${d.totalHelp}</small>` : ''}</label>
    ${debt ? '' : field(d.already, money('already'), d.alreadyHelp)}
    ${field(d.when, h`<select name="plan">${option('none', d.noSchedule, debt?.schedule.length ? 'dates' : 'none')}${option('dates', d.exactDates, debt?.schedule.length ? 'dates' : 'none')}</select>`)}
    <div class="stack" data-when="plan:dates"><div class="stack" id="date-rows">${debt?.schedule.length ? debt.schedule.map((x, i) => dateRow(x.date, toInput(x.cents), i + 1)) : dateRow()}</div>
      <button type="button" class="btn" data-act="debt-add-date">${d.addDate}</button></div>
    ${field(d.cash, h`<select name="cashInto">${option('', d.noCash, debt?.cash?.envelopeId ?? '')}${envelopeOptions(state, debt?.cash?.envelopeId ?? '')}</select>`)}
    <div class="stack" data-when="cashInto:${cashIds}">${field(d.cashAmount, money('cashAmount', debt?.cash?.cents), d.cashHelp)}${placeField(state, debt?.cash?.envelopeId ?? '', { incoming: true, from: 'cashInto', entry: debt?.cash })}${dateField(debt?.date ?? today, today)}</div>
    ${finish(debt ? t.saveChanges : t.save)}
    ${debt ? h`<button type="button" class="btn danger" data-act="debt-delete" data-id="${debt.id}">${d.deleteDebt}</button>` : ''}
    ${earlier(debt, (e) => d.was(e.name, formatMoney(e.totalCents)))}`;
}

const earlier = (x, line) => (x?.edits?.length ? h`<h3>${t.earlier}</h3><ul style="padding-left:18px">${x.edits.map((e) => h`<li class="small muted">${e.voided ? t.wasDeleted : line(e)}</li>`)}</ul>` : '');

export function paySheet(state, debt, today, x = null) {
  const now = x ? { amountCents: x.amountCents, envelopeId: x.envelopeId ?? 'before' } : suggestPayment(state, debt);
  return h`${amountField(now.amountCents)}
    ${field(t.comesFrom, h`<select name="envelopeId">${now.envelopeId ? '' : h`<option value="" selected>${d.choose}</option>`}${envelopeOptions(state, now.envelopeId)}${option('before', d.beforeApp, now.envelopeId)}</select>`)}${placeField(state, now.envelopeId, { entry: x, when: true })}
    ${dateField(x?.date ?? today, today)}${finish(x ? t.saveChanges : t.save)}`;
}

export const forgiveSheet = (today, x = null) => h`<p>${d.forgiveHelp}</p>
  ${field(d.forgiveAmount, h`<input class="money" name="amount" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${x ? toInput(x.amountCents) : ''}">`, t.everything)}
  ${dateField(x?.date ?? today, today)}${finish(x ? t.saveChanges : t.save)}`;

/** A payment or forgiven amount: change it, delete it or bring it back. */
export function debtEntrySheet(state, debt, x, today) {
  const top = h`<p class="muted">${entryName(state, x)} · ${debt.name}</p>`;
  const old = earlier(x, (e) => t.was(formatMoney(e.amountCents), showDate(e.date, today), ''));
  if (x.voided) return h`${top}<p>${formatMoney(x.amountCents)}. ${t.deletedNote}</p><button type="button" class="btn main" data-act="debt-entry-back" data-id="${x.id}">${t.bringBack}</button>${old}`;
  return h`${top}${x.kind === 'paid' ? paySheet(state, debt, today, x) : forgiveSheet(today, x)}
    <button type="button" class="btn danger" data-act="debt-entry-delete" data-id="${x.id}">${d.deleteThis[x.kind]}</button>${old}`;
}
