// Screens and forms for tabs and lending. Every word comes from text.js.

import { showDate } from './dates.js';
import { activeEnvelopes, getEnvelope, hasFeature } from './engine.js';
import { h } from './html.js';
import { formatMoney, toInput } from './money.js';
import {
  REASONS, describeCover, getPerson, getTabEntry, limitLevel, openCharges, owedBy, planPayment, runningBalances, statusOf, totalOwed,
} from './tabs.js';
import { t } from './text.js';
import { amountField, dateField, finish, noteField, option } from './views.js';

const back = (to, label) => h`<button class="link" data-act="go" data-to="${to}">${label}</button>`;
const envelopeName = (state, id) => (id ? getEnvelope(state, id).name : t.noEnvelope);
const names = (state, ids) => [...new Set(ids)].map((id) => envelopeName(state, id)).join(t.and);

/** The warning near and above $10,000, or nothing. */
export function limitNotice(person, cents) {
  const level = limitLevel(cents);
  if (!level) return '';
  return h`<div class="notice ${level > 1 ? 'alert' : ''}"><strong>${(level > 1 ? t.overLimit : t.nearLimit)(person.name, formatMoney(cents))}</strong> ${t.limitWhy}</div>`;
}

const owedAfter = (state, x, cents) => (cents === undefined ? '' : t.owedAfter(getPerson(state, x.personId).name, formatMoney(cents)));

const chargeRow = (state, info, today, balance) => {
  const { charge, open } = info;
  const status = statusOf(info);
  return h`<li><button class="row ${status === 'written' ? 'void' : ''}" data-act="tab-entry" data-id="${charge.id}"><span class="grow">
      <span class="title">${charge.note}</span>
      <span class="sub">${[showDate(charge.date, today), envelopeName(state, charge.envelopeId), owedAfter(state, charge, balance)].filter(Boolean).join(' · ')}
        <span class="tag">${t.status[status]}</span>${charge.edited ? h` <span class="tag">${t.edited}</span>` : ''}</span></span>
    <span class="num amount-side">${formatMoney(charge.amountCents)}${open && open !== charge.amountCents ? h`<span class="sub">${t.left(formatMoney(open))}</span>` : ''}</span></button></li>`;
};

// ---------- Owed to me ----------

const SHOWN = 5;

export function owedToMe(state, today) {
  const all = openCharges(state).reverse();
  const cards = state.people.map((person) => {
    const charges = all.filter((c) => c.charge.personId === person.id);
    return { person, charges: [...charges.filter((c) => c.open), ...charges.filter((c) => !c.open)], owed: owedBy(state, person.id) };
  });
  const card = ({ person, charges, owed }) => h`<h2 class="person"><button class="link" data-act="go" data-to="person/${person.id}">${person.name}</button><span class="num">${formatMoney(owed)}</span></h2>
    ${limitNotice(person, owed)}
    <ul class="rows">${charges.slice(0, SHOWN).map((c) => chargeRow(state, c, today))}
      <li><button class="row" data-act="go" data-to="person/${person.id}"><span class="grow">${charges.length > SHOWN ? t.more(charges.length - SHOWN) : charges.length ? t.seeTab : t.onlyGifts}</span><span aria-hidden="true">›</span></button></li></ul>`;
  const owing = cards.filter((c) => c.owed).sort((a, b) => b.owed - a.owed);
  const settled = cards.filter((c) => !c.owed);
  return h`${back('home', t.home)}
    <section class="hero"><h1>${t.owedToMe}</h1><p class="muted">${t.totalOwed}</p>
      <span class="big num">${formatMoney(totalOwed(state))}</span><p class="muted">${t.notSpendable}</p>
      <button class="btn main" style="margin-top:14px" data-act="lend">${t.addToTab}</button></section>
    ${state.people.length ? '' : h`<div class="card muted">${t.emptyOwed}</div>`}
    ${owing.map(card)}
    ${settled.length ? h`<h2>${t.settled}</h2>${settled.map(card)}` : ''}`;
}

// ---------- One person's tab ----------

