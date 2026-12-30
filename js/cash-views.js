// Screens and form fields for "Cash and bank", the payday checklist and "Total money". Every word comes from text.js.
// Other screens call these only while the matching switch is on, or get nothing back while it is off.

import { PLACES, cashOn, checklistOf, checklists, getMove, keptIn, movesOf, placesOf, totalMoney, unfinished } from './cash.js';
import { fullDate, showDate } from './dates.js';
import { activeEnvelopes, getEnvelope } from './engine.js';
import { backLink, h } from './html.js';
import { formatMoney, toInput } from './money.js';
import { t } from './text.js';
import { amountField, dateField, finish, option } from './views.js';

const c = t.cash;
const field = (label, inside, help = '') => h`<label class="field"><span>${label}</span>${inside}${help ? h`<small>${help}</small>` : ''}</label>`;

// ---------- On other screens ----------

/** What a form says about the place. Undefined while this is off, so nothing is saved about it. */
export const placeIn = (data) => data.get('place') || undefined;

/**
 * "Paid from" or "Goes to". It starts on how the envelope is normally kept, and follows the envelope until it is changed by hand.
 * from:  the name of the menu that picks the envelope, or '' if it can't change. when: hide it unless that menu has an envelope.
 * entry: what is being changed, if anything. home: the envelope that a choice other than an envelope stands for.
 */
export function placeField(state, envelopeId, { incoming = false, from = 'envelopeId', when = false, entry = null, home = null } = {}) {
  if (!cashOn(state)) return '';
  const shown = state.envelopes.filter((e) => !e.archived || e.id === envelopeId);
  const facts = Object.fromEntries(shown.map((e) => {
    const { hand, bank } = placesOf(state, e.id);
    return [e.id, [keptIn(e), c.places.hand(formatMoney(hand)), c.places.bank(formatMoney(bank))]];
  }));
  if (home) facts.other = facts[home];
  const now = facts[envelopeId] ?? facts.other ?? facts[shown[0]?.id];
  if (!now) return '';
  const place = entry ? entry.place ?? 'bank' : now[0];
  const select = field(incoming ? c.goesTo : c.paidFrom, h`<select name="place" data-from="${from}" data-facts="${JSON.stringify(facts)}">${PLACES.map((p, i) => option(p, now[i + 1], place))}</select>`);
  return when ? h`<div data-when="${from}:${shown.map((e) => e.id).join('|')}">${select}</div>` : select;
}

export const keptField = (envelope) => field(c.kept, h`<select name="kept">${['bank', 'hand'].map((p) => option(p, c.keptChoices[p], keptIn(envelope)))}</select>`);

/** The word on a history row, or nothing for bank money. */
export const placeWord = (entry) => (!entry.hand ? '' : entry.bank ? c.row.both : c.row.hand);

export function splitLine(state, envelopeId) {
  if (!cashOn(state)) return '';
  const { hand, bank } = placesOf(state, envelopeId);
  return h`<p class="num" style="margin-top:6px"><strong>${c.split(formatMoney(hand), formatMoney(bank))}</strong></p>`;
}
export const moveButton = (envelopeId) => h`<button class="btn" style="margin-top:10px" data-act="cash-move" data-id="${envelopeId}">${c.move}</button>`;
export const totalButton = () => h`<button class="btn split" style="margin-top:10px" data-act="go" data-to="total"><span>${c.totals}</span><span aria-hidden="true">›</span></button>`;

const moveName = (m) => (m.kind === 'move' ? c.kinds.move[m.cents > 0 ? 'hand' : 'bank'] : c.kinds[m.kind]);

/** Every tick and move of an envelope, newest first, folded away. */
export function cashMoves(state, envelopeId, today) {
  const list = movesOf(state, envelopeId).map((m, i) => ({ m, i })).sort((a, b) => (a.m.date === b.m.date ? b.i - a.i : a.m.date < b.m.date ? 1 : -1)).map(({ m }) => m);
  if (!list.length) return '';
  return h`<details class="fold"><summary>${c.moves(list.length)}</summary><ul class="rows">${list.map((m) => h`<li><button class="row ${m.voided ? 'void' : ''}" data-act="cash-entry" data-id="${m.id}">
    <span class="grow"><span class="title">${moveName(m)}</span><span class="sub">${showDate(m.date, today)}
      ${m.voided ? h`<span class="tag">${t.deleted}</span>` : m.edited ? h`<span class="tag">${t.edited}</span>` : ''}</span></span>
    <span class="num">${formatMoney(Math.abs(m.voided ? m.cents : m.hand))}</span></button></li>`)}</ul></details>`;
}

