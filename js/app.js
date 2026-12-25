// Starts the app, listens for taps, and saves. Money rules are in engine.js, screens in views.js.

import * as B from './engine.js';
import * as V from './views.js';
import * as G from './gate.js';
import { h } from './html.js';
import { formatMoney, parseMoney } from './money.js';
import { showDate, todayISO, weekOf, weekday } from './dates.js';
import { read, write } from './store.js';
import { COLORS, ICONS, PRESETS, SUGGESTED, newBudget } from './seed.js';
import { createKey, openWithKey, openWithPasscode, readBox, seal, waitMs } from './vault.js';

const VERSION = '1.3.0';
const IDLE_MS = 2 * 60 * 1000;
const $ = (selector, root = document) => root.querySelector(selector);
const main = $('#main');
const sheet = $('#sheet');

let state = null;   // the decrypted data, in memory only while unlocked
let session = null; // the encryption key, in memory only while unlocked
let gate = null;    // the setup or lock screen showing instead of the budget
let firstRun = {};  // setup in progress; nothing is stored until it finishes
let lastActive = Date.now();
let today = todayISO();
let busy = Promise.resolve();
let payForm = newPayForm();
let limit = 50;
const filter = { search: '', week: null, categoryId: '' };

function newPayForm() {
  return { step: 'amount', payText: '', payCents: 0, date: todayISO(), askText: {}, askCents: {}, shortIds: [], duplicate: false };
}

// ---------- Saving ----------

/** Runs a change on a copy, encrypts and saves the copy, and only then shows it. A failed save changes nothing. */
function commit(change, nextSession = null) {
  const run = busy.then(async () => {
    const mine = session;
    if (!mine) throw new B.BudgetError('The app is locked.');
    const draft = structuredClone(state);
    const result = change(draft);
    await write('vault', await seal(JSON.stringify(draft), nextSession ?? mine));
    if (session === mine) { // still unlocked
      state = draft;
      session = nextSession ?? mine;
    }
    return result;
  });
  busy = run.catch(() => {});
  return run;
}

function explain(error) {
  if (error instanceof B.BudgetError) return error.message;
  console.error(error);
  return 'That could not be saved. Check that the phone has free storage, then try again.';
}

// ---------- Screens ----------

const route = () => location.hash.slice(1) || 'home';

function go(to) {
  if (route() === to) { render(); scrollTo(0, 0); } else location.hash = to;
}

function showGate(screen) {
  gate = screen;
  main.innerHTML = screen;
  syncForm(main);
  $('#tabs').innerHTML = '';
  scrollTo(0, 0);
}

function leaveSetup() {
  gate = null;
  firstRun = {};
  render();
  scrollTo(0, 0);
}

/** Shows only the parts of a form that apply to what is picked right now. */
function syncForm(root) {
  for (const part of root.querySelectorAll('[data-when]')) {
    const [name, values] = part.dataset.when.split(':');
    const field = $(`[name="${name}"]`, root);
    const value = field.type === 'checkbox' ? (field.checked ? 'on' : 'off') : field.value;
    part.hidden = !values.split('|').includes(value);
  }
  if ($('#ticks', root)) syncSetup(root);
}

/** Setup only: menus list just the ticked envelopes, and unticked ones lose their payday boxes. */
function syncSetup(root) {
  const picked = [...root.querySelectorAll('[data-envelope]:checked')].map((el) => ({ key: el.value, name: el.dataset.envelope }));
  for (const menu of root.querySelectorAll('[data-picked]')) {
    menu.innerHTML = G.pickedOptions(picked, menu.dataset.touched ? menu.value : menu.dataset.prefer, menu.dataset.empty);
  }
  const field = (name) => $(`[name="${name}"]`, root);
  for (const part of root.querySelectorAll('[data-pay]')) {
    part.hidden = part.dataset.pay === field('leftoverKey').value || !picked.some((p) => p.key === part.dataset.pay);
  }
  const week = field('weekStartsOn');
  if (!week.dataset.touched) { // until it is picked by hand, the week starts on payday
    const byDay = { weekly: field('payWeekday').value, biweekly: field('payAnchor').value && weekday(field('payAnchor').value) };
    week.value = (field('payday').checked && byDay[field('frequency').value]) || 0;
  }
}

