// Starts the app, listens for taps, and saves. Money rules are in engine.js, screens in views.js.

import * as B from './engine.js';
import * as V from './views.js';
import * as G from './gate.js';
import { h } from './html.js';
import { formatMoney, parseMoney } from './money.js';
import { showDate, todayISO, weekOf } from './dates.js';
import { read, write } from './store.js';
import { COLORS, ICONS, emptyState, sampleState } from './seed.js';
import { createKey, openWithKey, openWithPasscode, readBox, seal, waitMs } from './vault.js';

const VERSION = '1.1.0';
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
  $('#tabs').innerHTML = '';
  scrollTo(0, 0);
}

function render() {
  if (gate) return;
  const [screen, id] = route().split('/');
  const draw = {
    home: () => V.home(state, today),
    payday: () => V.payday(state, payForm, payForm.step === 'amount' ? null : B.previewPayday(state, payForm), today),
    spending: () => V.spending(state, filter, today),
    settings: () => V.settings(state, today, VERSION),
    envelope: () => V.envelope(state, id, today, limit),
  }[screen];
  try {
    main.innerHTML = draw ? draw() : V.home(state, today);
  } catch (error) {
    if (!(error instanceof B.BudgetError)) throw error;
    main.innerHTML = V.home(state, today);
  }
  $('#tabs').innerHTML = V.tabBar(screen === 'envelope' ? 'home' : screen);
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
  filter.week = weekOf(today, state.settings.weekStartsOn).start;
  tabs?.postMessage('opened');
  render();
  scrollTo(0, 0);
}

/** Forgets the key and the data, and clears them off the screen. */
function lock() {
  if (!session || gate) return;
  session = null;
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
    const saved = JSON.parse(opened.text);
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

function readSetup(data) {
  const cents = (key) => (data.get(key).trim() ? amountFrom(data, key) : 0);
  return {
    paydayWeekday: Number(data.get('paydayWeekday')), savingsCents: cents('savings'), rentCents: cents('rent'),
    rentTargetCents: cents('rentTarget'), payoutCents: cents('payout'), payoutName: data.get('payoutName'),
  };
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
    if (yes) await finish((s) => B.voidPayday(s, id), 'Paycheck undone');
  },

  // Settings
  'edit-envelope'({ id }) {
    const env = id ? B.getEnvelope(state, id) : { name: '', icon: ICONS[5], color: COLORS[5], targetCents: null, countsTowardSpendable: false, withdrawalNeeds: null, rule: null };
    openSheet(id ? `Edit ${env.name}` : 'Add envelope', V.envelopeSheet(state, env, COLORS, ICONS), async (data) => {
      const type = data.get('ruleType');
      const fields = {
        name: data.get('name'), icon: data.get('icon'), color: data.get('color'),
        targetCents: data.get('target').trim() ? amountFrom(data, 'target') : null,
        countsTowardSpendable: data.has('spendable'), withdrawalNeeds: data.get('needs') || null,
        rule: type === 'none' ? null : type !== 'fixed' ? { type } : {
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
    const payout = state.scheduledPayouts.find((p) => p.id === id);
    openSheet('Edit monthly payout', V.payoutSheet(state, payout, today), async (data) => {
      const fields = { name: data.get('name').trim(), amountCents: amountFrom(data) };
      if (!fields.name) throw new B.BudgetError('Give the payout a name.');
      if (!fields.amountCents) throw new B.BudgetError('Enter an amount above $0.00.');
      await finish((s) => Object.assign(s.scheduledPayouts.find((p) => p.id === id), fields), 'Payout saved');
    });
  },

  'first-setup': () => showGate(G.setup()),
  'first-sample': () => firstBackup(sampleState(today)),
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
    if (state.isSample) {
      openSheet('Your numbers', h`${G.setupFields()}<p class="muted small">Saving clears the sample data and anything you added.</p>
        <p class="error" role="alert"></p><button class="btn main">Clear sample data and save</button>`, async (data) => {
        const next = emptyState(today, readSetup(data));
        await finish((s) => replace(s, next), 'Ready for your real numbers');
        payForm = newPayForm();
        filter.week = weekOf(today, state.settings.weekStartsOn).start;
        go('home');
      });
      return;
    }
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
    showGate(G.choose());
  },
  'first-setup': (data) => firstBackup(emptyState(today, readSetup(data))),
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
  const { filter: key } = event.target.dataset;
  if (key) {
    filter[key] = event.target.value;
    $('#spending-results').innerHTML = V.spendingResults(state, filter, today);
  }
});

document.addEventListener('change', async (event) => {
  const el = event.target;
  try {
    if (el.name === 'ruleType') $('[data-fixed]', sheet).hidden = el.value !== 'fixed';
    if (el.dataset.setting) {
      const key = el.dataset.setting;
      await commit((s) => { s.settings[key] = key === 'spendingEnvelopeId' ? el.value : Number(el.value); });
      filter.week = weekOf(today, state.settings.weekStartsOn).start;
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
  filter.week = weekOf(today, state.settings.weekStartsOn).start;
  payForm = newPayForm();
  await catchUp();
}

/** Posts rent that came due while the app was closed, and says so. */
async function catchUp() {
  if (!state) return;
  if (!B.runScheduledPayouts(structuredClone(state), today).length) return;
  const posted = await commit((s) => B.runScheduledPayouts(s, today));
  render();
  const short = posted.filter((p) => p.shortfallCents);
  if (!short.length) { toast(`${posted[0].note} was taken out`); return; }
  openSheet('Monthly payout came up short', h`${short.map((p) => h`<p><strong>${p.note}</strong> on ${showDate(p.date, today)} was
    ${formatMoney(-p.amountCents)}, but ${B.getEnvelope(state, p.envelopeId).name} was short by <strong class="bad">${formatMoney(p.shortfallCents)}</strong>.</p>`)}
    <p class="muted">It was still taken out, so the envelope is below zero until you add money.</p>
    <button type="button" class="btn main" data-act="close">OK</button>`);
}

addEventListener('hashchange', () => { limit = 50; closeSheet(); render(); scrollTo(0, 0); });

// Coming back to the app on a later day: refresh the date and check the rent.
document.addEventListener('visibilitychange', async () => {
  document.body.classList.toggle('covered', document.hidden);
  if (!document.hidden) lockIfIdle();
  if (document.hidden || !state || todayISO() === today) return;
  today = todayISO();
  filter.week = weekOf(today, state.settings.weekStartsOn).start;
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