function eventRow(state, x, today, balance) {
  const title = x.note || (x.kind === 'payment' ? t.payment : x.reason === 'gift' ? t.turnedIntoGift : t.writtenOff);
  const kind = x.kind === 'payment' ? t.into(names(state, x.parts.map((p) => p.envelopeId)))
    : x.kind === 'gift' ? envelopeName(state, x.envelopeId) : x.kind === 'charge' ? envelopeName(state, x.envelopeId)
      : x.reason === 'gift' ? t.turnedIntoGift : t.writtenOff;
  return h`<li><button class="row ${x.voided ? 'void' : ''}" data-act="tab-entry" data-id="${x.id}"><span class="grow"><span class="title">${title}</span>
      <span class="sub">${[showDate(x.date, today), kind === title ? '' : kind, owedAfter(state, x, balance)].filter(Boolean).join(' · ')}
        ${x.voided ? h`<span class="tag">${t.deleted}</span>` : x.edited ? h`<span class="tag">${t.edited}</span>` : ''}</span></span>
    <span class="num ${x.kind === 'payment' ? 'good' : ''}">${formatMoney(x.amountCents)}</span></button></li>`;
}

export function personTab(state, id, today) {
  const person = getPerson(state, id);
  const charges = openCharges(state, { personId: id }).reverse();
  const sum = (key) => charges.reduce((n, c) => n + c[key], 0);
  const owed = sum('open');
  const balances = runningBalances(state, id);
  const newest = (test) => state.tabEntries.map((x, i) => ({ x, i })).filter(({ x }) => x.personId === id && test(x))
    .sort((a, b) => (a.x.date === b.x.date ? b.i - a.i : a.x.date < b.x.date ? 1 : -1)).map(({ x }) => x);
  const deleted = newest((x) => x.kind === 'charge' && x.voided);
  const covers = newest((x) => x.parts);
  const gifts = newest((x) => x.kind === 'gift');
  const lent = charges.reduce((n, c) => n + c.charge.amountCents, 0);
  return h`${back('owed-to-me', t.back)}
    <section class="hero"><h1>${person.name}</h1><p class="muted">${t.owes}</p>
      <span class="big num">${formatMoney(owed)}</span>
      <p class="muted">${t.totals(formatMoney(lent), formatMoney(sum('paid')), sum('written') ? formatMoney(sum('written')) : '')}</p>
      ${owed ? h`<button class="btn main" style="margin-top:14px" data-act="pay" data-id="${id}">${t.recordPayment}</button>` : ''}
      <div class="pair" style="margin-top:10px"><button class="btn ${owed ? '' : 'main'}" data-act="lend" data-person="${id}">${t.addToTab}</button>
        ${owed ? h`<button class="btn" data-act="write-off" data-id="${id}">${t.writeOff}</button>` : ''}</div>
      ${charges.length && hasFeature(state, 'statements') ? h`<button class="btn" style="margin-top:10px" data-act="go" data-to="statement/${id}">${t.statement.open}</button>` : ''}
      <button class="link" data-act="rename-person" data-id="${id}">${t.rename}</button></section>
    ${limitNotice(person, owed)}
    <h2>${t.charges}</h2>
    ${charges.length || deleted.length ? h`<ul class="rows">${charges.map((c) => chargeRow(state, c, today, balances.get(c.charge.id)))}${deleted.map((x) => eventRow(state, x, today))}</ul>`
      : h`<div class="card muted">${t.none}</div>`}
    ${covers.length ? h`<h2>${t.paymentsAndWriteOffs}</h2><ul class="rows">${covers.map((x) => eventRow(state, x, today, balances.get(x.id)))}</ul>` : ''}
    ${gifts.length ? h`<h2>${t.gifts}</h2><p class="muted small" style="margin-bottom:10px">${t.giftsNote}</p><ul class="rows">${gifts.map((x) => eventRow(state, x, today))}</ul>` : ''}`;
}

// ---------- Forms ----------

const field = (label, inside, help = '') => h`<label class="field"><span>${label}</span>${inside}${help ? h`<small>${help}</small>` : ''}</label>`;
const envelopeOptions = (state, selected, keep = null) => state.envelopes.filter((e) => !e.archived || e.id === keep)
  .map((e) => option(e.id, `${e.name} (${formatMoney(e.balanceCents)})`, selected));