/** The week shown in Spending: this week, or everything when weekly spending is off. */
function resetWeek() {
  filter.week = B.hasFeature(state, 'weekly') ? weekOf(today, state.settings.weekStartsOn).start : '';
}

function render() {
  if (gate) return;
  const [screen, id] = route().split('/');
  const draw = {
    home: () => V.home(state, today),
    payday: () => B.hasFeature(state, 'payday') && V.payday(state, payForm, payForm.step === 'amount' ? null : B.previewPayday(state, payForm), today),
    spending: () => V.spending(state, filter, today),
    settings: () => V.settings(state, today, VERSION),
    envelope: () => V.envelope(state, id, today, limit),
  }[screen];
  try {
    main.innerHTML = draw?.() || V.home(state, today);
  } catch (error) {
    if (!(error instanceof B.BudgetError)) throw error;
    main.innerHTML = V.home(state, today);
  }
  $('#tabs').innerHTML = V.tabBar(state, screen === 'envelope' ? 'home' : screen);
}

let toastTimer;
function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}

// ---------- Locking ----------

function openBudget(nextState, nextSession) {
  state = nextState;
  session = nextSession;
  gate = null;
  firstRun = {};
  lastActive = Date.now();
  today = todayISO();
  resetWeek();
  tabs?.postMessage('opened');
  render();
  scrollTo(0, 0);
}

/** Forgets the key and the data, and clears them off the screen. */
function lock() {
  if (!session) return;
  session = null;
  firstRun = {};
  state = null;
  payForm = newPayForm();
  Object.assign(filter, { search: '', week: null, categoryId: '' });
  closeSheet();
  sheet.innerHTML = '';
  $('#toast').textContent = '';
  $('#toast').classList.remove('show');
  showLock();
}

const lockIfIdle = () => {
  const idle = Date.now() - lastActive;
  if (idle >= IDLE_MS || idle < 0) lock();
};

