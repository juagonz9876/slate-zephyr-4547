// Screens and forms for "Payoff plans". Every word comes from text.js.

import { daysBetween, fullDate, showDate } from './dates.js';
import { placeField } from './cash-views.js';
import { BudgetError, getEnvelope } from './engine.js';
import { backLink, h } from './html.js';
import { formatMoney, toInput } from './money.js';
import { EVERY, LENGTHS, activePlans, attention, compare, deadlineOf, firstPayment, getPlan, planDates, planSums, suggestPlanPayment, totalOnPlans, workOut } from './plans.js';
import { t } from './text.js';
import { amountField, dateField, finish, option } from './views.js';

const p = t.plans;
const SHOWN = 6; // payment dates shown before the rest folds away
const field = (label, inside, help = '') => h`<label class="field"><span>${label}</span>${inside}${help ? h`<small>${help}</small>` : ''}</label>`;
const progress = (plan, { paid }) => p.progress(formatMoney(paid), formatMoney(plan.totalCents));

/** Never looks full before it is. */
function bar({ totalCents }, left) {
  const done = Math.floor(((totalCents - left) * 100) / totalCents);
  return h`<span class="meter" style="display:block;--c:var(--good)" role="img" aria-label="${p.done(done)}"><i style="width:${done}%"></i></span>`;
}

/** What is overdue, due today or next. The app never assumes a payment happened. */
function nextLine(plan, today) {
  const { dueCents, overdueCents, overdueCount } = attention(plan, today);
  if (overdueCents) return h`<span class="sub bad">${p.overdue(formatMoney(overdueCents), overdueCount)}</span>`;
  if (dueCents) return h`<span class="sub"><strong>${p.dueToday(formatMoney(dueCents))}</strong></span>`;
  const next = planDates(plan, today).find((d) => d.left);
  return next ? h`<span class="sub">${p.next(formatMoney(next.left), showDate(next.date, today))}</span>` : '';
}

/** Home: only plans with something due today or overdue. */
export function planNotices(state, today) {
  return activePlans(state).map((plan) => ({ plan, ...attention(plan, today) })).filter((x) => x.dueCents || x.overdueCents)
    .map(({ plan, dueCents, overdueCents, overdueCount }) => h`<div class="notice ${overdueCents ? 'alert' : ''}"><strong>${plan.name}</strong>
      ${overdueCents ? h`<br>${p.overdue(formatMoney(overdueCents), overdueCount)}` : ''}${dueCents ? h`<br>${p.dueToday(formatMoney(dueCents))}` : ''}
      <br><button class="link" data-act="plan-pay" data-id="${plan.id}" aria-label="${t.labelFor(p.record, plan.name)}">${p.record}</button></div>`);
}

// ---------- The list ----------

function planCard(plan, today) {
  const sums = planSums(plan);
  return h`<div class="card debt ${plan.voided ? 'void' : ''}"><button class="row" data-act="go" data-to="plan/${plan.id}"><span class="grow">
      <span class="title">${plan.name}${plan.voided ? h` <span class="tag">${t.deleted}</span>` : ''}</span>
      <span class="sub">${progress(plan, sums)}</span>${plan.voided ? '' : nextLine(plan, today)}${bar(plan, sums.left)}</span>
      <span class="num amount-side"><strong>${formatMoney(sums.left)}</strong><span class="sub">${p.left}</span></span></button>
    ${sums.left && !plan.voided ? h`<button class="btn" data-act="plan-pay" data-id="${plan.id}" aria-label="${t.labelFor(p.record, plan.name)}">${p.record}</button>` : ''}</div>`;
}

export function planList(state, today) {
  const open = activePlans(state).filter((x) => planSums(x).left);
  const rest = state.plans.filter((x) => !open.includes(x)).reverse();
  return h`${backLink('home', t.home)}
    <section class="hero"><h1>${p.title}</h1><p class="muted">${p.leftToPay}</p>
      <span class="big num">${formatMoney(totalOnPlans(state))}</span>
      <button class="btn main" style="margin-top:14px" data-act="plan-new">${p.add}</button></section>
    ${open.length ? open.map((x) => planCard(x, today)) : h`<div class="card muted">${rest.length ? p.allDone : p.empty}</div>`}
    ${rest.length ? h`<details class="fold"><summary>${p.finished(rest.length)}</summary>${rest.map((x) => planCard(x, today))}</details>` : ''}`;
}

// ---------- One plan ----------

const entryName = (state, x) => (x.envelopeId ? p.paidFrom(getEnvelope(state, x.envelopeId).name) : p.paidBefore);
const untilLine = (label, date, today) => h`<li class="row"><span class="grow"><span class="title">${label}</span><span class="sub">${fullDate(date)}</span></span>
  <span class="num amount-side">${p.days(daysBetween(today, date))}</span></li>`;

