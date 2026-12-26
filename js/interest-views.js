// The interest screen, the form for a rate, and "What could I have earned?". Every word comes from text.js.
// The buttons are in tab-actions.js.

import { fullDate, monthName } from './dates.js';
import { h } from './html.js';
import { PERIODS, RATE_CAP, SUGGESTED_RATE, showRate, yearlyPercent } from './interest.js';
import { formatMoney } from './money.js';
import { getPerson, openCharges, rateOn, ratesOf, readRate, whatIf } from './tabs.js';
import { t } from './text.js';
import { finish, option } from './views.js';

const words = t.interest;
const cap = RATE_CAP / 1000;
const field = (label, inside, help = '') => h`<label class="field"><span>${label}</span>${inside}${help ? h`<small>${help}</small>` : ''}</label>`;
const caution = h`<div class="notice" style="margin-top:16px">${words.caution}</div>`;
const backTo = (to, label) => h`<button class="link" data-act="go" data-to="${to}">${t.statement.back(label)}</button>`;

/** What a tab's rate is on a date, in a few words. */
export const rateNow = (person, today) => { const rate = rateOn(person, today); return rate ? words.rate(rate) : words.none; };

const rateRow = (person, rate) => h`<li><button class="row ${rate.voided ? 'void' : ''}" data-act="rate" data-id="${person.id}" data-rate="${rate.id}"><span class="grow">
  <span class="title">${words.rate(rate)}</span><span class="sub">${words.from(fullDate(rate.from))}
    ${rate.voided ? h`<span class="tag">${t.deleted}</span>` : rate.edited ? h`<span class="tag">${t.edited}</span>` : ''}</span></span><span aria-hidden="true">›</span></button></li>`;

export function interestScreen(state, id, today) {
  const person = getPerson(state, id);
  const charges = openCharges(state, { personId: id, asOf: today }).reverse();
  const sum = (key) => charges.reduce((n, c) => n + c[key], 0);
  const rates = [...ratesOf(person).reverse(), ...(person.interest ?? []).filter((r) => r.voided)];
  const earning = charges.filter((c) => c.interest + c.interestPaid + c.interestWritten);
  return h`${backTo(`person/${id}`, person.name)}
    <section class="hero"><h1>${words.title}</h1><p class="muted">${words.owedNow(person.name)}</p>
      <span class="big num">${formatMoney(sum('interest'))}</span>
      <p class="muted">${rateNow(person, today)}. ${words.soFar(formatMoney(sum('interestPaid')), sum('interestWritten') ? formatMoney(sum('interestWritten')) : '')}</p>
      <button class="btn main" style="margin-top:14px" data-act="rate" data-id="${id}">${rates.length ? words.change : words.add}</button>
      ${sum('interest') ? h`<button class="btn" style="margin-top:10px" data-act="pay" data-id="${id}">${t.recordPayment}</button>` : ''}
      <button class="btn" style="margin-top:10px" data-act="go" data-to="what-if/${id}">${words.whatIf}</button></section>
    <h2>${words.rates}</h2>
    ${rates.length ? h`<ul class="rows">${rates.map((r) => rateRow(person, r))}</ul>` : h`<div class="card muted">${words.noRates}</div>`}
    ${earning.length ? h`<h2>${words.perCharge}</h2><div class="card"><ul class="parts">${earning.map((c) => h`<li><span>${c.charge.note}<br><span class="muted small">${
      words.earned(formatMoney(c.interest + c.interestPaid + c.interestWritten), formatMoney(c.interestPaid + c.interestWritten))}</span></span><span class="num">${formatMoney(c.interest)}</span></li>`)}</ul></div>` : ''}
    <div class="card stack" style="margin-top:20px"><p class="muted small">${words.how}</p><p class="muted small">${words.notSaved}</p></div>
    ${caution}`;
}

const rateFields = (rate, kinds) => h`${field(words.kind, h`<select name="kind" data-rate-form>${kinds.map((k) => option(k, words.kinds[k], rate.kind))}</select>`)}
  <div class="pair" data-when="kind:simple|compound">${field(words.percent, h`<input name="percent" data-rate-form inputmode="decimal" autocomplete="off" maxlength="9" value="${rate.milli ? showRate(rate.milli) : ''}">`)}
    ${field(words.per, h`<select name="per" data-rate-form>${PERIODS.map((p) => option(p, words.pers[p], rate.per))}</select>`)}</div>`;