let countdown;
function showLock() {
  showGate(G.locked());
  tickLock();
}
async function tickLock() {
  clearTimeout(countdown);
  const button = $('[data-unlock]');
  if (!button) return;
  const wait = waitMs(await read('attempts'), Date.now());
  button.disabled = wait > 0;
  const s = Math.ceil(wait / 1000);
  button.textContent = wait ? `Try again in ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : 'Unlock';
  if (wait) countdown = setTimeout(tickLock, 500);
}

async function unlock(passcode) {
  const attempts = await read('attempts');
  if (waitMs(attempts, Date.now())) return;
  if (!passcode) throw new B.BudgetError('Enter your passcode.');
  // Counted before checking, so closing the app mid-check can't dodge the delay.
  await write('attempts', { count: (attempts?.count ?? 0) + 1, at: Date.now() });
  try {
    const opened = await openWithPasscode(await read('vault'), passcode);
    const saved = B.upgrade(JSON.parse(opened.text));
    await write('attempts', null);
    openBudget(saved, opened.session);
  } catch (error) {
    $('[name=passcode]', main).value = '';
    if (error instanceof B.BudgetError) await write('attempts', { count: (attempts?.count ?? 0) + 1, at: Date.now() });
    throw error;
  } finally {
    if (gate) await tickLock();
  }
  await catchUp();
}

// Only one tab stays unlocked, so two tabs can't overwrite each other.
const tabs = 'BroadcastChannel' in window ? new BroadcastChannel('budget-app') : null;
if (tabs) tabs.onmessage = lock;

// ---------- First run ----------

async function newKeyFrom(data) {
  if (data.get('passcode') !== data.get('again')) throw new B.BudgetError('The two passcodes don’t match.');
  return createKey(data.get('passcode'));
}

function readSchedule(data) {
  const frequency = data.get('frequency');
  const day = (key) => Number(data.get(key));
  return {
    weekly: { frequency, weekday: day('payWeekday') },
    biweekly: { frequency, anchor: data.get('payAnchor') },
    semimonthly: { frequency, days: [day('payDay1'), day('payDay2')] },
    monthly: { frequency, days: [day('payDay1')] },
  }[frequency];
}

/** Turns the setup form into a new budget. Anything switched off is ignored, even if it was filled in. */
function readSetup(data) {
  const keys = [...Object.keys(SUGGESTED), ...firstRun.own.map((_, i) => `own${i}`)].filter((key) => data.has(`has-${key}`));
  const cents = (key) => (data.get(key)?.trim() ? amountFrom(data, key) : 0);
  const payday = data.has('payday');
  const answers = {
    features: Object.keys(G.FEATURES).filter((f) => data.has(f)),
    envelopes: keys.map((key) => ({
      key,
      ...(key.startsWith('own') ? firstRun.own[key.slice(3)] : {}),
      ...(payday && key !== data.get('leftoverKey') ? { payCents: cents(`pay-${key}`), stopCents: cents(`stop-${key}`) } : {}),
    })),
  };
  if (payday) {
    const blank = answers.envelopes.find((e) => e.stopCents && !e.payCents);
    if (blank) throw new B.BudgetError(`Enter how much ${(SUGGESTED[blank.key] ?? blank).name} gets each payday, or clear its limit.`);
    Object.assign(answers, { leftoverKey: data.get('leftoverKey'), overflowKey: data.get('overflowKey') });
  }
  if (data.has('weekly')) {
    answers.weekStartsOn = Number(data.get('weekStartsOn'));
    if (data.has('reset') && data.get('resetMode') === 'fixed') answers.reset = { mode: 'fixed', amountCents: amountFrom(data, 'resetAmount') };
  }
  const name = data.get('payoutName').trim();
  if (data.has('payouts') && (name || data.get('payoutAmount').trim())) {
    answers.payout = { name, amountCents: cents('payoutAmount'), dayOfMonth: Number(data.get('payoutDay')), envelopeKey: data.get('payoutFrom') };
  }
  const next = newBudget(today, answers);
  if (payday) B.setPaySchedule(next, readSchedule(data));
  if (answers.reset) B.setReset(next, answers.reset);
  return next;
}

function showSetup() {
  firstRun.own = [];
  showGate(G.setup(!!session, today));
}

/** The encrypted file is made ahead of the tap, because iPhones only allow sharing right after one. */
async function firstBackup(newState) {
  newState.settings.lastBackupAt = today;
  firstRun.state = newState;
  firstRun.file = await backupFile(newState, firstRun.session);
  showGate(G.firstBackup(false));
}

// ---------- Slide-up sheets ----------

let onSheetSubmit = null;
let onSheetClose = null;

function openSheet(title, body, onSubmit) {
  const closing = onSheetClose;
  onSheetClose = null;
  closing?.();
  onSheetSubmit = onSubmit;
  sheet.innerHTML = h`<div class="head"><h2 id="sheet-title" tabindex="-1" autofocus>${title}</h2><button class="link" data-act="close">Close</button></div>
    <form class="stack" data-form="sheet" novalidate>${body}</form>`;
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
  syncForm(sheet);
}
const closeSheet = () => sheet.open && sheet.close();
sheet.addEventListener('close', () => { onSheetClose?.(); onSheetClose = null; onSheetSubmit = null; });
sheet.addEventListener('click', (e) => { if (e.target === sheet) closeSheet(); });

/** Asks a yes/no question. Closing the sheet any other way means no. */
function ask(title, message, yes, danger = false) {
  return new Promise((resolve) => {
    openSheet(title, h`<p>${message}</p><div class="pair"><button type="button" class="btn" data-act="close">Go back</button>
      <button class="btn ${danger ? 'danger' : 'main'}">${yes}</button></div>`, () => { onSheetClose = null; closeSheet(); resolve(true); });
    onSheetClose = () => resolve(false);
  });
}

/** Never let a balance drop below zero without saying so first. */
async function okBelowZero(envelopeId, changeCents) {
  const env = B.getEnvelope(state, envelopeId);
  const after = env.balanceCents + changeCents;
  if (changeCents >= 0 || after >= 0) return true;
  return ask(`${env.name} will go below zero`, `It has ${formatMoney(env.balanceCents)} now and would end at ${formatMoney(after)}.`, 'Save anyway');
}

const amountFrom = (data, key = 'amount') => {
  const cents = parseMoney(data.get(key));
  if (cents === null) throw new B.BudgetError('Enter an amount like 12.50.');
  return cents;
};

async function finish(change, message) {
  await commit(change);
  closeSheet();
  render();
  toast(message);
}

/** Checks a change on a copy first, so mistakes show up before any below-zero question. */
const tryOut = (change) => change(structuredClone(state));

// ---------- Taps ----------

const actions = {
  go: ({ to }) => go(to),
  close: closeSheet,
  more: () => { limit += 100; render(); },

  purchase() {
    openSheet('Add purchase', V.purchaseSheet(state, today), async (data) => {
      const input = { amountCents: amountFrom(data), note: data.get('note'), categoryId: data.get('categoryId'), date: data.get('date'), today };
      const change = (s) => B.addPurchase(s, input);
      tryOut(change);
      if (await okBelowZero(state.settings.spendingEnvelopeId, -input.amountCents)) await finish(change, 'Purchase saved');
    });
  },

  move({ id, dir }) {
    const env = B.getEnvelope(state, id);
    openSheet(dir === 'in' ? `Add to ${env.name}` : `Take from ${env.name}`, V.moveSheet(env, dir, today), async (data) => {
      const input = { envelopeId: id, amountCents: amountFrom(data), note: data.get('note'), date: data.get('date'), today };
      const change = (s) => (dir === 'in' ? B.deposit : B.withdraw)(s, input);
      tryOut(change);
      if (dir === 'in' || await okBelowZero(id, -input.amountCents)) await finish(change, dir === 'in' ? 'Money added' : 'Money taken out');
    });
  },

  entry({ id }) {
    const entry = state.history.find((x) => x.id === id);
    openSheet(entry.voided ? 'Canceled entry' : 'Edit entry', V.entrySheet(state, entry, today), async (data) => {
      if (entry.voided) return;
      const input = { amountCents: amountFrom(data), note: data.get('note'), date: data.get('date'), categoryId: data.get('categoryId'), today };
      const change = (s) => B.editEntry(s, id, input);
      const difference = tryOut(change).amountCents - entry.amountCents;
      if (await okBelowZero(entry.envelopeId, difference)) await finish(change, 'Entry updated');
    });
  },

  async void({ id }) {
    const entry = state.history.find((x) => x.id === id);
    const env = B.getEnvelope(state, entry.envelopeId);
    const yes = await ask('Cancel this entry?', `${env.name} goes to ${formatMoney(env.balanceCents - entry.amountCents)}. The entry stays in history, marked canceled.`, 'Cancel entry', true);
    if (yes) await finish((s) => B.voidEntry(s, id), 'Entry canceled');
  },

  // Payday
  'pay-back'() {
    const hasAsk = B.activeEnvelopes(state).some((e) => e.rule?.type === 'ask');
    payForm.shortIds = [];
    payForm.step = payForm.step === 'ask' || !hasAsk ? 'amount' : 'ask';
    render();
  },
  'pay-short'({ id }) {
    payForm.shortIds.push(id);
    showPlan();
  },
  async 'pay-save'(_, button) {
    button.disabled = true;
    await commit((s) => B.savePayday(s, { ...payForm, today }));
    payForm = newPayForm();
    go('home');
    toast('Payday saved');
  },
  async 'undo-payday'({ id }) {
    const yes = await ask('Undo this paycheck?', 'Its money comes back out of every envelope. The entries stay in history, marked canceled.', 'Undo paycheck', true);
    if (yes) await finish((s) => B.voidGroup(s, id), 'Paycheck undone');
  },

  // Settings
  'edit-envelope'({ id }) {
    const env = id ? B.getEnvelope(state, id) : { name: '', icon: ICONS[5], color: COLORS[5], targetCents: null, countsTowardSpendable: false, withdrawalNeeds: null, rule: null };
    openSheet(id ? `Edit ${env.name}` : 'Add envelope', V.envelopeSheet(state, env, COLORS, ICONS), async (data) => {
      const type = data.get('ruleType'); // missing while payday rules are off, so the old rule is kept
      const kept = env.rule?.capAtTarget && !data.get('target').trim() ? { ...env.rule, capAtTarget: false } : env.rule;
      const fields = {
        name: data.get('name'), icon: data.get('icon'), color: data.get('color'),
        targetCents: data.get('target').trim() ? amountFrom(data, 'target') : null,
        countsTowardSpendable: data.has('spendable'), withdrawalNeeds: data.get('needs') || null,
        rule: type === null ? kept : type === 'none' ? null : type !== 'fixed' ? { type } : {
          type, amountCents: amountFrom(data, 'ruleAmount'), capAtTarget: data.has('cap'), overflowToId: data.get('overflow') || null,
        },
      };
      await finish((s) => B.saveEnvelope(s, id, fields), 'Envelope saved');
      payForm = newPayForm();
    });
  },
  reorder: async ({ id, dir }) => { await commit((s) => B.moveEnvelope(s, id, Number(dir))); render(); },
  archive: ({ id }) => finish((s) => B.archiveEnvelope(s, id), 'Envelope archived'),
  unarchive: ({ id }) => finish((s) => B.unarchiveEnvelope(s, id), 'Envelope is back'),

  'edit-category'({ id }) {
    const category = state.categories.find((c) => c.id === id) ?? { name: '', color: COLORS[5] };
    openSheet(id ? 'Edit category' : 'Add category', V.categorySheet(category, COLORS), async (data) => {
      const fields = { name: data.get('name').trim(), color: data.get('color'), archived: data.has('archived') };
      if (!fields.name) throw new B.BudgetError('Give the category a name.');
      if (fields.archived && !state.categories.some((c) => c.id !== id && !c.archived)) throw new B.BudgetError('Keep at least one category showing.');
      await finish((s) => {
        if (id) Object.assign(s.categories.find((c) => c.id === id), fields);
        else s.categories.push({ id: B.newId('cat'), ...fields });
      }, 'Category saved');
    });
  },
  'edit-payout'({ id }) {
    const payout = id ? state.scheduledPayouts.find((p) => p.id === id) : { name: '', amountCents: 0, dayOfMonth: 1, envelopeId: null };
    openSheet(id ? 'Edit recurring payout' : 'Add recurring payout', V.payoutSheet(state, payout), async (data) => {
      const fields = { name: data.get('name'), amountCents: amountFrom(data), dayOfMonth: Number(data.get('dayOfMonth')), envelopeId: data.get('envelopeId') };
      if (!fields.amountCents) throw new B.BudgetError('Enter an amount above $0.00.');
      const { lastAppliedMonth, dayOfMonth } = tryOut((s) => B.savePayout(s, id, fields, today));
      await finish((s) => B.savePayout(s, id, fields, today), `Saved. Next: ${showDate(B.nextPayoutDate({ lastAppliedMonth, dayOfMonth }), today)}`);
    });
  },
  async 'delete-payout'({ id }) {
    const { name } = state.scheduledPayouts.find((p) => p.id === id);
    const yes = await ask(`Delete ${name}?`, 'It won’t be taken out again. What it already took out stays in history.', 'Delete payout', true);
    if (yes) await finish((s) => B.deletePayout(s, id), 'Payout deleted');
  },
  // Weekly reset
  leftover: openLeftover,
  'leftover-keep': () => finish((s) => B.settleLeftover(s, 0, today), 'Left where it is'),
  async 'leftover-cushion'() {
    await commit((s) => B.setFeature(s, 'cushion', true, today));
    render();
    openLeftover();
  },
  async 'undo-leftover'({ id }) {
    const [a, b] = state.history.filter((x) => x.groupId === id).sort((x, y) => x.amountCents - y.amountCents);
    const after = (x) => { const env = B.getEnvelope(state, x.envelopeId); return `${env.name} goes to ${formatMoney(env.balanceCents - x.amountCents)}`; };
    const yes = await ask('Undo weekly leftover?', `${after(a)} and ${after(b)}. Both entries stay in history, marked canceled.`, 'Undo');
    if (yes) await finish((s) => B.voidGroup(s, id), 'Weekly leftover undone');
  },
  'edit-reset'() {
    openSheet('Weekly reset', V.resetSheet(state), async (data) => {
      const mode = data.get('resetMode');
      const amountCents = mode === 'fixed' ? amountFrom(data, 'resetAmount') : 0;
      await finish((s) => B.setReset(s, { mode, amountCents }), 'Weekly reset saved');
    });
  },
  'edit-schedule'() {
    openSheet('Pay schedule', V.scheduleSheet(state, today), async (data) => {
      const schedule = readSchedule(data);
      await finish((s) => B.setPaySchedule(s, schedule), 'Pay schedule saved');
    });
  },

  preset({ id }) {
    const form = $('[data-form=setup]');
    const { envelopes, features, overflowKey = '', payoutName = '' } = PRESETS[id];
    for (const key of Object.keys(SUGGESTED)) form.elements[`has-${key}`].checked = envelopes.includes(key);
    for (const f of ['payday', 'payouts', 'weekly', 'reset']) form.elements[f].checked = features.includes(f);
    form.elements.overflowKey.dataset.prefer = overflowKey;
    if (['', 'Rent'].includes(form.elements.payoutName.value)) form.elements.payoutName.value = payoutName;
    form.querySelectorAll('[data-act=preset]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.id === id));
    syncForm(form);
  },
  'add-own'() {
    openSheet('Add my own', G.ownSheet(firstRun.own.length + 5), (data) => {
      const own = { name: data.get('name').trim(), color: data.get('color'), targetCents: data.get('target').trim() ? amountFrom(data, 'target') : 0 };
      if (!own.name) throw new B.BudgetError('Give the envelope a name.');
      const key = `own${firstRun.own.push(own) - 1}`;
      $('#ticks').insertAdjacentHTML('beforeend', G.envelopeTick(key, { ...own, icon: '⭐️' }, true));
      $('#pays').insertAdjacentHTML('beforeend', G.envelopePay(key, own.name));
      closeSheet();
      syncForm($('[data-form=setup]'));
    });
  },
  'setup-cancel': leaveSetup,
  async 'setup-again'() {
    const yes = await ask('Set up again?', 'You’ll pick your envelopes again. Nothing changes until the last step, which replaces your envelopes, balances and history. Save a backup first if you might want them later.', 'Pick envelopes');
    if (yes) showSetup();
  },
  async 'first-export'() {
    if (await exportFile(firstRun.file)) showGate(G.firstBackup(true));
  },
  async 'first-finish'() {
    const { state: ready, session: key } = firstRun;
    await write('vault', await seal(JSON.stringify(ready), key));
    openBudget(ready, key);
    toast('Encryption is on');
    await catchUp();
  },

  lock,
  'change-passcode'() {
    openSheet('Change passcode', h`${G.passcodeField('current', 'Current passcode')}${G.newPasscodeFields}
      <p class="muted small">A forgotten passcode can’t be recovered. Older backups keep their old passcode, so save a new backup afterwards.</p>
      <p class="error" role="alert"></p><button class="btn main">Change passcode</button>`, async (data) => {
      await openWithPasscode(await read('vault'), data.get('current'));
      const next = await newKeyFrom(data);
      await commit((s) => { s.settings.lastBackupAt = null; }, next);
      closeSheet();
      render();
      toast('Passcode changed. Save a new backup.');
    });
  },

  async backup() {
    if (!await exportFile(await backupFile(state, session))) return;
    await commit((s) => { s.settings.lastBackupAt = today; });
    render();
    toast('Encrypted backup saved');
  },
  async reset() {
    const yes = await ask('Reset to empty?', 'This permanently deletes every balance and all your history. Back up first if you might want it later.', 'Reset to empty', true);
    if (!yes) return;
    await finish((s) => B.resetToEmpty(s, today), 'Ready for your real numbers');
    go('home');
  },
};

function replace(target, source) {
  Object.keys(target).forEach((k) => delete target[k]);
  Object.assign(target, source);
}

const backupFile = async (data, key) =>
  new File([JSON.stringify(await seal(JSON.stringify(data), key))], `budget-backup-${today}.json`, { type: 'application/json' });

/** Opens the iPhone share menu, or downloads on a computer. False means the person backed out. */
async function exportFile(file) {
  if (navigator.maxTouchPoints > 0 && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; } catch (error) {
      if (error.name === 'AbortError') return false;
    }
  }
  download(file);
  return true;
}

function download(file) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

function showPlan() {
  const plan = B.previewPayday(state, payForm);
  payForm.step = plan.shortfallCents ? 'short' : 'preview';
  payForm.duplicate = B.listPaydays(state).some((p) => p.date === payForm.date && !p.voided);
  render();
  scrollTo(0, 0);
}

const forms = {
  unlock: (data) => unlock(data.get('passcode')),
  async 'first-passcode'(data) {
    if (data.get('passcode') === data.get('again') && !data.has('understood')) throw new B.BudgetError('Tick “I understand” to continue.');
    firstRun = { session: await newKeyFrom(data) };
    showSetup();
  },
  async setup(data) {
    const next = readSetup(data);
    if (!session) { await firstBackup(next); return; }
    await commit((s) => replace(s, next)); // setting up again: encryption is already on
    payForm = newPayForm();
    resetWeek();
    location.hash = 'home';
    leaveSetup();
    toast('Your new budget is ready');
  },
  'pay-amount'(data) {
    const payCents = amountFrom(data);
    const date = data.get('date');
    if (date > today) throw new B.BudgetError('The date can’t be in the future.');
    B.previewPayday(state, { payCents, date });
    Object.assign(payForm, { payText: data.get('amount'), payCents, date, shortIds: [] });
    if (!B.activeEnvelopes(state).some((e) => e.rule?.type === 'ask')) { payForm.askCents = {}; return showPlan(); }
    payForm.step = 'ask';
    render();
    scrollTo(0, 0);
  },
  'pay-ask'(data) {
    payForm.askCents = {};
    for (const [id, text] of data) {
      payForm.askText[id] = text;
      payForm.askCents[id] = text.trim() ? amountFrom(data, id) : 0;
    }
    payForm.shortIds = [];
    showPlan();
  },
  sheet: (data) => onSheetSubmit?.(data),
};

// ---------- Listening ----------

document.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-act]');
  if (!button) return;
  try {
    await actions[button.dataset.act](button.dataset, button);
  } catch (error) {
    const box = sheet.open && $('.error', sheet);
    if (box) box.textContent = explain(error); else toast(explain(error));
    if (button.isConnected) button.disabled = false;
  }
});

document.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  if (form.dataset.busy) return;
  form.dataset.busy = '1';
  const box = $('.error', form);
  if (box) box.textContent = '';
  try {
    await forms[form.dataset.form](new FormData(form));
  } catch (error) {
    if (box?.isConnected) { box.textContent = explain(error); box.scrollIntoView({ block: 'nearest' }); } else toast(explain(error));
  } finally {
    delete form.dataset.busy;
  }
});

document.addEventListener('input', (event) => {
  if ('leftover' in event.target.dataset) {
    const pending = B.weeklyLeftover(state, today);
    const cents = parseMoney(event.target.value);
    const fits = cents !== null && cents <= pending.leftoverCents;
    $('#leftover-preview').innerHTML = fits ? V.leftoverPreview(state, pending, cents) : h`Enter an amount up to ${formatMoney(pending.leftoverCents)}.`;
  }
  const { filter: key } = event.target.dataset;
  if (key) {
    filter[key] = event.target.value;
    $('#spending-results').innerHTML = V.spendingResults(state, filter, today);
  }
});

document.addEventListener('change', async (event) => {
  const el = event.target;
  try {
    if (el.form && el.name) {
      el.dataset.touched = '1';
      syncForm(el.form);
    }
    if (el.dataset.feature) {
      const { feature } = el.dataset;
      try { await commit((s) => B.setFeature(s, feature, el.checked, today)); } finally { render(); }
      payForm = newPayForm();
      resetWeek();
      toast(el.checked ? 'Turned on' : 'Turned off');
    }
    if (el.dataset.setting) {
      const key = el.dataset.setting;
      await commit((s) => {
        if (key === 'weekStartsOn') B.setWeekStart(s, Number(el.value), today);
        else s.settings[key] = el.value || null;
      });
      resetWeek();
      if (route() === 'spending') render();
      toast('Saved');
    }
    if ('restore' in el.dataset && el.files[0]) await restore(el.files[0]);
  } catch (error) {
    toast(explain(error));
  } finally {
    if ('restore' in el.dataset) el.value = '';
  }
});

async function restore(file) {
  const box = readBox(await file.text());
  if (session && box.salt === session.salt) { // made with the current passcode
    await confirmRestore(B.readState(await openWithKey(box, session)));
    return;
  }
  openSheet('Open backup', h`${G.passcodeField('passcode', 'Passcode for this backup', 'The one you had when you made it.')}
    <p class="error" role="alert"></p><button class="btn main">Open backup</button>`, async (data) => {
    const opened = await openWithPasscode(box, data.get('passcode'));
    const next = B.readState(opened.text);
    if (session) { await confirmRestore(next); return; }
    await write('vault', await seal(JSON.stringify(next), opened.session)); // new phone: keep the backup's passcode
    closeSheet();
    openBudget(next, opened.session);
    toast('Backup restored');
    await catchUp();
  });
}

async function confirmRestore(next) {
  const newest = B.sortedHistory(next)[0];
  const yes = await ask('Replace everything with this backup?',
    `It has ${next.history.length} history entries${newest ? `, the latest from ${showDate(newest.date, today)}` : ''}. What’s in the app now will be replaced.`, 'Restore backup');
  if (!yes) return;
  await finish((s) => replace(s, next), 'Backup restored');
  resetWeek();
  payForm = newPayForm();
  await catchUp();
}

/** Runs on opening and on a new day: due payouts first, then the finished budget week. */
async function catchUp() {
  if (!state) return;
  await postPayouts();
  const pending = state && B.weeklyLeftover(state, today);
  if (!pending) return;
  if (pending.fromId && !pending.leftoverCents) {
    await commit((s) => B.settleLeftover(s, 0, today));
    render();
  } else if (!sheet.open) openLeftover(); // otherwise Home shows a reminder
}

/** Shows what would move and waits for a yes. Closing it changes nothing and leaves a reminder on Home. */
function openLeftover() {
  const pending = B.weeklyLeftover(state, today);
  openSheet('Your budget week is over', V.leftoverSheet(state, pending), async (data) => {
    const cents = amountFrom(data);
    tryOut((s) => B.settleLeftover(s, cents, today));
    await finish((s) => B.settleLeftover(s, cents, today), cents ? 'Moved. You can undo it in Spending.' : 'Left where it is');
  });
}

/** Posts payouts that came due while the app was closed, and says so. */
async function postPayouts() {
  if (!B.runScheduledPayouts(structuredClone(state), today).length) return;
  const posted = await commit((s) => B.runScheduledPayouts(s, today));
  render();
  const short = posted.filter((p) => p.shortfallCents);
  if (!short.length) { toast(`${posted[0].note} was taken out`); return; }
  openSheet('A payout came up short', h`${short.map((p) => h`<p><strong>${p.note}</strong> on ${showDate(p.date, today)} was
    ${formatMoney(-p.amountCents)}, but ${B.getEnvelope(state, p.envelopeId).name} was short by <strong class="bad">${formatMoney(p.shortfallCents)}</strong>.</p>`)}
    <p class="muted">It was still taken out, so the envelope is below zero until you add money.</p>
    <button type="button" class="btn main" data-act="close">OK</button>`);
}

addEventListener('hashchange', () => { limit = 50; closeSheet(); render(); scrollTo(0, 0); });

// Coming back to the app on a later day: refresh the date and check payouts.
document.addEventListener('visibilitychange', async () => {
  document.body.classList.toggle('covered', document.hidden);
  if (!document.hidden) lockIfIdle();
  if (document.hidden || !state || todayISO() === today) return;
  today = todayISO();
  resetWeek();
  if (payForm.step === 'amount' && !payForm.payText) payForm = newPayForm();
  if (!sheet.open) { render(); }
  try { await catchUp(); } catch (error) { toast(explain(error)); }
});

// Keep the sheet above the on-screen keyboard.
window.visualViewport?.addEventListener('resize', () => {
  const covered = innerHeight - visualViewport.height - visualViewport.offsetTop;
  document.documentElement.style.setProperty('--kb', `${Math.max(0, Math.round(covered))}px`);
});

for (const type of ['pointerdown', 'keydown', 'input', 'scroll']) {
  addEventListener(type, () => { lockIfIdle(); lastActive = Date.now(); }, { capture: true, passive: true });
}
setInterval(lockIfIdle, 1000);

async function start() {
  if (!globalThis.crypto?.subtle) { showGate(G.blocked()); return; }
  try {
    if (await read('vault')) showLock(); else showGate(G.welcome());
  } catch (error) {
    console.error(error);
    showGate(h`<h1>Your data could not be opened</h1><p>Nothing was changed. Close the app fully and open it again. If you are in a Private tab, use a normal one.</p>`);
  }
  navigator.storage?.persist?.().catch(() => {});
}

start();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Offline mode is off', e));
