// What the buttons for "I owe" do. app.js passes in its own helpers for sheets, questions and saving.

import * as D from './debts.js';
import * as W from './debt-views.js';
import { placeIn } from './cash-views.js';
import { parseMoney } from './money.js';
import { t } from './text.js';

export function debtActions({ budget, today, go, openSheet, ask, finish, okBelowZero, goesTo, amountFrom, tryOut }) {
  const d = t.debts;
  /** Mistakes show up on the form first. Then it asks before an envelope goes below zero, and saves. */
  async function save(change, message, undo, how) {
    tryOut(change);
    if (await okBelowZero(change, how)) await finish(change, message, undo);
  }
  const typed = (data, key) => data.get(key).trim() !== '';

  function readDebtForm(data) {
    const totalCents = amountFrom(data);
    const [days, amounts] = [data.getAll('dueDate'), data.getAll('dueAmount')];
    const filled = days.map((date, i) => ({ date, cents: parseMoney(amounts[i]), empty: !date && !amounts[i].trim() })).filter((x) => !x.empty);
    const schedule = data.get('plan') !== 'dates' ? [] : filled.length ? filled : [{ date: '', cents: null }]; // debts.js refuses half-filled dates
    const into = data.get('cashInto');
    return {
      name: data.get('name'), totalCents, schedule, date: data.get('date'), today: today(),
      cash: into ? { envelopeId: into, cents: typed(data, 'cashAmount') ? amountFrom(data, 'cashAmount') : totalCents, place: placeIn(data) } : null,
    };
  }
  /** "" is nothing chosen yet, which debts.js refuses. */
  const readPayment = (data) => ({ amountCents: amountFrom(data), envelopeId: data.get('envelopeId') === 'before' ? null : data.get('envelopeId'), date: data.get('date'), today: today(), place: placeIn(data) });
  const readForgiven = (data) => ({ amountCents: typed(data, 'amount') ? amountFrom(data) : null, date: data.get('date'), today: today() });

  const removeEntry = (x) => (s) => D.voidDebtEntry(s, x.id);
  return {
    'debt-new'() {
      openSheet(d.add, W.debtSheet(budget(), null, today()), async (data) => {
        const input = { ...readDebtForm(data), alreadyPaidCents: typed(data, 'already') ? amountFrom(data, 'already') : 0 };
        await save((s) => D.addDebt(s, input), d.saved.debt, (x) => (s) => D.voidDebt(s, x.id));
      });
    },
    'debt-edit'({ id }) {
      openSheet(d.editTitle, W.debtSheet(budget(), D.getDebt(budget(), id), today()), async (data) => {
        const input = readDebtForm(data);
        await save((s) => D.editDebt(s, id, input), d.saved.debt, () => (s) => D.undoDebt(s, id));
      });
    },
    'debt-add-date'() {
      const amounts = [...document.querySelectorAll('#date-rows [name=dueAmount]')];
      document.querySelector('#date-rows').insertAdjacentHTML('beforeend', String(W.dateRow('', amounts.at(-1)?.value ?? '', amounts.length + 1)));
    },
    /** Takes a date off the form. The ones below move up a number, and the keyboard goes to the next one. */
    'debt-drop-date'({ row }) {
      const gone = document.getElementById(row);
      const next = (gone.nextElementSibling ?? gone.previousElementSibling)?.querySelector('[data-act=debt-drop-date]') ?? document.querySelector('[data-act=debt-add-date]');
      gone.remove();
      document.querySelectorAll('#date-rows > *').forEach((el, i) => {
        for (const name of ['dueDate', 'dueAmount']) el.querySelector(`[name=${name}]`).setAttribute('aria-label', d.numbered[name](i + 1));
        el.querySelector('[data-act=debt-drop-date]').setAttribute('aria-label', d.numbered.remove(i + 1));
      });
      next.focus();
    },
    'debt-pay'({ id }) {
      const debt = D.getDebt(budget(), id);
      openSheet(d.payTitle(debt.name), W.paySheet(budget(), debt, today()), async (data) => {
        const input = readPayment(data);
        await save((s) => D.payDebt(s, id, input), d.saved.paid, removeEntry);
      });
    },
    'debt-forgive'({ id }) {
      openSheet(d.forgiveTitle(D.getDebt(budget(), id).name), W.forgiveSheet(today()), async (data) => {
        const input = readForgiven(data);
        await save((s) => D.forgiveDebt(s, id, input), d.saved.forgiven, removeEntry);
      });
    },
    'debt-entry'({ id }) {
      const { debt, x } = D.getDebtEntry(budget(), id);
      if (debt.voided) { go(`debt/${debt.id}`); return; } // the whole debt was deleted, and comes back from its page
      openSheet(x.voided ? t.deletedTitle : d.editTitles[x.kind], W.debtEntrySheet(budget(), debt, x, today()), async (data) => {
        if (x.voided) return;
        const input = x.kind === 'paid' ? readPayment(data) : readForgiven(data);
        await save((s) => D.editDebtEntry(s, id, input), t.updated, () => (s) => D.undoDebtEntry(s, id));
      });
    },
    async 'debt-entry-delete'({ id }) {
      const change = (s) => D.voidDebtEntry(s, id);
      if (await ask(t.deleteTitle, `${goesTo(change)} ${t.deleteStays}`, t.deleteYes, true)) await save(change, t.removed, () => (s) => D.undoDebtEntry(s, id), { fixing: true });
    },
    'debt-entry-back': ({ id }) => save((s) => D.undoDebtEntry(s, id), t.isBack, () => (s) => D.voidDebtEntry(s, id)),
    async 'debt-delete'({ id }) {
      const change = (s) => D.voidDebt(s, id);
      if (await ask(t.deleteTitle, `${d.deleteTakesBack} ${goesTo(change)} ${d.deleteStays}`, t.deleteYes, true)) await save(change, t.removed, () => (s) => D.undoDebt(s, id), { fixing: true });
    },
    'debt-back': ({ id }) => save((s) => D.undoDebt(s, id), t.isBack, () => (s) => D.voidDebt(s, id)),
  };
}
