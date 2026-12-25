// What the buttons for tabs and lending do. app.js passes in its own helpers for sheets, questions and saving.

import { getEnvelope, voidEntry } from './engine.js';
import { h } from './html.js';
import { formatMoney } from './money.js';
import * as T from './tabs.js';
import * as W from './tab-views.js';
import { t } from './text.js';

/** Turns the payment or write-off form into what tabs.js expects. */
function readCover(data, amountFrom, { blankIsAll = false } = {}) {
  const which = data.get('which');
  const input = { which, date: data.get('date'), note: data.get('note') };
  if (which === 'split') {
    input.split = Object.fromEntries([...data].filter(([k, v]) => k.startsWith('part-') && v.trim()).map(([k]) => [k.slice(5), amountFrom(data, k)]));
  }
  if (which === 'split' || (blankIsAll && !data.get('amount').trim())) input.amountCents = null;
  else input.amountCents = amountFrom(data);
  return data.has('toId') ? { ...input, toId: data.get('toId'), fallbackId: data.get('fallbackId') } : input;
}

export function tabActions({ budget, today, openSheet, ask, finish, okBelowZero, goesTo, amountFrom, tryOut }) {
  let form = null; // the payment form that is open: whose it is, and the payment being changed
  const remove = (x) => (s) => T.voidTabEntry(s, x.id);
  const takeBack = (id) => () => (s) => T.undoTabEntry(s, id);

  /** Asks once when a change takes what someone owes close to $10,000, and again when it goes past it. */
  async function okLimit(change) {
    const next = structuredClone(budget());
    change(next);
    for (const person of next.people) {
      const owed = T.owedBy(next, person.id);
      if (T.limitLevel(owed) <= T.limitLevel(T.owedBy(budget(), person.id))) continue;
      if (!await ask(t.limitTitle(person.name), `${t.wouldOwe(person.name, formatMoney(owed))} ${t.limitWhy}`, t.saveAnyway)) return false;
    }
    return true;
  }
  /** Mistakes show up on the form first. Then it asks about anything unusual, and saves. */
  async function save(change, message, undo) {
    tryOut(change);
    if (await okLimit(change) && await okBelowZero(change)) await finish(change, message, undo);
  }

  const openForm = (title, body, onSubmit, cover = null) => { openSheet(title, body, onSubmit); form = cover; preview(); };

  function preview(root = document) {
    const box = root.querySelector('#cover-preview');
    if (!box || !form) return;
    let input = null;
    try { input = readCover(new FormData(box.closest('form')), amountFrom); } catch { /* still typing */ }
    box.innerHTML = h`${W.paymentPreview(budget(), form.personId, input, form.x)}`;
  }

  async function savePayment(personId, data) {
    const input = { ...readCover(data, amountFrom), personId, today: today() };
    const { parts, extraCents } = T.planPayment(budget(), personId, input);
    if (!extraCents) { await save((s) => T.addPayment(s, input), t.saved.payment, remove); return; }
    const extraToId = parts[0]?.envelopeId;
    const change = (s) => T.addPaymentWithExtra(s, { ...input, extraToId });
    tryOut(change);
    const yes = await ask(t.extraTitle(T.getPerson(budget(), personId).name, formatMoney(T.owedBy(budget(), personId))),
      t.extraAsk(formatMoney(extraCents), getEnvelope(budget(), extraToId).name), t.extraYes);
    if (yes) await finish(change, t.saved.payment, ({ payment, extra }) => (s) => { voidEntry(s, extra.id); T.voidTabEntry(s, payment.id); });
  }

  const actions = {
    lend({ person: personId, id: envelopeId }) {
      openForm(t.lendTitle, W.lendSheet(budget(), { personId, envelopeId }, today()), async (data) => {
        const who = data.get('personId');
        const input = {
          kind: data.get('kind'), personId: who === 'new' ? null : who, newName: data.get('newName'), envelopeId: data.get('envelopeId') || null,
          amountCents: amountFrom(data), date: data.get('date'), note: data.get('note'), today: today(),
        };
        await save((s) => T.lend(s, input), t.saved[input.kind], remove);
      });
    },
    pay({ id, charge }) {
      openForm(t.paymentTitle(T.getPerson(budget(), id).name), W.paymentSheet(budget(), id, today(), { which: charge }), (data) => savePayment(id, data), { personId: id });
    },
    'write-off'({ id, charge }) {
      openForm(t.writeOffTitle(T.getPerson(budget(), id).name), W.writeOffSheet(budget(), id, today(), { which: charge }), async (data) => {
        const input = { ...readCover(data, amountFrom, { blankIsAll: true }), personId: id, reason: data.get('reason'), today: today() };
        await save((s) => T.writeOff(s, input), t.saved.writeoff, remove);
      });
    },
    'rename-person'({ id }) {
      openForm(t.renameTitle, W.renameSheet(T.getPerson(budget(), id)), (data) => finish((s) => T.renamePerson(s, id, data.get('name')), t.nameSaved));
    },
    'tab-entry'({ id }) {
      const x = T.getTabEntry(budget(), id);
      openForm(x.voided ? t.deletedTitle : t.editTitles[x.kind], W.tabEntrySheet(budget(), x, today()), async (data) => {
        if (x.voided) return;
        const change = {
          payment: () => { const input = { ...readCover(data, amountFrom), today: today() }; return (s) => T.editPayment(s, id, input); },
          writeoff: () => { const input = { ...readCover(data, amountFrom, { blankIsAll: true }), reason: data.get('reason'), today: today() }; return (s) => T.editWriteOff(s, id, input); },
        }[x.kind]?.() ?? ((input) => (s) => T.editLend(s, id, input))({
          envelopeId: data.get('envelopeId') || null, amountCents: amountFrom(data), date: data.get('date'), note: data.get('note'), today: today(),
        });
        await save(change, t.updated, takeBack(id));
      }, x.kind === 'payment' && !x.voided ? { personId: x.personId, x } : null);
    },
    async 'tab-delete'({ id }) {
      const change = (s) => T.voidTabEntry(s, id);
      tryOut(change);
      if (await ask(t.deleteTitle, `${goesTo(change)} ${t.deleteStays}`, t.deleteYes, true) && await okBelowZero(change)) await finish(change, t.removed, takeBack(id));
    },
    'tab-back': ({ id }) => save((s) => T.undoTabEntry(s, id), t.isBack, () => (s) => T.voidTabEntry(s, id)),
  };
  return { actions, preview };
}