const moneyInput = (name, cents, hint = '0.00') => h`<input name="${name}" inputmode="decimal" autocomplete="off" placeholder="${hint}" value="${cents ? toInput(cents) : ''}" data-cover>`;

const sourceField = (state, selected, canRecord) => field(t.comesFrom,
  h`<select name="envelopeId">${envelopeOptions(state, selected, selected)}${canRecord ? option('', t.justRecord, selected ?? '') : ''}</select>`, canRecord ? t.justRecordHelp : '');

export function lendSheet(state, { personId = '', envelopeId }, today) {
  const people = [...state.people].sort((a, b) => a.name.localeCompare(b.name));
  return h`${field(t.kind, h`<select name="kind">${option('charge', t.loan, 'charge')}${option('gift', t.gift, 'charge')}</select>`)}
    ${people.length ? field(t.who, h`<select name="personId">${people.map((p) => option(p.id, p.name, personId))}${option('new', t.someoneNew, personId || 'new')}</select>`)
      : h`<input type="hidden" name="personId" value="new">`}
    <div data-when="personId:new">${field(t.theirName, h`<input name="newName" maxlength="40" autocomplete="off">`)}</div>
    ${amountField()}${noteField(t.forWhat, '', t.forWhatHint)}
    ${sourceField(state, envelopeId ?? state.settings.spendingEnvelopeId ?? activeEnvelopes(state)[0]?.id ?? '', true)}
    ${dateField(today, today)}${finish(t.save)}`;
}

/** Which charges it covers. `x` is the payment or write-off being changed, if there is one. */
function coverFields(state, personId, which, x, optional) {
  const open = openCharges(state, { personId, ignoreId: x?.id }).filter((c) => c.open);
  const single = ['oldest', ...open.map((c) => c.charge.id)].join('|');
  const part = (id) => x?.parts.find((p) => p.chargeId === id)?.cents;
  return h`<label class="field" data-when="which:${single}"><span>${optional ? t.writeOffAmount : t.amount}</span>
      <input class="money" name="amount" data-cover inputmode="decimal" autocomplete="off" placeholder="0.00" value="${x ? toInput(x.amountCents) : ''}">${optional ? h`<small>${t.everything}</small>` : ''}</label>
    ${open.length > 1 ? field(t.which, h`<select name="which" data-cover>${option('oldest', t.oldestFirst, which)}
      ${open.map((c) => option(c.charge.id, t.chargeOption(c.charge.note, formatMoney(c.open)), which))}${option('split', t.splitMyself, which)}</select>`)
      : h`<input type="hidden" name="which" value="oldest">`}
    <div class="stack" data-when="which:split">${open.map((c) => field(c.charge.note, moneyInput(`part-${c.charge.id}`, part(c.charge.id)), t.upTo(formatMoney(c.open))))}</div>`;
}

export function paymentSheet(state, personId, today, { x = null, which = 'oldest' } = {}) {
  const now = x ? describeCover(state, x) : { which, toId: 'source' };
  const open = openCharges(state, { personId, ignoreId: x?.id }).filter((c) => c.open);
  const fromEnvelope = open.some((c) => c.charge.envelopeId);
  const recorded = open.some((c) => !c.charge.envelopeId);
  const main = state.settings.spendingEnvelopeId ?? activeEnvelopes(state)[0]?.id;
  const toId = now.toId === 'source' && !fromEnvelope ? main : now.toId;
  return h`${coverFields(state, personId, now.which, x, false)}
    ${field(t.goesTo, h`<select name="toId" data-cover>${fromEnvelope ? option('source', t.backToSource, toId) : ''}${now.toId === 'keep' ? option('keep', t.keepPlaces, toId) : ''}
      ${envelopeOptions(state, toId, toId)}</select>`)}
    ${fromEnvelope && recorded ? h`<div data-when="toId:source|keep">${field(t.fallback, h`<select name="fallbackId" data-cover>${envelopeOptions(state, main)}</select>`)}</div>` : ''}
    ${noteField(t.noteOptional, x?.note)}
    ${dateField(x?.date ?? today, today)}
    <div id="cover-preview" class="muted" aria-live="polite">${t.previewEmpty}</div>
    ${finish(x ? t.saveChanges : t.save)}`;
}

