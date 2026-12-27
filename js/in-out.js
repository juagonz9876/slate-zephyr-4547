// "Add or take out money": one screen for one envelope, one for several at once, and the quick amounts in Settings.
// Every word comes from text.js, and the money rules are in engine.js. Other screens call this only while the switch is on.
// What is typed is kept in `drafts` until it is saved, so a redraw loses nothing. It is never stored, and locking clears it.

import { cashOn } from './cash.js';
import { placeField, placeIn } from './cash-views.js';
import {
  BudgetError, QUICK_AMOUNTS_MAX, activeEnvelopes, batchOf, deposit, getEnvelope, moveSeveral, setQuickAmounts, undoChange, voidEntry, withdraw,
} from './engine.js';
import { h } from './html.js';
import { formatMoney, parseMoney, toInput } from './money.js';
import { t } from './text.js';
import { dateField, finish as formEnd, icon, noteField } from './views.js';

const w = t.inOut;
export const newDraft = (dir = 'in') => ({ dir, envelopeId: '', amount: '', amounts: {}, note: '', date: '' });

// ---------- Screens ----------

const short = (cents) => formatMoney(cents).replace(/\.00$/, '');
const back = (to, label) => h`<button class="link" data-act="go" data-to="${to}">${label}</button>`;

export const inOutButton = () => h`<button class="btn" style="margin-top:10px" data-act="in-out">${w.feature[0]}</button>`;

const direction = (dir) => h`<fieldset><legend>${w.what}</legend><div class="picks">${['in', 'out'].map((d) => h`<label class="pick center"><input type="radio" name="dir" value="${d}" ${d === dir ? h`checked` : ''}><strong>${w.dir[d]}</strong></label>`)}</div></fieldset>`;

/** Taking money out is not a purchase, so the screen says where those go. */
const purchaseHint = (dir) => (dir === 'out' ? h`<p class="muted small">${w.bought} <button type="button" class="link" data-act="purchase">${w.addPurchase}</button></p>` : '');

/** What an envelope wants to know before money leaves it, or nothing. */
const wants = (env, dir) => (dir === 'out' && env?.withdrawalNeeds) || null;
const noteLabel = (need) => (need ? w.needs[need] : w.noteOptional);
const more = (draft, need, today) => h`<details class="fold" ${need || draft.note || (draft.date && draft.date !== today) ? h`open` : ''}><summary>${w.noteAndDate}</summary>
  <div class="stack">${noteField(noteLabel(need), draft.note)}${dateField(draft.date || today, today)}</div></details>`;

/** The one envelope there is needs no tap. */
const chosen = (state, draft) => {
  const active = activeEnvelopes(state);
  return active.find((e) => e.id === draft.envelopeId) ?? (active.length === 1 ? active[0] : null);
};

/** The words that follow what is typed: the button, and what the envelope will hold. */
export function oneSays(state, draft) {
  const env = chosen(state, draft);
  const cents = parseMoney(draft.amount);
  if (!env || !cents) return { button: w.dir[draft.dir], after: '' };
  return { button: w.confirm[draft.dir](formatMoney(cents), env.name), after: w.goesTo(env.name, formatMoney(env.balanceCents + (draft.dir === 'in' ? cents : -cents))) };
}

export function onePage(state, draft, today) {
  const active = activeEnvelopes(state);
  const env = chosen(state, draft);
  const says = oneSays(state, draft);
  return h`${back('home', t.home)}<h1>${w.feature[0]}</h1>
    ${active.length > 1 ? h`<button class="btn split" data-act="go" data-to="several-at-once"><span>${w.several}</span><span aria-hidden="true">›</span></button>` : ''}
    <form class="stack" style="margin-top:16px" data-form="in-out" novalidate>
      ${direction(draft.dir)}${purchaseHint(draft.dir)}
      <fieldset><legend>${w.which}</legend><div class="picks">${active.map((e) => h`<label class="pick"><input type="radio" name="envelopeId" value="${e.id}" ${e === env ? h`checked` : ''}>
        <span class="pick-name">${e.icon} ${e.name}</span><span class="num muted ${e.balanceCents < 0 ? 'bad' : ''}">${formatMoney(e.balanceCents)}</span></label>`)}</div></fieldset>
      <fieldset><legend>${w.howMuch}</legend><div class="picks amounts">${state.settings.quickAmounts.map((cents) => h`<button type="button" class="btn num" data-act="in-out-amount" data-cents="${cents}" aria-pressed="${String(parseMoney(draft.amount) === cents)}">${short(cents)}</button>`)}</div></fieldset>
      <label class="field"><span>${w.amount}</span><input class="money" name="amount" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${draft.amount}"></label>
      <div id="in-out-place" ${env ? '' : h`hidden`}>${placeField(state, (env ?? active[0])?.id, { incoming: draft.dir === 'in' })}</div>
      ${more(draft, wants(env, draft.dir), today)}
      ${formEnd(says.button)}
      <p class="muted" id="in-out-after" aria-live="polite">${says.after}</p>
    </form>`;
}

