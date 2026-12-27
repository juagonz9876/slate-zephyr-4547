// What the buttons for tabs and lending do. app.js passes in its own helpers for sheets, questions and saving.

import { getEnvelope, voidEntry } from './engine.js';
import { placeIn } from './cash-views.js';
import { h } from './html.js';
import { interestScreen, ratePreview, rateSheet, whatIfResult } from './interest-views.js';
import { formatMoney } from './money.js';
import { canvasPainter, makePdf } from './pdf.js';
import { buildStatement, showAtFirst, statementText } from './statement.js';
import { statement, statementPreview, termsSheet } from './statement-views.js';
import * as T from './tabs.js';
import * as W from './tab-views.js';
import { t } from './text.js';

/** Turns the payment or write-off form into what tabs.js expects. */
function readCover(data, amountFrom, { blankIsAll = false } = {}) {
  const which = data.get('which');
  const input = { which, date: data.get('date'), note: data.get('note'), place: placeIn(data) };
  if (which === 'split') {
    const typed = (start) => Object.fromEntries([...data].filter(([k, v]) => k.startsWith(start) && v.trim()).map(([k]) => [k.slice(start.length), amountFrom(data, k)]));
    input.split = typed('part-');
    input.splitInterest = typed('interest-');
  }
  if (which === 'split' || (blankIsAll && !data.get('amount').trim())) input.amountCents = null;
  else input.amountCents = amountFrom(data);
  return data.has('toId') ? { ...input, toId: data.get('toId'), fallbackId: data.get('fallbackId') } : input;
}

const readRateForm = (data) => ({ kind: data.get('kind'), percent: data.get('percent'), per: data.get('per'), from: data.get('from') });