export function planPage(state, id, today) {
  const plan = getPlan(state, id);
  const sums = planSums(plan);
  const dates = planDates(plan, today);
  const [open, paid] = [dates.filter((d) => d.left), dates.filter((d) => !d.left)];
  const late = open.at(-1)?.date > plan.deadline;
  const entries = plan.entries.map((x, i) => ({ x, i })).sort((a, b) => (a.x.date === b.x.date ? b.i - a.i : a.x.date < b.x.date ? 1 : -1)).map(({ x }) => x);
  const dateRow = (d) => {
    const inside = h`<span class="grow"><span class="title">${showDate(d.date, today)}</span></span>
      <span class="num amount-side">${formatMoney(d.cents)}<span class="sub ${d.status === 'overdue' ? 'bad' : ''}">${p.status[d.status]}${d.left && d.left < d.cents ? h`, ${t.left(formatMoney(d.left))}` : ''}</span></span>`;
    return d.left && !plan.voided ? h`<li><button class="row" data-act="plan-date" data-id="${id}" data-at="${d.at}" aria-label="${p.moveLabel(showDate(d.date, today), formatMoney(d.left), p.status[d.status])}">${inside}</button></li>` : h`<li class="row">${inside}</li>`;
  };
  const row = (x) => {
    const inside = h`<span class="grow"><span class="title">${entryName(state, x)}</span><span class="sub">${showDate(x.date, today)}
        ${x.voided ? h`<span class="tag">${t.deleted}</span>` : x.edited ? h`<span class="tag">${t.edited}</span>` : ''}</span></span><span class="num">${formatMoney(x.amountCents)}</span>`;
    return plan.voided ? h`<li class="row void">${inside}</li>` : h`<li><button class="row ${x.voided ? 'void' : ''}" data-act="plan-entry" data-id="${x.id}">${inside}</button></li>`;
  };
  return h`${backLink('plans', p.back)}
    <section class="hero"><h1>${plan.name}</h1><p class="muted">${plan.voided ? p.deletedNote : p.leftToPay}</p>
      <span class="big num">${formatMoney(sums.left)}</span>
      <p class="muted">${progress(plan, sums)}</p>${bar(plan, sums.left)}
      ${plan.voided ? h`<button class="btn main" style="margin-top:14px" data-act="plan-back" data-id="${id}">${t.bringBack}</button>`
        : h`<div class="pair" style="margin-top:14px">${sums.left ? h`<button class="btn main" data-act="plan-pay" data-id="${id}">${p.record}</button>` : ''}
          <button class="btn" data-act="plan-edit" data-id="${id}">${p.change}</button></div>`}</section>
    ${late && !plan.voided ? h`<div class="notice alert">${p.lateDates(fullDate(plan.deadline))}</div>` : ''}
    ${sums.left ? h`<ul class="rows">${untilLine(p.target, plan.target, today)}${untilLine(p.deadline, plan.deadline, today)}</ul>
      <p class="muted small" style="margin-top:10px">${p.deferred}</p>` : ''}
    <h2>${p.dates}</h2>
    ${open.length ? h`<ul class="rows">${open.slice(0, SHOWN).map(dateRow)}</ul>` : ''}
    ${open.length > SHOWN ? h`<details class="fold"><summary>${p.laterDates(open.length - SHOWN)}</summary><ul class="rows">${open.slice(SHOWN).map(dateRow)}</ul></details>` : ''}
    ${paid.length ? h`<details class="fold"><summary>${p.paidDates(paid.length)}</summary><ul class="rows">${paid.map(dateRow)}</ul></details>` : ''}
    <h2>${p.entries}</h2>
    ${entries.length ? h`<ul class="rows">${entries.map(row)}</ul>` : h`<div class="card muted">${t.none}</div>`}`;
}

// ---------- Forms ----------

const money = (name, cents) => h`<input name="${name}" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${cents ? toInput(cents) : ''}">`;
const day = (name, value) => h`<input type="date" name="${name}" value="${value}">`;
const earlier = (x, line) => (x?.edits?.length ? h`<h3>${t.earlier}</h3><ul style="padding-left:18px">${x.edits.map((e) => h`<li class="small muted">${e.voided ? t.wasDeleted : line(e)}</li>`)}</ul>` : '');

/** The calculator's answer, or what is wrong with what was typed. `input` null means no amount yet. */
export function planAnswer(input, plan = null) {
  if (!input) return h`<p class="muted">${p.typeAmount}</p>`;
  let found;
  try { found = workOut(input, plan); } catch (error) {
    if (!(error instanceof BudgetError)) throw error;
    return h`<p class="muted">${error.message}</p>`;
  }
  if (!found.plan) return h`<p class="muted">${p.nothingToSpread}</p>`;
  const { each, count, last, lastDate } = found.plan;
  return h`<p class="muted">${p.pay[found.every]}</p><p class="num answer">${formatMoney(each)}</p>
    <p>${p.payments(count)}${last !== each ? h` ${p.lastPayment(formatMoney(last))}` : ''} ${p.lastDate(fullDate(lastDate))}</p>
    <p class="muted small">${p.bothDates(fullDate(found.target), fullDate(found.deadline))}</p>
    <h3>${p.compare}</h3>${compare(found).map((x) => h`<button type="button" class="btn split" style="margin-top:8px" data-act="plan-target" data-date="${x.target}" aria-pressed="${x.target === found.target ? 'true' : 'false'}">
      <span>${p.early[x.early]}<br><span class="small muted">${fullDate(x.target)}</span></span><span class="num amount-side">${formatMoney(x.each)}<br><span class="small muted">${p.count(x.count)}</span></span></button>`)}`;
}