/** What the boxes say so far: the envelopes with an amount, and any box that can't be read. */
export function readSeveral(state, draft) {
  const filled = activeEnvelopes(state).map((e) => ({ env: e, text: (draft.amounts[e.id] ?? '').trim() })).filter((x) => x.text);
  const lines = filled.map(({ env, text }) => ({ env, cents: parseMoney(text) }));
  return { good: lines.filter((x) => x.cents), bad: lines.filter((x) => !x.cents) };
}

export function severalSays(state, draft) {
  const { good } = readSeveral(state, draft);
  const total = good.reduce((sum, x) => sum + x.cents, 0);
  return {
    button: good.length ? w.confirmSeveral[draft.dir](formatMoney(total), good.length) : t.save,
    after: new Map(good.map(({ env, cents }) => [env.id, w.becomes(formatMoney(env.balanceCents), formatMoney(env.balanceCents + (draft.dir === 'in' ? cents : -cents)))])),
    need: good.map(({ env }) => wants(env, draft.dir)).find(Boolean) ?? null,
  };
}

export function severalPage(state, draft, today) {
  const says = severalSays(state, draft);
  return h`${back('add-or-take-out', w.back)}<h1>${w.several}</h1>
    <form class="stack" data-form="in-out-several" novalidate>
      ${direction(draft.dir)}
      <p class="muted">${w.about[draft.dir]}${cashOn(state) ? ` ${w.places}` : ''}</p>
      ${purchaseHint(draft.dir)}
      <ul class="rows">${activeEnvelopes(state).map((e) => h`<li><label class="row">${icon(e)}<span class="grow"><span class="title">${e.name}</span>
        <span class="sub num" data-after="${e.id}">${says.after.get(e.id) ?? formatMoney(e.balanceCents)}</span></span>
        <input class="amount-box num" name="amount-${e.id}" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${draft.amounts[e.id] ?? ''}"></label></li>`)}</ul>
      ${more(draft, says.need, today)}
      ${formEnd(says.button)}
    </form>`;
}

/** In Settings, under Envelopes and buttons. */
export const quickAmountRow = (state) => h`<h2>${w.quickAmounts}</h2><ul class="rows"><li><button class="row" data-act="edit-quick-amounts"><span class="grow"><span class="title num" style="white-space:normal">${state.settings.quickAmounts.map(short).join(', ')}</span>
  <span class="sub">${w.quickAbout}</span></span></button></li></ul>`;

export const quickAmountsSheet = (state) => h`<p class="muted">${w.quickHelp}</p>
  <div class="picks">${Array.from({ length: QUICK_AMOUNTS_MAX }, (_, i) => h`<input name="quick" inputmode="decimal" autocomplete="off" aria-label="${w.quickNumber(i + 1)}" value="${state.settings.quickAmounts[i] ? toInput(state.settings.quickAmounts[i]) : ''}">`)}</div>${formEnd(t.save)}`;

/** On an entry that was saved together with others that still count. */
export function undoAllPart(state, entry) {
  const count = batchOf(state, entry).filter((x) => !x.voided).length;
  return entry.voided || count < 2 ? '' : h`<p class="muted small">${w.together(count)}</p><button type="button" class="btn danger" data-act="undo-all" data-id="${entry.id}">${w.undoAll}</button>`;
}

// ---------- Buttons and forms ----------

export function inOutActions({ budget, today, go, render, openSheet, ask, finish, okBelowZero, goesTo, cashNotes }) {
  let draft = newDraft();
  const root = () => document.querySelector('#main form');

  /** Remembers the form. */
  function keep() {
    const data = new FormData(root());
    draft.dir = data.get('dir');
    draft.note = data.get('note');
    draft.date = data.get('date');
    if (data.has('amount')) { draft.amount = data.get('amount'); draft.envelopeId = data.get('envelopeId') ?? ''; }
    for (const [name, value] of data) if (name.startsWith('amount-')) draft.amounts[name.slice(7)] = value;
    return data;
  }
  /** Keeps the words on the screen right without drawing it again, so the keyboard stays open. */
  function show() {
    const form = root();
    const one = form.dataset.form === 'in-out';
    const says = one ? oneSays(budget(), draft) : severalSays(budget(), draft);
    const need = one ? wants(chosen(budget(), draft), draft.dir) : says.need;
    form.querySelector('.btn.main').textContent = says.button;
    form.elements.note.closest('label').querySelector('span').textContent = noteLabel(need);
    if (need) form.querySelector('details').open = true;
    if (one) {
      form.querySelector('#in-out-after').textContent = says.after;
      form.querySelector('#in-out-place').hidden = !chosen(budget(), draft);
      form.querySelectorAll('[data-cents]').forEach((b) => b.setAttribute('aria-pressed', String(parseMoney(draft.amount) === Number(b.dataset.cents))));
    } else {
      form.querySelectorAll('[data-after]').forEach((el) => { el.textContent = says.after.get(el.dataset.after) ?? formatMoney(getEnvelope(budget(), el.dataset.after).balanceCents); });
    }
  }
  /** Checks on the form come first, then the one question about anything unusual. The form is emptied only once it is saved. */
  async function save(change, message, undo) {
    if (!await okBelowZero(change)) return false;
    await finish(change, message, undo);
    draft = newDraft(draft.dir);
    return true;
  }

  return {
    actions: {
      'in-out'() { draft = newDraft(); go('add-or-take-out'); },
      'in-out-amount'({ cents }) {
        root().elements.amount.value = toInput(Number(cents));
        keep();
        show();
      },
      'edit-quick-amounts'() {
        openSheet(w.quickAmounts, quickAmountsSheet(budget()), async (data) => {
          const list = data.getAll('quick').map((x) => x.trim()).filter(Boolean).map((x) => parseMoney(x) ?? NaN);
          await finish((s) => setQuickAmounts(s, list), w.changed);
        });
      },
      async 'undo-all'({ id }) {
        const ids = batchOf(budget(), budget().history.find((x) => x.id === id)).filter((x) => !x.voided).map((x) => x.id);
        const change = (s) => ids.forEach((x) => voidEntry(s, x));
        const yes = await ask(w.undoTitle(ids.length), `${goesTo(change)}${cashNotes(change)} ${w.undoAbout}`, w.undoAll, true);
        if (yes) await finish(change, w.undone(ids.length), () => (s) => ids.forEach((x) => undoChange(s, x)));
      },
    },
    forms: {
      async 'in-out'() {
        const data = keep();
        const env = chosen(budget(), draft);
        const amountCents = parseMoney(draft.amount);
        if (!env) throw new BudgetError(w.errors.choose);
        if (!amountCents) throw new BudgetError(w.errors.amount);
        const { dir } = draft;
        const input = { envelopeId: env.id, amountCents, note: draft.note, date: draft.date, today: today(), place: placeIn(data) };
        const change = (s) => (dir === 'in' ? deposit : withdraw)(s, input);
        if (!await save(change, w.saved[dir](formatMoney(amountCents), env.name), (x) => (s) => voidEntry(s, x.id)) || !budget()) return;
        render();
        scrollTo(0, 0);
      },
      async 'in-out-several'() {
        keep();
        const { good, bad } = readSeveral(budget(), draft);
        if (bad.length) throw new BudgetError(w.errors.box(bad[0].env.name));
        if (!good.length) throw new BudgetError(w.errors.none);
        const { dir } = draft;
        const input = { dir, amounts: good.map(({ env, cents }) => ({ envelopeId: env.id, amountCents: cents })), note: draft.note, date: draft.date, today: today() };
        const total = formatMoney(good.reduce((sum, x) => sum + x.cents, 0));
        if (await save((s) => moveSeveral(s, input), w.savedSeveral[dir](total, good.length), (list) => (s) => list.forEach((x) => voidEntry(s, x.id))) && budget()) go('home');
      },
    },
    one: () => onePage(budget(), draft, today()),
    several: () => severalPage(budget(), draft, today()),
    /** Something on one of the two forms was typed or picked. */
    typed(el) {
      keep();
      if (el.name !== 'dir') { show(); return; }
      render();
      root().querySelector('[name=dir]:checked').focus();
    },
    startOver() { draft = newDraft(); },
  };
}
