// Buttons and forms for "Cash and bank", the payday checklist and "Total money". app.js hands over the few things needed from it.

import * as C from './cash.js';
import * as W from './cash-views.js';
import { activeEnvelopes, getEnvelope } from './engine.js';
import { FEATURES } from './gate.js';
import { formatMoney } from './money.js';
import { t } from './text.js';

export function cashActions({ budget, today, openSheet, ask, finish, okBelowZero, amountFrom, tryOut, commit, render, toast, notesFrom }) {
  const c = t.cash;
  const names = (ids) => ids.map((id) => FEATURES[id][0]).join(t.and);
  /** Mistakes show up on the form first. Then it asks about anything unusual, and saves. */
  async function save(change, message, undo) {
    tryOut(change);
    if (await okBelowZero(change)) await finish(change, message, undo);
  }
  const takeBack = (id) => () => (s) => C.undoCash(s, id);
  const remove = (m) => (s) => C.voidCash(s, m.id);
  /** After a tick is taken back, the message says so if only part of the cash went back. */
  function voided(id, message) {
    const n = notesFrom((s) => C.voidCash(s, id)).find((x) => x.what === 'part');
    return n ? c.partDone(formatMoney(n.backCents), formatMoney(n.spentCents)) : message;
  }

  const actions = {
    'cash-start': ({ choice }) => finish((s) => C.startCash(s, choice, today()), c.started),
    'cash-each'() {
      openSheet(c.eachTitle, W.eachSheet(budget()), async (data) => {
        const each = Object.fromEntries(activeEnvelopes(budget()).map((e) => [e.id, {
          kept: data.get(`kept-${e.id}`), handCents: data.get(`hand-${e.id}`).trim() ? amountFrom(data, `hand-${e.id}`) : null,
        }]));
        await finish((s) => C.startCash(s, 'each', today(), each), c.started);
      });
    },
    'cash-move'({ id }) {
      openSheet(c.move, W.moveCashSheet(budget(), id, today()), async (data) => {
        const input = { envelopeId: id, to: data.get('to'), amountCents: amountFrom(data), date: data.get('date'), today: today() };
        await save((s) => C.moveCash(s, input), c.saved, remove);
      });
    },
    'cash-entry'({ id }) {
      const m = C.getMove(budget(), id);
      openSheet(m.voided ? t.deletedTitle : c.editTitle, W.cashEntrySheet(budget(), id, today()), async (data) => {
        if (m.voided) return;
        const input = { amountCents: amountFrom(data), date: data.get('date'), today: today() };
        await save((s) => C.editCash(s, id, input), t.updated, takeBack(id));
      });
    },
    async 'cash-delete'({ id }) {
      const change = (s) => C.voidCash(s, id);
      const notes = notesFrom(change).map((n) => `${W.noteText(budget(), n)} `).join('');
      const message = voided(id, t.removed);
      if (await ask(t.deleteTitle, `${notes}${c.deleteAsk}`, t.deleteYes, true)) await finish(change, message, takeBack(id));
    },
    'cash-back': ({ id }) => save((s) => C.undoCash(s, id), t.isBack, () => (s) => C.voidCash(s, id)),
    'tick-amount'({ id, list }) {
      const { name } = getEnvelope(budget(), id);
      const row = C.checklistOf(budget(), list).rows.find((r) => r.envelope.id === id);
      openSheet(c.amountTitle(name), W.tickAmountSheet(row.dueCents), async (data) => {
        const input = { amountCents: amountFrom(data), today: today() };
        await save((s) => C.tickEnvelope(s, list, id, input), c.ticked(name), remove);
      });
    },
    'list-close': ({ id, closed }) => finish((s) => C.closeChecklist(s, id, !!closed), closed ? c.closedDone : c.openedDone, () => (s) => C.closeChecklist(s, id, !closed)),
  };

  return {
    actions,
    /** Ticking an envelope on the checklist, or taking the tick back. The screen is drawn again either way, so the box shows what was saved. */
    async tick(list, envelopeId, on) {
      const { name } = getEnvelope(budget(), envelopeId);
      try {
        if (on) { await save((s) => C.tickEnvelope(s, list, envelopeId, { today: today() }), c.ticked(name), remove); return; }
        const { tick } = C.checklistOf(budget(), list).rows.find((r) => r.envelope.id === envelopeId);
        await save((s) => C.voidCash(s, tick.id), voided(tick.id, c.unticked(name)), takeBack(tick.id));
      } finally { if (budget()) render(); }
    },
    /** Where to go once a paycheck is saved: its checklist, if there is anything to take out. */
    nextAfterPayday: (paycheckId) => (C.unfinished(budget()).some((x) => x.paycheckId === paycheckId) ? `checklist/${paycheckId}` : 'home'),
    /** "Paid from" follows the envelope that was picked, and always shows what that envelope has in each place. */
    followEnvelope(el) {
      const select = el.form.elements.place;
      if (!select?.dataset.facts || el.name !== select.dataset.from) return;
      const facts = JSON.parse(select.dataset.facts);
      const now = facts[el.value] ?? facts.other;
      if (!now) return;
      [...select.options].forEach((o, i) => { o.textContent = now[i + 1]; });
      if (!select.dataset.touched) [select.value] = now;
    },
    /** Asks before Cash and bank goes off while something that needs it is on. */
    async okToSwitch(feature, on) {
      if (feature !== 'cash' || on) return true;
      const others = ['checklist', 'totals'].filter((f) => budget().settings.features[f]);
      return !others.length || ask(c.offTitle, c.offAsk(names(others)), c.offYes);
    },
    /** Says what a switch did, also to other switches, and asks where the money is when Cash and bank has just come on. */
    switched(before, feature, on) {
      if (!budget()) return;
      const now = budget().settings.features;
      const others = Object.keys(FEATURES).filter((f) => f !== feature && f in now && now[f] !== before[f]);
      const ours = C.CASH_SWITCHES.includes(feature) || others.some((f) => C.CASH_SWITCHES.includes(f));
      const message = ours && others.length ? (on ? c.alsoOn : c.alsoOff)(FEATURES[feature][0], names(others)) : '';
      toast(message || (on ? 'Turned on' : 'Turned off'));
      if (now.cash && !before.cash) openSheet(c.startTitle, W.startSheet(message), () => {});
    },
  };
}
