// Buttons and forms for "Payoff plans". app.js hands over the few things needed from it.

import { fullDate, isDate, showDate } from './dates.js';
import { placeIn } from './cash-views.js';
import { formatMoney, parseMoney } from './money.js';
import * as P from './plans.js';
import * as W from './plan-views.js';
import { t } from './text.js';

export function planActions({ budget, today, go, openSheet, ask, finish, okBelowZero, goesTo, amountFrom, tryOut }) {
  const p = t.plans;
  let editing = null; // the plan whose form is open, or null for a new one
  /** Mistakes show up on the form first. Then it asks before an envelope goes below zero, and saves. */
  async function save(change, message, undo, how) {
    tryOut(change);
    if (await okBelowZero(change, how)) await finish(change, message, undo);
  }
  const typedIn = (data, key) => (data.get(key) ?? '').trim() !== '';
  const monthsIn = (data) => Number(data.get('months') === 'custom' ? data.get('customMonths').trim() || NaN : data.get('months'));

  /** Everything on the form. The amounts are read by the caller, because half-typed ones are normal while typing. */
  const readPlan = (data) => ({
    name: data.get('name'), start: data.get('start'), months: monthsIn(data), deadline: data.get('deadline'),
    every: data.get('every'), target: data.get('target'), first: data.get('first'), today: today(),
  });
  /** "" is nothing chosen yet, which plans.js refuses. */
  const readPayment = (data) => ({ amountCents: amountFrom(data), envelopeId: data.get('envelopeId') === 'before' ? null : data.get('envelopeId'), date: data.get('date'), today: today(), place: placeIn(data) });

  function showAnswer(form) {
    const data = new FormData(form);
    const totalCents = parseMoney(data.get('amount'));
    const alreadyPaidCents = typedIn(data, 'already') ? parseMoney(data.get('already')) : 0;
    document.querySelector('#plan-answer').innerHTML = W.planAnswer(totalCents && alreadyPaidCents !== null ? { ...readPlan(data), totalCents, alreadyPaidCents } : null, editing);
  }

  /** While typing: dates that follow from others are filled in again, and the answer is worked out again. */
  function typed(el) {
    const { start, every, first, deadline, target } = el.form.elements;
    if (el === target) target.dataset.touched = '1';
    const months = monthsIn(new FormData(el.form));
    if (['start', 'months', 'customMonths'].includes(el.name) && isDate(start.value) && Number.isInteger(months) && months >= 1 && months <= P.MAX_MONTHS) {
      deadline.value = P.deadlineOf(start.value, months);
    }
    if (['start', 'every'].includes(el.name) && isDate(start.value)) first.value = P.firstPayment(start.value, every.value, today());
    if (!target.dataset.touched) target.value = deadline.value;
    showAnswer(el.form);
  }

  const removeEntry = (x) => (s) => P.voidPlanEntry(s, x.id);
  const actions = {
    'plan-new'() {
      editing = null;
      openSheet(p.add, W.planSheet(null, today()), async (data) => {
        const input = { ...readPlan(data), totalCents: amountFrom(data), alreadyPaidCents: typedIn(data, 'already') ? amountFrom(data, 'already') : 0 };
        await save((s) => P.addPlan(s, input), p.saved.plan, (x) => (s) => P.voidPlan(s, x.id));
      });
    },
    'plan-edit'({ id }) {
      editing = P.getPlan(budget(), id);
      openSheet(p.changeTitle, W.planSheet(editing, today()), async (data) => {
        const again = data.get('again') === 'yes';
        const input = { ...readPlan(data), again, ...(again ? { totalCents: amountFrom(data) } : {}) };
        await save((s) => P.editPlan(s, id, input), p.saved.plan, () => (s) => P.undoPlan(s, id));
      });
      showAnswer(document.querySelector('#sheet form'));
    },
    'plan-target'({ date }, button) {
      const { target } = button.form.elements;
      target.value = date;
      typed(target);
    },
    'plan-date'({ id, at }) {
      const plan = P.getPlan(budget(), id);
      const row = P.planDates(plan, today())[at];
      openSheet(p.moveTitle(showDate(row.date, today())), W.planDateSheet(plan, row), async (data) => {
        const date = data.get('date');
        const change = (s) => P.movePlanDate(s, id, Number(at), date, today());
        tryOut(change);
        if (date > plan.deadline && !await ask(p.pastDeadline, p.pastDeadlineAsk(fullDate(date), fullDate(plan.deadline)), p.moveAnyway)) return;
        await finish(change, p.saved.date, () => (s) => P.undoPlan(s, id));
      });
    },
    'plan-pay'({ id }) {
      const plan = P.getPlan(budget(), id);
      openSheet(p.payTitle(plan.name), W.planPaySheet(budget(), plan, today()), async (data) => {
        const input = readPayment(data);
        await save((s) => P.payPlan(s, id, input), p.saved.paid, removeEntry);
      });
    },
    'plan-entry'({ id }) {
      const { plan, x } = P.getPlanEntry(budget(), id);
      if (plan.voided) { go(`plan/${plan.id}`); return; } // the whole plan was deleted, and comes back from its page
      openSheet(x.voided ? t.deletedTitle : p.editPayment, W.planEntrySheet(budget(), plan, x, today()), async (data) => {
        if (x.voided) return;
        const input = readPayment(data);
        await save((s) => P.editPlanEntry(s, id, input), t.updated, () => (s) => P.undoPlanEntry(s, id));
      });
    },
    async 'plan-entry-delete'({ id }) {
      const change = (s) => P.voidPlanEntry(s, id);
      if (await ask(t.deleteTitle, `${goesTo(change)} ${t.deleteStays}`, t.deleteYes, true)) await save(change, t.removed, () => (s) => P.undoPlanEntry(s, id), { fixing: true });
    },
    'plan-entry-back': ({ id }) => save((s) => P.undoPlanEntry(s, id), t.isBack, () => (s) => P.voidPlanEntry(s, id)),
    async 'plan-delete'({ id }) {
      const change = (s) => P.voidPlan(s, id);
      const { paid } = P.planSums(P.getPlan(budget(), id));
      if (await ask(t.deleteTitle, `${paid ? `${p.deleteTakesBack(formatMoney(paid))} ` : ''}${goesTo(change)} ${p.deleteStays}`, t.deleteYes, true)) await save(change, t.removed, () => (s) => P.undoPlan(s, id), { fixing: true });
    },
    'plan-back': ({ id }) => save((s) => P.undoPlan(s, id), t.isBack, () => (s) => P.voidPlan(s, id)),
  };
  return { actions, typed };
}