/** Where the calculator starts for a new plan, or for spreading what is left on one again. */
export function planStart(plan, today) {
  const { start, months, every, deadline, target } = plan ?? { start: today, months: 6, every: 'monthly' };
  const next = plan && planDates(plan, today).find((d) => d.left)?.date;
  const end = deadline ?? deadlineOf(start, months);
  return { start, months, every, deadline: end, target: target ?? end, first: next >= today ? next : firstPayment(start, every, today) };
}

export function planSheet(plan, today) {
  const now = planStart(plan, today);
  const custom = !LENGTHS.includes(now.months);
  const length = h`${field(p.length, h`<select name="months">${LENGTHS.map((n) => option(String(n), p.months(n), custom ? '' : String(now.months)))}${option('custom', p.custom, custom ? 'custom' : '')}</select>`)}
    <div data-when="months:custom">${field(p.customMonths, h`<input name="customMonths" inputmode="numeric" autocomplete="off" value="${custom ? now.months : ''}">`)}</div>
    ${field(p.start, day('start', now.start))}`;
  const deadline = field(p.deadline, day('deadline', now.deadline), p.deadlineHelp);
  const amount = h`<label class="field"><span>${p.total}</span><input class="money" name="amount" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${plan ? toInput(plan.totalCents) : ''}"></label>`;
  const often = field(p.often, h`<select name="every">${EVERY.map((e) => option(e, p.every[e], now.every))}</select>`);
  const target = field(p.targetAsk, h`<input type="date" name="target" value="${now.target}" ${now.target !== now.deadline ? h`data-touched="1"` : ''}>`, p.targetHelp);
  const first = field(p.first, day('first', now.first));
  const answer = h`<div class="card stack" id="plan-answer" aria-live="polite">${planAnswer(null)}</div>`;
  const name = field(p.name, h`<input name="name" value="${plan?.name ?? ''}" maxlength="40" autocomplete="off">`, plan ? '' : p.nameHelp);
  const notes = h`<p class="muted small">${p.deferred} ${p.checkStatement}</p>`;
  if (!plan) {
    return h`${name}${amount}${length}${often}${target}
      <details class="more"><summary>${p.more}</summary><div class="stack">${field(p.already, money('already'), p.alreadyHelp)}${first}${deadline}</div></details>
      ${answer}${notes}${finish(p.savePlan)}`;
  }
  return h`${name}${length}${deadline}
    ${field(p.again, h`<select name="again">${option('', p.keepDates, '')}${option('yes', p.spreadAgain, '')}</select>`)}
    <div class="stack" data-when="again:yes">${amount}${often}${target}${first}${answer}</div>
    ${notes}${finish(t.saveChanges)}
    <button type="button" class="btn danger" data-act="plan-delete" data-id="${plan.id}">${p.deletePlan}</button>
    ${earlier(plan, (e) => p.was(e.name, formatMoney(e.totalCents), fullDate(e.target)))}`;
}

export const planDateSheet = (plan, row) => h`<p class="muted">${p.moveHelp(formatMoney(row.left), fullDate(plan.deadline))}</p>
  ${field(t.date, day('date', row.date))}${finish(t.save)}`;

const envelopeOptions = (state, selected) => state.envelopes.filter((e) => !e.archived || e.id === selected)
  .map((e) => option(e.id, `${e.name} (${formatMoney(e.balanceCents)})`, selected));

export function planPaySheet(state, plan, today, x = null) {
  const now = x ? { amountCents: x.amountCents, envelopeId: x.envelopeId ?? 'before' } : suggestPlanPayment(state, plan, today);
  return h`${amountField(now.amountCents)}
    ${field(t.comesFrom, h`<select name="envelopeId">${now.envelopeId ? '' : h`<option value="" selected>${p.choose}</option>`}${envelopeOptions(state, now.envelopeId)}${option('before', p.beforeApp, now.envelopeId)}</select>`)}${placeField(state, now.envelopeId, { entry: x, when: true })}
    ${dateField(x?.date ?? today, today)}${finish(x ? t.saveChanges : t.save)}`;
}

/** A payment: change it, delete it or bring it back. */
export function planEntrySheet(state, plan, x, today) {
  const top = h`<p class="muted">${entryName(state, x)} · ${plan.name}</p>`;
  const old = earlier(x, (e) => t.was(formatMoney(e.amountCents), showDate(e.date, today), ''));
  if (x.voided) return h`${top}<p>${formatMoney(x.amountCents)}. ${t.deletedNote}</p><button type="button" class="btn main" data-act="plan-entry-back" data-id="${x.id}">${t.bringBack}</button>${old}`;
  return h`${top}${planPaySheet(state, plan, today, x)}
    <button type="button" class="btn danger" data-act="plan-entry-delete" data-id="${x.id}">${p.deletePayment}</button>${old}`;
}