/** Says where a payment would go. `input` is null until the form makes sense. */
export function paymentPreview(state, personId, input, x) {
  if (!input) return t.previewEmpty;
  let plan;
  try { plan = planPayment(state, personId, input, x); } catch (error) { return error.message; }
  return h`<strong>${t.previewTitle}</strong><ul class="parts">${plan.parts.map((p) => h`<li><span>${t.previewPart(envelopeName(state, p.envelopeId), formatMoney(p.cents), getTabEntry(state, p.chargeId).note)}</span></li>`)}</ul>
    ${plan.extraCents ? h`<p>${t.previewExtra(formatMoney(plan.extraCents))}</p>` : ''}`;
}

export function writeOffSheet(state, personId, today, { x = null, which = 'oldest' } = {}) {
  return h`<p>${t.writeOffHelp}</p>${coverFields(state, personId, x ? describeCover(state, x).which : which, x, true)}
    ${field(t.reason, h`<select name="reason">${REASONS.map((r) => option(r, t.reasons[r], x?.reason ?? 'forgiven'))}</select>`)}
    ${noteField(t.noteOptional, x?.note)}${dateField(x?.date ?? today, today)}${finish(x ? t.saveChanges : t.writeOff)}`;
}

export const renameSheet = (person) => h`${field(t.theirName, h`<input name="name" value="${person.name}" maxlength="40" autocomplete="off">`)}${finish(t.save)}`;

/** Any entry on a tab: change it, delete it or bring it back. */
export function tabEntrySheet(state, x, today) {
  const person = getPerson(state, x.personId);
  const earlier = x.edits?.length ? h`<h3>${t.earlier}</h3><ul style="padding-left:18px">${x.edits.map((e) => h`<li class="small muted">${e.voided ? t.wasDeleted
    : t.was(formatMoney(e.amountCents), showDate(e.date, today), e.note)}</li>`)}</ul>` : '';
  const kind = x.kind === 'payment' ? t.payment : x.kind === 'writeoff' ? t.writtenOff : (x.kind === 'gift' ? t.giftTo : t.lentTo)(person.name);
  const top = h`<p class="muted">${kind}${['payment', 'writeoff'].includes(x.kind) ? ` · ${person.name}` : ''}</p>`;
  if (x.voided) return h`${top}<p>${formatMoney(x.amountCents)}${x.note ? `, “${x.note}”` : ''}. ${t.deletedNote}</p>
    <button type="button" class="btn main" data-act="tab-back" data-id="${x.id}">${t.bringBack}</button>${earlier}`;
  const remove = h`<button type="button" class="btn danger" data-act="tab-delete" data-id="${x.id}">${t.deleteThis[x.kind]}</button>`;
  if (x.kind === 'payment') return h`${top}${paymentSheet(state, x.personId, today, { x })}${remove}${earlier}`;
  if (x.kind === 'writeoff') return h`${top}${writeOffSheet(state, x.personId, today, { x })}${remove}${earlier}`;
  const info = openCharges(state, { personId: x.personId }).find((c) => c.charge.id === x.id);
  const covered = info ? info.paid + info.written : 0;
  return h`${top}${info ? h`<ul class="parts"><li><span>${t.status[statusOf(info)]}</span><span class="num">${t.left(formatMoney(info.open))}</span></li>
      ${covered ? h`<li><span>${t.covered}</span><span class="num">${formatMoney(covered)}</span></li>` : ''}</ul>` : ''}
    ${info?.open ? h`<div class="pair"><button type="button" class="btn" data-act="pay" data-id="${x.personId}" data-charge="${x.id}">${t.payThis}</button>
      <button type="button" class="btn" data-act="write-off" data-id="${x.personId}" data-charge="${x.id}">${t.writeOffThis}</button></div>` : ''}
    ${amountField(x.amountCents)}${noteField(t.forWhat, x.note)}${sourceField(state, x.envelopeId ?? '', x.kind === 'charge')}${dateField(x.date, today)}
    ${x.envelopeId ? h`<p class="muted small">${t.linked}</p>` : ''}${finish(t.saveChanges)}${remove}${earlier}`;
}