/** Says what a rate comes to in a year, or why it is refused, while it is being typed. */
export function ratePreview(input) {
  if (input.kind === 'none') return '';
  if (!input.percent?.trim()) return words.most(cap);
  try { return `${words.yearly(yearlyPercent(readRate(input)))} ${words.most(cap)}`; } catch (error) { return error.message; }
}

/** Adds, changes, deletes or brings back a rate. */
export function rateSheet(rate, today) {
  const earlier = rate?.edits?.length ? h`<h3>${t.earlier}</h3><ul style="padding-left:18px">${rate.edits.map((e) => h`<li class="small muted">${e.voided ? t.wasDeleted
    : words.was(words.rate(e), fullDate(e.from))}</li>`)}</ul>` : '';
  if (rate?.voided) return h`<p>${words.rate(rate)}. ${words.from(fullDate(rate.from))}</p><p>${words.deletedNote}</p>
    <button type="button" class="btn main" data-act="rate-back">${t.bringBack}</button>${earlier}`;
  const now = !rate ? SUGGESTED_RATE : rate.kind === 'none' ? { ...SUGGESTED_RATE, kind: 'none' } : rate;
  return h`${rateFields(now, ['simple', 'compound', 'none'])}
    <p id="rate-preview" class="muted small" aria-live="polite">${ratePreview({ kind: now.kind, percent: showRate(now.milli), per: now.per, from: today })}</p>
    ${field(words.start, h`<input type="date" name="from" value="${rate?.from ?? today}">`, words.startHelp)}
    <p class="muted small">${words.caution}</p>
    ${finish(rate ? t.saveChanges : t.save)}
    ${rate ? h`<button type="button" class="btn danger" data-act="rate-delete">${words.delete}</button>${earlier}` : ''}`;
}

/** The answer, or what is wrong with what was typed. */
export function whatIfResult(state, id, input, today) {
  let found;
  try { found = whatIf(state, id, input, today); } catch (error) { return h`<div class="card muted" style="margin-top:16px">${error.message}</div>`; }
  const last = found.months.findLastIndex((m) => m.cents);
  return h`<div class="notice" style="margin-top:16px"><strong>${words.notOwed}.</strong> ${words.notOwedWhy(getPerson(state, id).name)}</div>
    <div class="card statement"><p class="muted">${words.couldHave}</p><p class="big num" style="font-size:40px;font-weight:700">${formatMoney(found.total)}</p><p class="muted small">${words.rate(found.rate)}. ${words.yearly(yearlyPercent(found.rate))}</p>
      ${last < 0 ? h`<p>${words.nothingYet}</p>` : h`<h3>${words.byMonth}</h3>${found.months.slice(0, last + 1).map((m) => h`<div class="line"><span class="grow">${monthName(m.month)}</span><span class="num">${formatMoney(m.cents)}</span></div>`)}
        <div class="line total"><span class="grow">${words.total}</span><span class="num">${formatMoney(found.total)}</span></div>`}</div>`;
}

export function whatIfScreen(state, id, today) {
  const person = getPerson(state, id);
  const first = openCharges(state, { personId: id })[0]?.charge.date;
  const top = h`${backTo(`interest/${id}`, words.title)}<h1>${words.whatIf}</h1>`;
  if (!first) return h`${top}<div class="card muted">${words.noCharges}</div>`;
  const input = { ...SUGGESTED_RATE, percent: showRate(SUGGESTED_RATE.milli), from: first };
  return h`${top}<p class="muted" style="margin-bottom:12px">${person.name}. ${words.whatIfHelp}</p>
    <form class="card stack" data-form="what-if" data-person="${id}">${rateFields(SUGGESTED_RATE, ['simple', 'compound'])}
      ${field(words.start, h`<input type="date" name="from" data-rate-form value="${first}" max="${today}">`)}
      <p class="muted small">${words.most(cap)}</p></form>
    <div id="what-if-result" aria-live="polite">${whatIfResult(state, id, input, today)}</div>
    <p class="muted small" style="margin:12px 0">${words.assumes}</p>${caution}`;
}