// ---------- What a change does to cash and bank ----------

export const noteTitle = (n) => (n.what === 'short' ? c.shortTitle[n.place] : { part: c.partTitle, less: c.lessTitle, cover: c.coverTitle }[n.what]);
export function noteText(state, n) {
  const name = state.envelopes.find((e) => e.id === n.envelopeId)?.name ?? '';
  return {
    short: () => (n.haveCents ? null : c.none[n.place](name, formatMoney(n.cents))) ?? c.short[n.place](formatMoney(n.haveCents), name, formatMoney(n.cents)),
    part: () => c.part(formatMoney(n.putCents), name, formatMoney(n.backCents), formatMoney(n.spentCents)),
    less: () => c.less(name, formatMoney(n.cents)),
    cover: () => c.cover[n.place](name, formatMoney(n.cents)),
  }[n.what]();
}

// ---------- The quick start, and moving by hand ----------

/** `message` says which other switches were turned on. */
export const startSheet = (message = '') => h`${message ? h`<p>${message}</p>` : ''}
  <button type="button" class="btn" data-act="cash-start" data-choice="hand">${c.allHand}</button>
  <button type="button" class="btn" data-act="cash-start" data-choice="bank">${c.allBank}</button>
  <button type="button" class="btn" data-act="cash-each">${c.eachOne}</button>
  <p class="muted small">${c.startHelp}</p>`;

export const eachSheet = (state) => h`<p class="muted">${c.eachHelp}</p>
  ${activeEnvelopes(state).map((e) => h`${field(c.keptFor(e.name), h`<select name="kept-${e.id}">${['bank', 'hand'].map((p) => option(p, c.keptChoices[p], keptIn(e)))}</select>`)}
    ${field(c.handNow(e.name, formatMoney(e.balanceCents)), h`<input name="hand-${e.id}" inputmode="decimal" autocomplete="off" placeholder="0.00">`)}`)}
  ${finish(t.save)}`;

export const moveCashSheet = (state, envelopeId, today) => h`${splitLine(state, envelopeId)}
  ${field(c.direction, h`<select name="to">${PLACES.map((p) => option(p, c.directions[p], 'hand'))}</select>`)}
  ${amountField()}${dateField(today, today)}<p class="muted small">${c.balanceSame}</p>${finish(t.save)}`;

/** A tick or a move: change it, delete it or bring it back. */
export function cashEntrySheet(state, id, today) {
  const m = getMove(state, id);
  const amount = (x) => formatMoney(Math.abs(x.cents));
  const top = h`<p class="muted">${moveName(m)} · ${getEnvelope(state, m.envelopeId).name}</p>`;
  const earlier = m.edits?.length ? h`<h3>${t.earlier}</h3><ul style="padding-left:18px">${m.edits.map((e) => h`<li class="small muted">${e.voided ? t.wasDeleted : c.was(amount(e), showDate(e.date, today))}</li>`)}</ul>` : '';
  if (m.voided) return h`${top}<p>${amount(m)}. ${t.deletedNote}</p><button type="button" class="btn main" data-act="cash-back" data-id="${id}">${t.bringBack}</button>${earlier}`;
  return h`${top}${amountField(m.hand || m.cents)}${dateField(m.date, today)}<p class="muted small">${c.balanceSame}</p>${finish(t.saveChanges)}
    <button type="button" class="btn danger" data-act="cash-delete" data-id="${id}">${c.deleteThis[m.kind]}</button>${earlier}`;
}

// ---------- The payday checklist ----------

/** Home: one notice for each paycheck that isn't finished. */
export const checklistNotices = (state) => unfinished(state).map((list) => h`<div class="notice"><strong>${c.notDone}</strong>
  <br><button class="link" data-act="go" data-to="checklist/${list.paycheckId}">${c.goFinish(formatMoney(list.dueCents))}</button></div>`);