export function tabActions({ budget, today, openSheet, ask, finish, okBelowZero, goesTo, amountFrom, tryOut, toast, exportFile, shareText }) {
  let form = null; // the payment form that is open: whose it is, and the payment being changed
  let showing = showAtFirst(); // what is ticked on the statement screen. It is never saved.
  let termsOf = null; // whose agreed terms are open
  let rateOf = null; // the interest rate that is open: [person, rate]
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
    const { parts, interest, extraCents } = T.planPayment(budget(), personId, input);
    if (!extraCents) { await save((s) => T.addPayment(s, input), t.saved.payment, remove); return; }
    const extraToId = (parts[0] ?? interest[0])?.envelopeId;
    const change = (s) => T.addPaymentWithExtra(s, { ...input, extraToId });
    tryOut(change);
    const yes = await ask(t.extraTitle(T.getPerson(budget(), personId).name, formatMoney(input.amountCents - extraCents)),
      t.extraAsk(formatMoney(extraCents), getEnvelope(budget(), extraToId).name), t.extraYes);
    if (yes) await finish(change, t.saved.payment, ({ payment, extra }) => (s) => { voidEntry(s, extra.id); T.voidTabEntry(s, payment.id); });
  }

  const actions = {
    lend({ person: personId, id: envelopeId }) {
      openForm(t.lendTitle, W.lendSheet(budget(), { personId, envelopeId }, today()), async (data) => {
        const who = data.get('personId');
        const input = {
          kind: data.get('kind'), personId: who === 'new' ? null : who, newName: data.get('newName'), envelopeId: data.get('envelopeId') || null,
          amountCents: amountFrom(data), date: data.get('date'), note: data.get('note'), today: today(), place: placeIn(data),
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
    'person-more'({ id }) { openSheet(T.getPerson(budget(), id).name, W.moreSheet(budget(), id, today()), () => {}); },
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
          envelopeId: data.get('envelopeId') || null, amountCents: amountFrom(data), date: data.get('date'), note: data.get('note'), today: today(), place: placeIn(data),
        });
        await save(change, t.updated, takeBack(id));
      }, x.kind === 'payment' && !x.voided ? { personId: x.personId, x } : null);
    },
    async 'tab-delete'({ id }) {
      const change = (s) => T.voidTabEntry(s, id);
      tryOut(change);
      if (await ask(t.deleteTitle, `${goesTo(change)} ${t.deleteStays}`, t.deleteYes, true) && await okBelowZero(change, { fixing: true })) await finish(change, t.removed, takeBack(id));
    },
    terms({ id }) {
      const { terms } = T.getPerson(budget(), id);
      termsOf = id;
      const back = () => (s) => T.undoTerms(s, id);
      openForm(!terms ? t.statement.addTerms : terms.voided ? t.statement.deletedTerms : t.statement.editTerms, termsSheet(terms, today()), async (data) => {
        if (terms?.voided) return;
        const input = { text: data.get('text'), date: data.get('date'), dueDate: data.get('dueDate') || null, today: today() };
        if (terms) await finish((s) => T.editTerms(s, id, input), t.statement.termsSaved, back);
        else await finish((s) => T.addTerms(s, id, input), t.statement.termsSaved, () => (s) => T.voidTerms(s, id));
      });
    },
    async 'terms-delete'() {
      const id = termsOf;
      if (await ask(t.deleteTitle, t.statement.deleteStays, t.deleteYes, true)) await finish((s) => T.voidTerms(s, id), t.removed, () => (s) => T.undoTerms(s, id));
    },
    'terms-back'() {
      const id = termsOf;
      return finish((s) => T.undoTerms(s, id), t.isBack, () => (s) => T.voidTerms(s, id));
    },
    rate({ id, rate: rateId }) {
      const rate = rateId ? T.getRate(budget(), id, rateId) : null;
      rateOf = [id, rateId];
      openForm(rate?.voided ? t.interest.deletedTitle : rate ? t.interest.editTitle : t.interest.newTitle, rateSheet(rate, today()), async (data) => {
        if (rate?.voided) return;
        const input = readRateForm(data);
        if (rate) await finish((s) => T.editRate(s, id, rateId, input), t.interest.saved, () => (s) => T.undoRate(s, id, rateId));
        else await finish((s) => T.addRate(s, id, input), t.interest.saved, (added) => (s) => T.voidRate(s, id, added.id));
      });
    },
    /** Opens the form for a rate at the note about limits, which is only there. */
    'rate-limits'({ id }) {
      actions.rate({ id });
      document.querySelector('#rate-caution').scrollIntoView({ block: 'center' });
    },
    async 'rate-delete'() {
      const [id, rateId] = rateOf;
      const change = (s) => T.voidRate(s, id, rateId);
      tryOut(change);
      if (await ask(t.deleteTitle, t.interest.deleteStays, t.deleteYes, true)) await finish(change, t.removed, () => (s) => T.undoRate(s, id, rateId));
    },
    'rate-back'() {
      const [id, rateId] = rateOf;
      return finish((s) => T.undoRate(s, id, rateId), t.isBack, () => (s) => T.voidRate(s, id, rateId));
    },
    // Nothing may wait before the share menu opens, because iPhones only allow it right after a tap.
    async 'statement-pdf'({ id }) {
      const bytes = makePdf(buildStatement(budget(), id, showing, today()), canvasPainter());
      if (await exportFile(new File([bytes], `statement-${today()}.pdf`, { type: 'application/pdf' }))) toast(t.statement.pdfDone);
    },
    async 'statement-text'({ id }) {
      const how = await shareText(statementText(buildStatement(budget(), id, showing, today())));
      if (how) toast(how === 'copied' ? t.statement.textCopied : t.statement.textDone);
    },
    'tab-back': ({ id }) => save((s) => T.undoTabEntry(s, id), t.isBack, () => (s) => T.voidTabEntry(s, id)),
  };
  return {
    actions,
    preview,
    interest: (id) => interestScreen(budget(), id, today()),
    /** Works out a rate again while it is typed: on the form for one, or in "What could I have earned?". Nothing is saved. */
    rateTyped(form) {
      const input = readRateForm(new FormData(form));
      const result = document.querySelector('#what-if-result');
      if (form.dataset.form === 'what-if') result.innerHTML = whatIfResult(budget(), form.dataset.person, input, today());
      else form.querySelector('#rate-preview').innerHTML = h`${ratePreview({ ...input, from: today() })}`;
    },
    statement: (id) => statement(budget(), id, showing, today()),
    /** Ticks or unticks a part of the statement on screen. */
    show(key, on, id) {
      showing[key] = on;
      document.querySelector('#statement-preview').innerHTML = statementPreview(budget(), id, showing, today());
    },
    /** Every statement starts with the same ticks, so the envelope is never shown by accident. */
    startOver() { showing = showAtFirst(); },
  };
}