export const checklistLink = (state, { groupId, date, totalCents }) => (checklists(state).some((x) => x.paycheckId === groupId)
  ? h`<button class="link" data-act="go" data-to="checklist/${groupId}" aria-label="${c.openLabel(fullDate(date), formatMoney(totalCents))}">${c.openList}</button>` : '');

export function checklistPage(state, paycheckId, today) {
  const list = checklistOf(state, paycheckId);
  if (!list) return '';
  const name = (e) => h`<span class="title">${e.icon} ${e.name}</span>`;
  const row = ({ envelope: e, cents, tick, dueCents }) => {
    if (!tick && !dueCents) return h`<li class="row"><span class="grow">${name(e)}<span class="sub">${list.closed ? c.closed : c.nothingDue}</span></span><span class="num">${formatMoney(cents)}</span></li>`;
    const shown = formatMoney(tick ? tick.hand : dueCents);
    return h`<li class="row"><label class="check grow"><input type="checkbox" data-tick="${e.id}" data-list="${paycheckId}" aria-label="${c.tickLabel(e.name, shown)}" ${tick ? h`checked` : ''}>
        <span>${name(e)}${!tick && dueCents < cents ? h`<span class="sub">${c.partDue(formatMoney(cents))}</span>` : ''}</span></label>
      <button class="link num" ${tick ? h`data-act="cash-entry" data-id="${tick.id}"` : h`data-act="tick-amount" data-id="${e.id}" data-list="${paycheckId}"`} aria-label="${c.changeAmount(e.name, shown)}">${shown}</button></li>`;
  };
  const [filled, stays] = [list.rows.filter((r) => r.cash), list.rows.filter((r) => !r.cash)];
  return h`${backLink('payday', c.backToPayday)}
    <section class="hero"><h1>${c.list}</h1><p class="muted">${c.paycheckOf(showDate(list.date, today))}. ${c.withdraw}:</p>
      <span class="big num">${formatMoney(list.dueCents)}</span>
      ${list.done ? h`<p><strong>${list.closed ? c.closed : c.allDone}</strong></p>` : h`<p class="muted">${c.tickHelp}</p>`}</section>
    ${filled.length ? h`<ul class="rows">${filled.map(row)}</ul>` : ''}
    ${list.closed ? h`<button class="btn" style="margin-top:12px" data-act="list-close" data-id="${paycheckId}" data-closed="">${c.openAgain}</button>`
      : list.done ? '' : h`<button class="btn" style="margin-top:12px" data-act="list-close" data-id="${paycheckId}" data-closed="yes">${c.leaveRest}</button>`}
    ${stays.length ? h`<h2>${c.staysTitle}</h2><p class="muted small" style="margin-bottom:10px">${c.staysHelp}</p>
      <ul class="rows">${stays.map((r) => h`<li class="row"><span class="grow">${name(r.envelope)}</span><span class="num">${formatMoney(r.cents)}</span></li>`)}</ul>` : ''}`;
}

export const tickAmountSheet = (cents) => h`${amountField(cents)}<p class="muted small">${c.balanceSame}</p>${finish(t.save)}`;

// ---------- Total money ----------

export function totalPage(state, today) {
  const { handCents, bankCents, owedCents, allCents } = totalMoney(state, today);
  const line = (label, cents) => h`<li class="row"><span class="grow">${label}</span><strong class="num ${cents < 0 ? 'bad' : ''}">${formatMoney(cents)}</strong></li>`;
  return h`${backLink('home', t.home)}
    <section class="hero"><h1>${c.totals}</h1><p class="muted">${owedCents === null ? c.total : c.totalWithOwed}</p>
      <span class="big num ${allCents < 0 ? 'bad' : ''}">${formatMoney(allCents)}</span></section>
    <ul class="rows">${line(c.inHand, handCents)}${line(c.inBank, bankCents)}${owedCents === null ? '' : line(c.owed, owedCents)}</ul>
    <p class="muted small" style="margin-top:12px">${c.totalsNote}${owedCents === null ? '' : ` ${c.owedNote}`}</p>`;
}
