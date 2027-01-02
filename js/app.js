// Starts the app, listens for taps, and saves. Money rules are in engine.js, screens in views.js.

import * as B from './engine.js';
import * as V from './views.js';
import * as G from './gate.js';
import { fill, h } from './html.js';
import { formatMoney, parseMoney } from './money.js';
import { showDate, todayISO, weekday } from './dates.js';
import { read, write, writeAll } from './store.js';
import { defaultLook, lookColors } from './theme.js';
import { isPhotoText, photoBlob, shrinkPhoto } from './photo.js';
import { COLORS, ICONS, PRESETS, SUGGESTED, newBudget } from './seed.js';
import {
  createBackupKey, createDeviceKey, createKey, deviceSession, openWithKey, openWithPasscode, readBox, seal, staysOpen, waitMs,
} from './vault.js';
import { suggestPassphrase } from './words.js';
import { debtActions } from './debt-actions.js';
import { debtPage, iOwe } from './debt-views.js';
import { debtOf } from './debts.js';
import { planActions } from './plan-actions.js';
import { planList, planPage } from './plan-views.js';
import { planOf } from './plans.js';
import { cashActions } from './cash-actions.js';
import { checklistPage, noteText, placeIn, totalPage } from './cash-views.js';
import { notesOf } from './cash.js';
import { tabActions } from './tab-actions.js';
import { owedToMe, personTab } from './tab-views.js';
import { tabEntryOf } from './tabs.js';
import { inOutActions } from './in-out.js';
import { language, t } from './text.js';
import { STEPS, swipeStep, welcomeScreen } from './welcome.js';
import { help, helpResults, homeScreen } from './help.js';

const VERSION = '1.27.0';
const MINUTE = 60_000;
const $ = (selector, root = document) => root.querySelector(selector);
const main = $('#main');
const sheet = $('#sheet');

let state = null;   // the decrypted data, in memory only while unlocked
let session = null; // the encryption key, in memory only while unlocked
let gate = null;    // the setup or lock screen showing instead of the budget
let firstRun = {};  // setup in progress; nothing is stored until it finishes
let helpSearch = ''; // what was typed in Help. It is never saved
let storyStep = 0;   // which screen of the welcome story is showing
let lastActive = Date.now();
let today = todayISO();
let busy = Promise.resolve();
let payForm = newPayForm();
let limit = 50;
const noFilter = { search: '', period: null, categoryId: '', envelopeId: '', historyEnvelopeId: '', historySearch: '', historyFrom: '', historyTo: '' };
const filter = { ...noFilter };
let photo = null;    // the background photo as text, in memory only while unlocked
let photoUrl = null; // the same photo, as the page shows it
let photoLoad = Promise.resolve();
const deviceLight = matchMedia('(prefers-color-scheme: light)');

function newPayForm() {
  return { step: 'amount', payText: '', payCents: 0, date: todayISO(), askText: {}, askCents: {}, shortIds: [], duplicate: false };
}

// ---------- Saving ----------

/**
 * Runs a change on a copy, encrypts and saves the copy, and only then shows it. A failed save changes nothing.
 * nextPhoto: undefined leaves the saved photo alone, null deletes it, text replaces it.
 */
function commit(change, nextSession = null, nextPhoto = undefined) {
  const run = busy.then(async () => {
    const mine = session;
    if (!mine) throw new B.BudgetError(t.lock.errors.locked);
    const draft = structuredClone(state);
    const result = change(draft);
    if (!B.balancesHold(state, draft)) throw new Error('The balances would not match the history, so nothing was saved.');
    const key = nextSession ?? mine;
    const records = { vault: await seal(JSON.stringify(draft), key) };
    if (nextPhoto !== undefined) records.photo = nextPhoto && await seal(nextPhoto, key);
    if (nextSession) Object.assign(records, lockRecords(key));
    await writeAll(records);
    if (session === mine) { // still unlocked
      state = draft;
      session = key;
      if (nextPhoto !== undefined) photo = nextPhoto;
      if (nextSession) stayUnlocked(true);
      showLook();
    }
    return result;
  });
  busy = run.catch(() => {});
  return run;
}

/** A problem with somewhere to go to fix it, such as a loan that keeps an envelope from being archived. */
const showLinks = (error) => openSheet(t.cantArchive, h`<p>${error.message}</p>${error.links.map(({ to, label }) => h`<button type="button" class="btn" data-act="go" data-to="${to}">${label}</button>`)}`);

function explain(error) {
  if (error instanceof B.BudgetError) return error.message;
  console.error(error);
  return t.trouble.notSaved;
}

// ---------- Appearance ----------

/** Colors the page. With no budget open it goes back to the plain look, which is what the stylesheet has. */
function showLook(look = state?.settings.appearance) {
  const root = document.documentElement;
  const backdrop = $('#backdrop');
  const shown = look && !gate ? look : null;
  const { vars, mode, backed, top } = lookColors(shown ?? defaultLook(), deviceLight.matches);
  for (const [name, value] of Object.entries(vars)) {
    if (shown) root.style.setProperty(name, value); else root.style.removeProperty(name);
  }
  root.classList.toggle('light', mode === 'light');
  root.classList.toggle('backed', backed);
  $('meta[name=theme-color]').content = top;
  if (!shown?.photo || !photo) {
    if (photoUrl) URL.revokeObjectURL(photoUrl.url);
    photoUrl = null;
    backdrop.style.backgroundImage = '';
  } else if (photoUrl?.from !== photo) {
    if (photoUrl) URL.revokeObjectURL(photoUrl.url);
    photoUrl = { from: photo, url: URL.createObjectURL(photoBlob(photo)) };
    backdrop.style.backgroundImage = `url("${photoUrl.url}")`;
  }
  backdrop.classList.toggle('photo', !!photoUrl);
}
deviceLight.addEventListener('change', () => { showLook(); if (state && route() === 'appearance' && !sheet.open) render(); });

/** Unlocks the saved photo. A photo that can't be opened never keeps the budget from opening. */
async function loadPhoto() {
  const mine = session;
  if (!state.settings.appearance.photo) return;
  let text = null;
  try { text = await openWithKey(await read('photo'), mine); } catch { /* missing or damaged: the page says so */ }
  if (session !== mine || photo) return; // locked again, or a new one was picked meanwhile
  photo = isPhotoText(text) ? text : null;
  showLook();
  if (route() === 'appearance' && !sheet.open) render();
}

// ---------- Screens ----------

const route = () => location.hash.slice(1) || 'home';

function go(to) {
  if (route() === to) { render(); atTitle(); } else location.hash = to;
}

/** Starts a new screen: at the top, with the keyboard and VoiceOver on its title. While a form is open, the place stays in the form. */
function atTitle() {
  scrollTo(0, 0);
  if (!sheet.open) toTitle();
}
/** Moves only the place, not the page. */
function toTitle() {
  const title = $('h1', main);
  if (!title) return;
  title.tabIndex = -1;
  title.focus({ preventScroll: true });
}

/**
 * Finds the control that has the keyboard's place again after the screen is drawn again, by what it does.
 * Gives a function to call after drawing. If the control is gone or can't be used now, the place goes to the one beside it, or to the title.
 */
function rememberPlace() {
  const at = document.activeElement;
  if (at === main || !at?.closest('#main, #tabs')) return () => {};
  const root = at.closest('#main') ? main : $('#tabs');
  const says = ({ dataset }) => JSON.stringify({ ...dataset, touched: undefined });
  const same = (el) => el.tagName === at.tagName && el.name === at.name && says(el) === says(at) && (el.type !== 'radio' || el.value === at.value);
  const place = [...root.querySelectorAll(at.tagName)].filter(same).indexOf(at);
  // On a touch screen, going back to a menu or a box could open it, or bring up the keyboard.
  const opens = byTouch && at.matches('select, input:not([type=checkbox], [type=radio])');
  return () => {
    if (opens || sheet.open) return;
    if (at.tagName === 'H1') { toTitle(); return; }
    const found = place < 0 ? null : [...root.querySelectorAll(at.tagName)].filter(same)[place];
    const next = found?.disabled ? [...found.parentElement.children].find((el) => el.dataset.act === at.dataset.act && !el.disabled) : found;
    if (next) next.focus({ preventScroll: true }); else toTitle();
  };
}
let byTouch = false; // whether the last thing used was a finger or a mouse, rather than the keyboard
const usedTouch = (touch) => { byTouch = touch; document.documentElement.classList.toggle('touch', touch); };
addEventListener('pointerdown', () => usedTouch(true), { capture: true, passive: true });
addEventListener('keydown', (event) => { if (/^(?:Tab|Arrow)/.test(event.key)) { usedTouch(false); usedFinger(false); } }, { capture: true, passive: true });
// The outline on a sheet's title is hidden only after a real finger. A tap made by VoiceOver has no finger's size, or no press at all, so there it stays.
const usedFinger = (finger) => document.documentElement.classList.toggle('finger', finger);
addEventListener('pointerdown', (event) => usedFinger(event.pointerType === 'touch' && Math.max(event.width, event.height) > 1), { capture: true, passive: true });
addEventListener('click', (event) => { if (!event.detail) usedFinger(false); }, { capture: true, passive: true });

function showGate(screen) {
  gate = screen;
  main.innerHTML = screen;
  showLook();
  syncForm(main);
  $('#tabs').innerHTML = '';
  atTitle();
}

/** The lock choice, before the first setup. Only browsers on an iPhone or iPad have `standalone`, and it is false until the app is opened from its icon. */
const showLockChoice = () => showGate(G.welcome(false, navigator.standalone === false ? homeScreen.title : ''));

/** Shows one screen of the welcome story: before the first setup, or as a replay from Settings. */
function showStory(step) {
  storyStep = Math.min(Math.max(step, 0), STEPS - 1);
  if (state) render(); else showGate(welcomeScreen(storyStep));
  atTitle();
}

function leaveSetup() {
  gate = null;
  firstRun = {};
  showLook();
  render();
  atTitle();
}

/** Shows only the parts of a form that apply to what is picked right now. */
function syncForm(root) {
  for (const part of root.querySelectorAll('[data-when]')) {
    const [name, values] = part.dataset.when.split(':');
    part.hidden = !name.split('|').some((n) => {
      const field = $(`[name="${n}"]:checked`, root) ?? $(`[name="${n}"]`, root);
      const value = field.type === 'checkbox' ? (field.checked ? 'on' : 'off') : field.value;
      return values.split('|').includes(value);
    });
  }
  if ($('#ticks', root)) syncSetup(root);
  const level = $('[name=level]:checked', root);
  if (level) root.querySelectorAll('[autocomplete=new-password]').forEach((el) => { el.inputMode = level.value === 'short' ? 'numeric' : 'text'; });
}

/** Setup only: menus list just the ticked envelopes, and unticked ones lose their payday boxes. */
function syncSetup(root) {
  const picked = [...root.querySelectorAll('[data-envelope]:checked')].map((el) => ({ key: el.value, name: el.dataset.envelope }));
  for (const menu of root.querySelectorAll('[data-picked]')) {
    const fits = picked.filter((p) => p.key !== menu.dataset.without);
    menu.innerHTML = G.pickedOptions(fits, menu.dataset.touched ? menu.value : menu.dataset.prefer, menu.dataset.empty, menu.dataset.extra ? G.LEFTOVER_CHOICES : {});
  }
  const field = (name) => $(`[name="${name}"]`, root);
  for (const part of root.querySelectorAll('[data-pay]')) {
    part.hidden = part.dataset.pay === field('leftoverKey').value || !picked.some((p) => p.key === part.dataset.pay);
  }
  const week = field('weekStartsOn');
  if (!week.dataset.touched) { // until it is picked by hand, the week starts on payday
    const byDay = { weekly: field('payWeekday').value, biweekly: field('payAnchor').value && weekday(field('payAnchor').value) };
    week.value = byDay[field('frequency').value] || 0;
  }
}

/** What Spending shows first: the current budget period, or everything when periods are off. */
function resetPeriod() {
  filter.period = B.hasFeature(state, 'weekly') ? B.budgetPeriod(state, today).start : '';
}

function render() {
  if (gate) return;
  const [screen, id] = route().split('/');
  if (screen !== 'help') helpSearch = '';
  const backToPlace = rememberPlace();
  const draw = {
    home: () => V.home(state, today),
    payday: () => B.hasFeature(state, 'payday') && V.payday(state, payForm, payForm.step === 'amount' ? null : B.previewPayday(state, payForm), today),
    spending: () => V.spending(state, filter, today),
    settings: () => V.settingsPage(state, id, today, session.level) ?? V.settings(state, today, VERSION),
    envelope: () => V.envelope(state, id, today, limit),
    history: () => V.history(state, filter, today, limit),
    'owed-to-me': () => B.hasFeature(state, 'lending') && owedToMe(state, today),
    person: () => B.hasFeature(state, 'lending') && personTab(state, id, today),
    statement: () => B.hasFeature(state, 'lending') && B.hasFeature(state, 'statements') && lending.statement(id),
    interest: () => B.hasFeature(state, 'lending') && B.hasFeature(state, 'interest') && lending.interest(id),
    'i-owe': () => B.hasFeature(state, 'owing') && iOwe(state, today),
    debt: () => B.hasFeature(state, 'owing') && debtPage(state, id, today),
    plans: () => B.hasFeature(state, 'payoff') && planList(state, today),
    plan: () => B.hasFeature(state, 'payoff') && planPage(state, id, today),
    checklist: () => B.hasFeature(state, 'checklist') && checklistPage(state, id, today),
    total: () => B.hasFeature(state, 'totals') && totalPage(state, today),
    'add-or-take-out': () => B.hasFeature(state, 'inout') && inOut.one(),
    'several-at-once': () => B.hasFeature(state, 'inout') && inOut.several(),
    appearance: () => V.appearance(state, !!photo, deviceLight.matches),
    help: () => help(id, helpSearch),
    welcome: () => welcomeScreen(storyStep, { replay: true }),
  }[screen];
  try {
    main.innerHTML = draw?.() || V.home(state, today);
  } catch (error) {
    if (!(error instanceof B.BudgetError)) throw error;
    main.innerHTML = V.home(state, today);
  }
  $('#tabs').innerHTML = V.tabBar(state, { envelope: 'home', history: 'home', 'owed-to-me': 'home', person: 'home', statement: 'home', interest: 'home', 'i-owe': 'home', debt: 'home', plans: 'home', plan: 'home', checklist: 'payday', total: 'home', 'add-or-take-out': 'home', 'several-at-once': 'home', appearance: 'settings', help: 'settings', welcome: 'settings' }[screen] ?? screen);
  backToPlace();
}

let toastTimer;
let undoing = null; // the change the Undo button in the message makes
const UNDO_STAYS = 20_000;
/** Shows a short message. With `undo`, a change to the budget, it stays longer and offers an Undo button. */
function toast(message, undo = null) {
  const el = $('#toast');
  undoing = undo;
  el.innerHTML = h`<span>${message}</span>${undo ? h`<button data-act="undo">${t.undo}</button>` : ''}`;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, undo ? UNDO_STAYS : 3200);
}
// Undo is one step back from the title, also on pages with a link or a notice above it.
addEventListener('keydown', (event) => {
  const undoButton = $('#toast button');
  if (event.key !== 'Tab' || !event.shiftKey || !undoButton || document.activeElement !== $('h1', main)) return;
  event.preventDefault();
  undoButton.focus();
});
// The message never leaves while the keyboard is on its Undo button.
$('#toast').addEventListener('focusin', () => clearTimeout(toastTimer));
$('#toast').addEventListener('focusout', () => { clearTimeout(toastTimer); toastTimer = setTimeout(hideToast, 5000); });
function hideToast() {
  undoing = null;
  $('#toast').classList.remove('show');
  $('#toast button')?.remove();
}

// ---------- Locking ----------

/** What is saved next to the data when the lock changes. Written together with it, so they can never disagree. */
const lockRecords = (key) => ({
  open: null,
  deviceKey: key.level === 'none' ? key.raw : null,
  ...(!key.level || key.level === 'strong' ? { backupKey: null } : {}), // strong passcodes protect backups themselves
});

// "Lock again after" minutes or more: the key stays on the device until then. These writes run one at a time,
// and check that the app is still unlocked, so a late one can't bring the key back after locking.
let staying = Promise.resolve();
let stayedAt = 0;
function stayUnlocked(force = false) {
  const mine = session;
  const minutes = state?.settings.lockAfter;
  if (!mine || mine.level === 'none' || typeof minutes !== 'number') return;
  if (!force && Date.now() - stayedAt < 15_000) return;
  stayedAt = Date.now();
  staying = staying.then(async () => {
    if (session !== mine || typeof state.settings.lockAfter !== 'number') return;
    const { key, salt, iterations, level } = mine;
    await write('open', { key, salt, iterations, level, last: lastActive, minutes: state.settings.lockAfter });
  }).catch((e) => console.warn('Could not stay unlocked', e)); // then it only asks for the passcode sooner
}
function forgetKey() {
  staying = staying.then(() => write('open', null)).catch((e) => console.warn(e));
}

/** Opens without asking, if the last tap was recent enough. */
async function resume(box) {
  const record = await read('open').catch(() => null);
  if (!record) return false;
  if (staysOpen(record, box, Date.now())) {
    const { key, salt, iterations, level } = record;
    const kept = { key, salt, iterations, ...(level ? { level } : {}) };
    const text = await openWithKey(box, kept).catch(() => null);
    if (text) { openBudget(B.openSaved(text), kept); return true; }
  }
  forgetKey();
  return false;
}

/** Opens the saved data without a passcode if there is a way to, or shows the lock screen. */
async function openOrLock() {
  const box = await read('vault');
  try {
    if (box.level === 'none') {
      const key = await deviceSession({ raw: await read('deviceKey'), salt: box.salt });
      openBudget(B.openSaved(await openWithKey(box, key)), key);
    } else if (!await resume(box)) { showLock(box); return; }
  } catch (error) {
    showProblem(error, box);
    return;
  }
  try { await catchUp(); } catch (error) { toast(explain(error)); }
}

/** The data is there but can't be opened. It is never touched. */
function showProblem(error, box) {
  if (!(error instanceof B.UpdateError)) console.error(error);
  showGate(G.updateFailed(error instanceof B.UpdateError ? error.message : t.trouble.unreadable, box.level !== 'none'));
}

function openBudget(nextState, nextSession) {
  state = nextState;
  session = nextSession;
  gate = null;
  firstRun = {};
  photo = null;
  showLook();
  photoLoad = loadPhoto();
  lastActive = Date.now();
  stayUnlocked(true);
  today = todayISO();
  resetPeriod();
  tabs?.postMessage('opened');
  if (route() === 'welcome') history.replaceState(null, '', '#home'); // closed during a replay: open the budget, not the story
  render();
  atTitle();
}

/** Forgets the key and the data, and clears them off the screen. Another tab taking over keeps the saved key. */
function lock(takenOver = false) {
  if (!session) return;
  const { level } = session;
  session = null;
  if (!takenOver) forgetKey();
  firstRun = {};
  state = null;
  photo = null;
  payForm = newPayForm();
  Object.assign(filter, noFilter);
  lending.startOver();
  inOut.startOver();
  closeSheet();
  sheet.innerHTML = '';
  $('#toast').textContent = '';
  hideToast();
  if (level === 'none') showGate(G.elsewhere()); else showLock({ level });
}

function lockIfIdle() {
  if (!session || session.level === 'none') return;
  const { lockAfter } = state.settings;
  const idle = Date.now() - lastActive;
  if (idle < 0 || idle >= (typeof lockAfter === 'number' ? lockAfter : 2) * MINUTE) lock();
}

let countdown;
let lockLevel;
function showLock({ level }) {
  lockLevel = level;
  showGate(G.locked(level));
  tickLock();
}
async function tickLock() {
  clearTimeout(countdown);
  const button = $('[data-unlock]');
  if (!button) return;
  const wait = waitMs(await read('attempts'), Date.now(), lockLevel);
  button.disabled = wait > 0;
  const s = Math.ceil(wait / 1000);
  button.textContent = wait ? t.lock.tryAgainIn(`${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`) : t.lock.unlock;
  if (wait) countdown = setTimeout(tickLock, 500);
}

/** Checks a passcode against the saved data. Every wrong try makes the next wait longer. */
async function tryPasscode(box, passcode) {
  if (!passcode) throw new B.BudgetError(t.lock.errors.empty);
  const attempts = await read('attempts');
  const wait = waitMs(attempts, Date.now(), box.level);
  if (wait) throw new B.BudgetError(t.lock.errors.wait(Math.ceil(wait / 1000)));
  const count = (attempts?.count ?? 0) + 1;
  // Counted before checking, so closing the app mid-check can't dodge the delay.
  await write('attempts', { count, at: Date.now() });
  try {
    const opened = await openWithPasscode(box, passcode);
    await write('attempts', null);
    return opened;
  } catch (error) {
    await write('attempts', { count, at: Date.now() });
    throw error;
  }
}

async function unlock(passcode) {
  const box = await read('vault');
  try {
    const opened = await tryPasscode(box, passcode);
    openBudget(B.openSaved(opened.text), opened.session);
  } catch (error) {
    if (error instanceof B.UpdateError) { showProblem(error, box); return; }
    $('[name=passcode]', main).value = '';
    throw error;
  } finally {
    if (gate) await tickLock();
  }
  await catchUp();
}

// Only one tab stays unlocked, so two tabs can't overwrite each other.
const tabs = 'BroadcastChannel' in window ? new BroadcastChannel('budget-app') : null;
if (tabs) tabs.onmessage = () => lock(true);

// ---------- First run ----------

async function newKeyFrom(data) {
  const level = data.get('level');
  if (level === 'none') return createDeviceKey();
  if (data.get('passcode') !== data.get('again')) throw new B.BudgetError(t.lock.errors.different);
  if (data.get('passcode') && !data.has('understood')) throw new B.BudgetError(t.lock.errors.understand);
  return createKey(data.get('passcode'), level);
}
const minutesOr = (value) => (Number(value) || value); // "5" is minutes, "now" stays a word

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
    if (blank) throw new B.BudgetError(t.setup.errors.payFirst((SUGGESTED[blank.key] ?? blank).name));
    Object.assign(answers, { leftoverKey: data.get('leftoverKey'), overflowKey: data.get('overflowKey') });
  }
  if (data.has('weekly')) {
    answers.weekStartsOn = Number(data.get('weekStartsOn'));
    if (data.has('reset')) {
      const fixed = data.get('resetMode') === 'fixed';
      answers.reset = { mode: fixed ? 'fixed' : 'all', amountCents: fixed ? amountFrom(data, 'resetAmount') : 0, to: data.get('resetTo') };
    }
  }
  if (payday || data.has('weekly')) {
    answers.paySchedule = readSchedule(data);
    B.checkSchedule(answers.paySchedule);
  }
  const name = data.get('payoutName').trim();
  if (data.has('payouts') && (name || data.get('payoutAmount').trim())) {
    answers.payout = { name, amountCents: cents('payoutAmount'), dayOfMonth: Number(data.get('payoutDay')), envelopeKey: data.get('payoutFrom') };
  }
  const next = newBudget(today, answers);
  if (answers.reset) B.setReset(next, answers.reset);
  return next;
}

function showSetup() {
  firstRun.own = [];
  showGate(G.setup(!!session, today));
}

/** Saves the very first budget on this device, together with its lock. */
async function startBudget(message) {
  const { state: ready, session: key, photo: found = null, backupKey = null } = firstRun;
  await writeAll({
    vault: await seal(JSON.stringify(ready), key),
    photo: found && await seal(found, key),
    ...(backupKey ? { backupKey } : {}),
    ...lockRecords(key),
  });
  openBudget(ready, key);
  toast(message);
  await catchUp();
}

/** The encrypted file is made ahead of the tap, because iPhones only allow sharing right after one. */
async function firstBackup(newState) {
  newState.settings.lockAfter = firstRun.lockAfter;
  firstRun.state = newState;
  // Lighter locks start right away. Their backups need a separate password, and Home reminds about it once there is something to lose.
  if (firstRun.session.level !== 'strong') { await startBudget(t.setup.ready); return; }
  newState.settings.lastBackupAt = today;
  firstRun.file = await backupFile(newState, firstRun.session);
  showGate(G.firstBackup(false));
}

// ---------- Slide-up sheets ----------

let onSheetSubmit = null;
let onSheetClose = null;

const TYPED = 'textarea, input:not([type=radio], [type=checkbox], [type=file], [type=color], [type=date], [type=range])';
/**
 * Keeps the sheet above the on-screen keyboard. The phone's numbers only count while someone types in the sheet:
 * at any other time there is no keyboard, and an old or wrong number would leave the sheet cut short. Zooming in isn't a keyboard either.
 */
function fitKeyboard() {
  const at = document.activeElement;
  const typing = window.visualViewport && sheet.open && sheet.contains(at) && at.matches(TYPED);
  const covered = typing ? innerHeight - visualViewport.height * visualViewport.scale - visualViewport.offsetTop : 0;
  document.documentElement.style.setProperty('--kb', `${Math.max(0, Math.round(covered))}px`);
}

function openSheet(title, body, onSubmit) {
  const closing = onSheetClose;
  onSheetClose = null;
  closing?.();
  onSheetSubmit = onSubmit;
  sheet.innerHTML = h`<div class="head"><h2 id="sheet-title" tabindex="-1" autofocus>${title}</h2><button class="link" data-act="close">${t.forms.close}</button></div>
    <form class="stack" data-form="sheet" novalidate>${body}</form>`;
  if (!sheet.open) sheet.showModal();
  fitKeyboard();
  sheet.scrollTop = 0;
  syncForm(sheet);
}
const closeSheet = () => sheet.open && sheet.close();
// This event arrives late. If another sheet has opened by then, its buttons must keep working.
sheet.addEventListener('close', () => { if (sheet.open) return; onSheetClose?.(); onSheetClose = null; onSheetSubmit = null; });
sheet.addEventListener('click', (e) => { if (e.target === sheet) closeSheet(); });

/** Asks a yes/no question. Closing the sheet any other way means no. */
function ask(title, message, yes, danger = false) {
  return new Promise((resolve) => {
    openSheet(title, h`<p>${message}</p><div class="pair"><button type="button" class="btn" data-act="close">${t.forms.goBack}</button>
      <button class="btn ${danger ? 'danger' : 'main'}">${yes}</button></div>`, () => { onSheetClose = null; closeSheet(); resolve(true); });
    onSheetClose = () => resolve(false);
  });
}

/** A copy of the budget with a change made to it. Nothing is saved. */
function tried(change) {
  const draft = structuredClone(state);
  change(draft);
  return draft;
}

/** Every envelope a change would touch, with its balance before and after. Tried on a copy, so mistakes show up here too. */
function effects(change) {
  return tried(change).envelopes.map((e) => ({ name: e.name, after: e.balanceCents, before: state.envelopes.find((x) => x.id === e.id)?.balanceCents ?? 0 }))
    .filter((e) => e.before !== e.after);
}

/** "Food goes to $10.00 and Savings goes to $5.00." */
const goesTo = (change) => {
  const list = effects(change).map((e) => [e.name, formatMoney(e.after)]);
  return list.length ? t.balancesAfter(list) : t.noBalanceChanges;
};

/** What a change would do to cash and bank that wasn't asked for, in words. Empty while Cash and bank is off. */
const cashNotes = (change) => notesOf(tried(change)).map((n) => ` ${noteText(state, n)}`).join('');

/** Asks before a balance drops below zero, money comes from the place that wasn't chosen, or money leaves a protected envelope. One question for all. */
async function okBelowZero(change, how) {
  const warning = V.warningFor(state, tried(change), how);
  return !warning || ask(warning.title, warning.message, t.saveAnyway);
}

const amountFrom = (data, key = 'amount') => {
  const cents = parseMoney(data.get(key));
  if (cents === null) throw new B.BudgetError(t.refused.amountLike);
  return cents;
};

/** Saves a change and says so. `undo` gets the change's result and returns the change that takes it back. */
async function finish(change, message, undo = null) {
  const undoable = (s) => JSON.stringify([s?.history, s?.tabEntries, s?.people, s?.debts, s?.plans, s?.cash]);
  const before = undoable(state);
  const result = await commit(change);
  const same = before === undoable(state);
  closeSheet();
  if (!state) return;
  render();
  toast(message, undo && !same ? undo(result) : null);
  // From the title, Undo is one step back. A box that was ticked keeps its place, because unticking it undoes it.
  const at = document.activeElement;
  if (!sheet.open && (at === document.body || (undoing && !at.matches('[type=checkbox]')))) toTitle();
}
const removeAdded = (entry) => (s) => B.voidEntry(s, entry.id);
const takeBack = (id) => () => (s) => B.undoChange(s, id);

/** Checks a change on a copy first, so mistakes show up before anything is saved. */
const tryOut = (change) => change(structuredClone(state));

let quickAt = 0;

// ---------- Taps ----------

const actions = {
  go: ({ to }) => go(to),
  close: closeSheet,
  more: () => { limit += 100; render(); },

  purchase() {
    openSheet(t.addPurchase, V.purchaseSheet(state, today), async (data) => {
      const input = { envelopeId: data.get('envelopeId'), amountCents: amountFrom(data), note: data.get('note'), categoryId: data.get('categoryId'), date: data.get('date'), today, place: placeIn(data) };
      const change = (s) => B.addPurchase(s, input);
      if (await okBelowZero(change)) await finish(change, t.forms.purchaseSaved, removeAdded);
    });
  },
  async quick({ id }) {
    if (Date.now() - quickAt < 700) return; // a double tap adds it once
    quickAt = Date.now();
    const { name, amountCents, envelopeId } = B.findQuickAdd(state, id);
    const change = (s) => B.quickPurchase(s, id, today);
    if (await okBelowZero(change)) await finish(change, t.quickForm.bought(name, formatMoney(amountCents), B.getEnvelope(state, envelopeId).name), removeAdded);
    quickAt = Date.now();
  },
  'quick-more': () => openSheet(t.homePage.quickMoreTitle, V.quickMoreSheet(state)),
  async undo() {
    const change = undoing;
    hideToast();
    if (change && await okBelowZero(change, { fixing: true })) await finish(change, t.forms.undone);
  },
  afford() {
    openSheet(t.homePage.afford, V.affordSheet(state), () => document.activeElement?.blur());
  },
  'choose-left'() {
    openSheet(t.homePage.left, V.leftSheet(state), (data) => finish((s) => B.setCounted(s, data.getAll('counted')), t.savedDone));
  },
  'clear-search'() {
    Object.assign(filter, { historySearch: '', historyEnvelopeId: '', historyFrom: '', historyTo: '' });
    limit = 50;
    render();
  },

  move({ id, dir }) {
    const env = B.getEnvelope(state, id);
    openSheet(dir === 'in' ? t.forms.addTo(env.name) : t.forms.takeFrom(env.name), V.moveSheet(state, env, dir, today), async (data) => {
      const input = { envelopeId: id, amountCents: amountFrom(data), note: data.get('note'), date: data.get('date'), today, place: placeIn(data) };
      const change = (s) => (dir === 'in' ? B.deposit : B.withdraw)(s, input);
      if (await okBelowZero(change)) await finish(change, dir === 'in' ? t.forms.moneyAdded : t.forms.moneyTaken, removeAdded);
    });
  },
  transfer({ id }) {
    openSheet(t.moveMoney, V.transferSheet(state, id, today), async (data) => {
      const input = { fromId: data.get('fromId'), toId: data.get('toId'), amountCents: amountFrom(data), note: data.get('note'), date: data.get('date'), today, place: placeIn(data) };
      const change = (s) => B.transfer(s, input);
      if (await okBelowZero(change)) await finish(change, t.forms.moneyMoved, removeAdded);
    });
  },

  entry({ id }) {
    const entry = state.history.find((x) => x.id === id);
    const onTab = tabEntryOf(state, entry);
    if (onTab) { actions['tab-entry']({ id: onTab.id }); return; }
    const owed = debtOf(state, entry);
    if (owed && !B.hasFeature(state, 'owing')) throw new B.BudgetError(t.debts.errors.off);
    if (owed) { if (owed.x) actions['debt-entry']({ id: owed.x.id }); else if (owed.debt.voided) go(`debt/${owed.debt.id}`); else actions['debt-edit']({ id: owed.debt.id }); return; }
    const onPlan = planOf(state, entry);
    if (onPlan && !B.hasFeature(state, 'payoff')) throw new B.BudgetError(t.plans.errors.off);
    if (onPlan) { actions['plan-entry']({ id: onPlan.x.id }); return; }
    openSheet(entry.voided ? t.deletedTitle : t.entryForm.edit, V.entrySheet(state, entry, today), async (data) => {
      if (entry.voided) return;
      const input = { amountCents: amountFrom(data), note: data.get('note'), date: data.get('date'), today, place: placeIn(data) };
      const change = B.isMove(entry)
        ? (s) => B.editMove(s, id, { ...input, fromId: data.get('fromId'), toId: data.get('toId') })
        : (s) => B.editEntry(s, id, { ...input, categoryId: data.get('categoryId'), envelopeId: data.get('envelopeId') ?? entry.envelopeId });
      if (await okBelowZero(change)) await finish(change, t.updated, takeBack(id));
    });
  },

  async void({ id }) {
    const change = (s) => B.voidEntry(s, id);
    const yes = await ask(t.deleteTitle, `${goesTo(change)}${cashNotes(change)} ${t.entryForm.deleteAbout}`, t.deleteYes, true);
    if (yes) await finish(change, t.removed, takeBack(id));
  },
  async 'bring-back'({ id }) {
    const change = (s) => B.undoChange(s, id);
    if (await okBelowZero(change)) await finish(change, t.isBack, () => (s) => B.voidEntry(s, id));
  },

  // Payday
  'pay-back'() {
    const hasAsk = B.activeEnvelopes(state).some((e) => e.rule?.type === 'ask');
    payForm.shortIds = [];
    payForm.step = payForm.step === 'ask' || !hasAsk ? 'amount' : 'ask';
    render();
    toTitle();
  },
  'pay-short'({ id }) {
    payForm.shortIds.push(id);
    showPlan();
  },
  async 'pay-save'(_, button) {
    button.disabled = true;
    const [paid] = await commit((s) => B.savePayday(s, { ...payForm, today }));
    payForm = newPayForm();
    go(cash.nextAfterPayday(paid.groupId));
    toast(t.paydayPage.saved);
  },
  async 'undo-payday'({ id }) {
    const yes = await ask(t.paydayPage.undoTitle, `${t.paydayPage.undoAbout}${cashNotes((s) => B.voidGroup(s, id))}`, t.paydayPage.undoYes, true);
    const ids = state.history.filter((x) => x.groupId === id && !x.voided).map((x) => x.id);
    if (yes) await finish((s) => B.voidGroup(s, id), t.paydayPage.undoDone, () => (s) => ids.forEach((x) => B.undoChange(s, x)));
  },

  // Settings
  'edit-quick'({ id }) {
    openSheet(id ? t.quickForm.edit : t.quickForm.add, V.quickSheet(state, id ? B.findQuickAdd(state, id) : {}), async (data) => {
      const fields = { name: data.get('name'), amountCents: amountFrom(data), envelopeId: data.get('envelopeId'), categoryId: data.get('categoryId'), note: data.get('note') };
      await finish((s) => B.saveQuickAdd(s, id, fields), t.quickForm.saved);
    });
  },
  'reorder-quick': async ({ id, dir }) => { await commit((s) => B.moveQuickAdd(s, id, Number(dir))); render(); },
  async 'delete-quick'({ id }) {
    const yes = await ask(t.quickForm.deleteTitle(B.findQuickAdd(state, id).name), t.quickForm.deleteAbout, t.quickForm.delete, true);
    if (yes) await finish((s) => B.deleteQuickAdd(s, id), t.quickForm.deleted);
  },
  'edit-envelope'({ id }) {
    const env = id ? B.getEnvelope(state, id) : { name: '', icon: ICONS[5], color: COLORS[5], targetCents: null, countsTowardSpendable: false, withdrawalNeeds: null, rule: null };
    openSheet(id ? t.envelopeForm.edit(env.name) : t.addEnvelope, V.envelopeSheet(state, env, COLORS, ICONS), async (data) => {
      const type = data.get('ruleType'); // missing while payday rules are off, so the old rule is kept
      const kept = env.rule?.capAtTarget && !data.get('target').trim() ? { ...env.rule, capAtTarget: false } : env.rule;
      const fields = {
        name: data.get('name'), icon: data.get('icon'), color: data.get('color'),
        targetCents: data.get('target').trim() ? amountFrom(data, 'target') : null,
        countsTowardSpendable: data.has('spendable'), withdrawalNeeds: data.get('needs') || null, ...(data.has('kept') ? { kept: data.get('kept') } : {}),
        ...(B.hasFeature(state, 'protect') ? { protected: data.has('protected') } : {}),
        rule: type === null ? kept : type === 'none' ? null : type !== 'fixed' ? { type } : {
          type, amountCents: amountFrom(data, 'ruleAmount'), capAtTarget: data.has('cap'), overflowToId: data.get('overflow') || null,
        },
      };
      await finish((s) => B.saveEnvelope(s, id, fields), t.envelopeForm.saved);
      payForm = newPayForm();
    });
  },
  reorder: async ({ id, dir }) => { await commit((s) => B.moveEnvelope(s, id, Number(dir))); render(); },
  archive: ({ id }) => finish((s) => B.archiveEnvelope(s, id), t.envelopeForm.archived),
  unarchive: ({ id }) => finish((s) => B.unarchiveEnvelope(s, id), t.envelopeForm.isBack),

  'edit-category'({ id }) {
    const category = state.categories.find((c) => c.id === id) ?? { name: '', color: COLORS[5] };
    openSheet(id ? t.categoryForm.edit : t.categoryForm.add, V.categorySheet(category, COLORS), async (data) => {
      const fields = { name: data.get('name').trim(), color: data.get('color'), archived: data.has('archived') };
      if (!fields.name) throw new B.BudgetError(t.refused.categoryName);
      if (fields.archived && !state.categories.some((c) => c.id !== id && !c.archived)) throw new B.BudgetError(t.refused.oneCategory);
      await finish((s) => {
        if (id) Object.assign(s.categories.find((c) => c.id === id), fields);
        else s.categories.push({ id: B.newId('cat'), ...fields });
      }, t.categoryForm.saved);
    });
  },
  'edit-payout'({ id }) {
    const payout = id ? state.scheduledPayouts.find((p) => p.id === id) : { name: '', amountCents: 0, dayOfMonth: 1, envelopeId: null };
    openSheet(id ? t.payoutForm.edit : t.payoutForm.add, V.payoutSheet(state, payout), async (data) => {
      const fields = { name: data.get('name'), amountCents: amountFrom(data), dayOfMonth: Number(data.get('dayOfMonth')), envelopeId: data.get('envelopeId') };
      if (!fields.amountCents) throw new B.BudgetError(t.errors.positive);
      const { lastAppliedMonth, dayOfMonth } = tryOut((s) => B.savePayout(s, id, fields, today));
      await finish((s) => B.savePayout(s, id, fields, today), t.payoutForm.saved(showDate(B.nextPayoutDate({ lastAppliedMonth, dayOfMonth }), today)));
    });
  },
  async 'delete-payout'({ id }) {
    const { name } = state.scheduledPayouts.find((p) => p.id === id);
    const yes = await ask(t.payoutForm.deleteTitle(name), t.payoutForm.deleteAbout, t.payoutForm.delete, true);
    if (yes) await finish((s) => B.deletePayout(s, id), t.payoutForm.deleted);
  },
  // Leftover money
  leftover: openLeftover,
  'leftover-keep': () => finish((s) => B.settleLeftover(s, 0, today), t.leftoverForm.kept),
  async 'undo-leftover'({ id }) {
    const change = (s) => B.voidGroup(s, id);
    const yes = await ask(t.leftoverForm.undoTitle, `${goesTo(change)} ${t.leftoverForm.undoAbout}`, t.undo);
    if (yes) await finish(change, t.leftoverForm.undone, takeBack(state.history.find((x) => x.groupId === id).id));
  },
  'edit-reset'() {
    openSheet(t.leftoverForm.offerTitle, V.resetSheet(state), async (data) => {
      const mode = data.get('resetMode');
      const amountCents = mode === 'fixed' ? amountFrom(data, 'resetAmount') : 0;
      await finish((s) => B.setReset(s, { mode, amountCents }), t.savedDone);
    });
  },
  'edit-schedule'() {
    openSheet(B.hasFeature(state, 'payday') ? t.featuresPage.schedule : t.featuresPage.period, V.scheduleSheet(state, today), async (data) => {
      const schedule = readSchedule(data);
      await finish((s) => B.setPaySchedule(s, schedule, today), t.scheduleForm.saved);
      resetPeriod();
    });
  },

  // Appearance
  async look({ key, value }) {
    await commit((s) => B.setLook(s, { [key]: value || null }));
    render();
  },
  async 'remove-photo'() {
    const yes = await ask(t.lookPage.removeTitle, t.lookPage.removeAbout, t.lookPage.removePhoto);
    if (!yes) return;
    await commit((s) => B.setLook(s, { photo: false, backupPhoto: false }), null, null);
    closeSheet();
    render();
    toast(t.lookPage.removed);
  },
  async 'reset-look'() {
    const yes = !state.settings.appearance.photo
      || await ask(t.lookPage.resetTitle, t.lookPage.resetAbout, t.lookPage.reset);
    if (!yes) return;
    await commit((s) => B.setLook(s, defaultLook()), null, null);
    closeSheet();
    render();
    toast(t.lookPage.resetDone);
  },

  preset({ id }) {
    const form = $('[data-form=setup]');
    const { envelopes, features, overflowKey = '', payoutName = '', resetTo = 'ask' } = PRESETS[id];
    for (const key of Object.keys(SUGGESTED)) form.elements[`has-${key}`].checked = envelopes.includes(key);
    for (const f of ['payday', 'payouts', 'weekly', 'reset']) form.elements[f].checked = features.includes(f);
    form.elements.overflowKey.dataset.prefer = overflowKey;
    form.elements.resetTo.dataset.prefer = resetTo;
    if (['', PRESETS.full.payoutName].includes(form.elements.payoutName.value)) form.elements.payoutName.value = payoutName;
    form.querySelectorAll('[data-act=preset]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.id === id));
    syncForm(form);
  },
  'add-own'() {
    openSheet(t.setup.addOwn, G.ownSheet(firstRun.own.length + 5), (data) => {
      const own = { name: data.get('name').trim(), color: data.get('color'), targetCents: data.get('target').trim() ? amountFrom(data, 'target') : 0 };
      if (!own.name) throw new B.BudgetError(t.refused.envelopeName);
      const key = `own${firstRun.own.push(own) - 1}`;
      $('#ticks').insertAdjacentHTML('beforeend', G.envelopeTick(key, { ...own, icon: '⭐️' }, true));
      $('#pays').insertAdjacentHTML('beforeend', G.envelopePay(key, own.name));
      closeSheet();
      syncForm($('[data-form=setup]'));
    });
  },
  'setup-cancel': leaveSetup,
  async 'setup-again'() {
    const yes = await ask(t.startOverPage.againTitle, t.startOverPage.againAbout + losesTabs(), t.startOverPage.againYes);
    if (yes) showSetup();
  },
  async 'first-export'() {
    if (await exportFile(firstRun.file)) showGate(G.firstBackup(true));
  },
  'first-finish': () => startBudget(t.backups.encryptionOn),

  // The welcome story
  'story-step': ({ to }) => showStory(Number(to)),
  async 'story-end'() {
    if (state) { go('settings/start-over'); return; }
    showLockChoice();
    await write('welcomed', true).catch((e) => console.warn(e)); // then it only shows once more
  },
  'home-screen': () => openSheet(homeScreen.title, homeScreen.body),
  'story-replay'() {
    storyStep = 0;
    go('welcome');
  },

  // Lock screens and passcodes
  lock: () => lock(),
  'open-here': () => openOrLock(),
  'try-again': () => location.reload(),
  // The words are read while the app loads, so it reopens once. The budget itself is not touched.
  async language({ to }) {
    if (to === language) { go('settings'); return; }
    await busy;
    await write('language', to);
    if (state) {
      stayUnlocked(true);
      await staying;
      history.replaceState(null, '', '#settings');
    }
    location.reload();
  },
  async 'save-original'() {
    await exportFile(new File([JSON.stringify(await read('vault'))], `budget-original-${todayISO()}.json`, { type: 'application/json' }));
  },
  reveal(_, button) {
    const show = button.getAttribute('aria-pressed') !== 'true';
    showSecrets(button.closest('form'), show);
  },
  suggest(_, button) {
    const form = button.closest('form');
    form.elements.passcode.value = form.elements.again.value = suggestPassphrase();
    showSecrets(form, true);
  },
  'change-passcode'() {
    const { level = 'strong' } = session;
    openSheet(level === 'none' ? t.securityPage.addPasscode : t.securityPage.changePasscode, h`
      ${level === 'none' ? G.lockFields('strong', false) : G.lockFields(level, false, G.currentPasscode(session.level))}
      <p class="muted small">${t.lock.olderBackups}</p>
      <p class="error" role="alert"></p><button class="btn main">${t.save}</button>`, async (data) => {
      if (level !== 'none') await tryPasscode(await read('vault'), data.get('current'));
      const next = await newKeyFrom(data);
      const backupsChange = ![level, next.level].every((l) => l !== 'strong'); // otherwise the backup password stays the same
      await photoLoad;
      const kept = photo; // locked with the new key too, or dropped if it could not be opened
      await commit((s) => {
        if (backupsChange && s.settings.lastBackupAt) s.settings.passcodeChanged = true;
        if (!kept) B.setLook(s, { photo: false, backupPhoto: false });
      }, next, kept);
      closeSheet();
      render();
      toast(next.level === 'none' ? t.lock.removed : t.lock.saved);
    });
  },

  async backup() {
    const key = await backupSession();
    if (!key) { actions['backup-password'](); return; }
    if (!await exportFile(await backupFile(state, key))) return;
    await commit((s) => B.backedUp(s, today));
    closeSheet();
    render();
    toast(t.backups.saved);
  },
  /** Saving the file is a separate tap, because iPhones only allow sharing right after one. */
  'backup-password'() {
    openSheet(t.backups.choose, h`${G.backupPasswordFields}<p class="error" role="alert"></p><button class="btn main">${t.setup.continue}</button>`, async (data) => {
      if (data.get('passcode') !== data.get('again')) throw new B.BudgetError(t.backups.errors.different);
      const mine = session;
      const key = await createBackupKey(data.get('passcode'));
      if (session !== mine) return;
      await write('backupKey', key);
      openSheet(t.backups.passwordSaved, h`<p>${t.backups.passwordSavedAbout}</p>
        <button type="button" class="btn main" data-act="backup">${t.saveBackup}</button>`);
    });
  },
  async reset() {
    const yes = await ask(t.startOverPage.resetTitle, t.startOverPage.resetAbout + losesTabs(), t.startOverPage.reset, true);
    if (!yes) return;
    await finish((s) => B.resetToEmpty(s, today), t.startOverPage.resetDone);
    go('home');
  },
};

const lending = tabActions({ budget: () => state, today: () => today, openSheet, ask, finish, okBelowZero, goesTo, amountFrom, tryOut, toast, exportFile, shareText });
const shared = { budget: () => state, today: () => today, go, openSheet, ask, finish, okBelowZero, goesTo, amountFrom, tryOut };
const payoff = planActions(shared);
const cash = cashActions({ ...shared, commit, render, toast, notesFrom: (change) => notesOf(tried(change)) });
const inOut = inOutActions({ ...shared, render, atTitle, cashNotes });
Object.assign(actions, lending.actions, debtActions(shared), payoff.actions, cash.actions, inOut.actions);
const losesTabs = () => (state?.people.length ? t.losesTabs(state.people.length) : '') + (state?.debts.length ? t.debts.loses(state.debts.length) : '')
  + (state?.plans.length ? t.plans.loses(state.plans.length) : '');

function replace(target, source) {
  Object.keys(target).forEach((k) => delete target[k]);
  Object.assign(target, source);
}

/** The photo goes in only when the person ticked it. */
const backupFile = async (data, key) =>
  new File([JSON.stringify(await seal(JSON.stringify(data.settings.appearance.backupPhoto && photo ? { ...data, photo } : data), key))], `budget-backup-${today}.json`, { type: 'application/json' });

/** A strong passcode protects backups too. Otherwise they use the backup password, or null if none is set yet. */
async function backupSession() {
  if (!session.level || session.level === 'strong') return session;
  const key = await read('backupKey').catch(() => null);
  return key?.key ? key : null;
}

function showSecrets(form, show) {
  form.querySelectorAll('[data-secret]').forEach((el) => { el.type = show ? 'text' : 'password'; });
  const button = $('[data-act=reveal]', form);
  button.textContent = show ? t.lock.hide : t.lock.show;
  button.setAttribute('aria-pressed', show);
}

/** Opens the iPhone share menu, or downloads on a computer. False means the person backed out. */
async function exportFile(file) {
  pickingAt = Date.now();
  if (navigator.maxTouchPoints > 0 && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; } catch (error) {
      if (error.name === 'AbortError') return false;
    }
  }
  download(file);
  return true;
}

/** Opens the iPhone share menu with a message, or copies it on a computer. Returns 'shared', 'copied' or null if the person backed out. */
async function shareText(text) {
  pickingAt = Date.now();
  try {
    if (navigator.maxTouchPoints > 0 && navigator.share) { await navigator.share({ text }); return 'shared'; }
    await navigator.clipboard.writeText(text);
    return 'copied';
  } catch (error) {
    if (error.name === 'AbortError') return null;
    throw new B.BudgetError(t.statement.errors.share);
  }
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
  atTitle();
}

const forms = {
  'what-if': () => document.activeElement?.blur(), // it already answers while typing
  unlock: (data) => unlock(data.get('passcode')),
  async 'first-passcode'(data) {
    const key = await newKeyFrom(data);
    if (firstRun.state) { // a backup is open and only needed a lock
      if (key.level === 'strong') delete firstRun.backupKey;
      firstRun.session = key;
      await startBudget(t.backups.restored);
      return;
    }
    firstRun = { session: key, lockAfter: minutesOr(data.get('lockAfter')) };
    showSetup();
  },
  async setup(data) {
    const next = readSetup(data);
    if (!session) { await firstBackup(next); return; }
    await commit((s) => { // setting up again: encryption is already on, and the look is kept
      const { appearance, lockAfter, backupEvery } = s.settings;
      replace(s, next);
      Object.assign(s.settings, { appearance, lockAfter, backupEvery });
    });
    payForm = newPayForm();
    resetPeriod();
    location.hash = 'home';
    leaveSetup();
    toast(t.setup.newReady);
  },
  'pay-amount'(data) {
    const payCents = amountFrom(data);
    const date = data.get('date');
    if (date > today) throw new B.BudgetError(t.errors.future);
    B.previewPayday(state, { payCents, date });
    Object.assign(payForm, { payText: data.get('amount'), payCents, date, shortIds: [] });
    if (!B.activeEnvelopes(state).some((e) => e.rule?.type === 'ask')) { payForm.askCents = {}; return showPlan(); }
    payForm.step = 'ask';
    render();
    atTitle();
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
  ...inOut.forms,
};

// ---------- Listening ----------

document.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-act]');
  if (!button) return;
  // Safari doesn't put the keyboard's place on a button that is tapped. With it there, closing a form or drawing the screen again can go back to it.
  if ([document.body, main].includes(document.activeElement)) button.focus({ preventScroll: true });
  try {
    await actions[button.dataset.act](button.dataset, button);
  } catch (error) {
    const box = sheet.open && $('.error', sheet);
    if (error.links) showLinks(error); else if (box) box.textContent = explain(error); else toast(explain(error));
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
  const { look } = event.target.dataset;
  if (look && event.target.type !== 'checkbox') { // try it out while choosing; saved on "change"
    showLook({ ...state.settings.appearance, [look]: look === 'dim' ? Number(event.target.value) : event.target.value });
  }
  if ('afford' in event.target.dataset) {
    const { amount, envelopeId } = event.target.form.elements;
    $('#afford-result').innerHTML = V.affordResult(state, envelopeId.value, parseMoney(amount.value));
  }
  if (event.target.form?.dataset.form === 'pay-ask') { // shows what the split would be so far. Nothing is saved, and an amount that can't be read yet counts as none
    const askCents = Object.fromEntries([...new FormData(event.target.form)].map(([id, text]) => [id, parseMoney(text) ?? 0]));
    $('#pay-so-far').innerHTML = V.paySoFar(state, B.previewPayday(state, { ...payForm, askCents }));
  }
  if ('leftover' in event.target.dataset) {
    const pending = B.pendingLeftover(state, today);
    if (!pending) return;
    const cents = parseMoney(event.target.form.elements.amount.value);
    const fits = cents !== null && cents <= pending.leftoverCents;
    $('#leftover-preview').innerHTML = fits ? V.leftoverPreview(state, pending, cents, event.target.form.elements.toId.value) : h`${t.leftoverForm.tooMuch(formatMoney(pending.leftoverCents))}`;
  }
  if (event.target.form?.querySelector('#cover-preview')) lending.preview(); // the date counts too: it decides how much interest is owed
  if (event.target.form?.querySelector('#plan-answer')) payoff.typed(event.target);
  if (event.target.form?.dataset.form?.startsWith('in-out')) inOut.typed(event.target);
  if ('rateForm' in event.target.dataset) lending.rateTyped(event.target.form);
  if ('help' in event.target.dataset) {
    helpSearch = event.target.value;
    $('#help-results').innerHTML = helpResults(helpSearch);
  }
  const { filter: key } = event.target.dataset;
  if (key) {
    filter[key] = event.target.value;
    if (key.startsWith('history')) $('#history-results').innerHTML = V.historyResults(state, filter, today, limit);
    else {
      const open = $('#spending-kinds details')?.open;
      for (const [part, html] of Object.entries(V.spendingParts(state, filter, today))) $(`#spending-${part}`).innerHTML = html;
      if (open && $('#spending-kinds details')) $('#spending-kinds details').open = true;
    }
  }
});

// Choosing a file or sharing one can briefly leave the app. That alone shouldn't lock it.
let pickingAt = 0;
document.addEventListener('click', (event) => { if (event.target.type === 'file') pickingAt = Date.now(); }, true);

document.addEventListener('change', async (event) => {
  const el = event.target;
  if (el.name === 'lockAfter') $('[data-meaning]', el.closest('label')).textContent = G.lockAfterMeaning(el.value);
  try {
    if (el.form && el.name) {
      el.dataset.touched = '1';
      cash.followEnvelope(el);
      syncForm(el.form);
    }
    if (el.dataset.show) lending.show(el.dataset.show, el.checked, route().split('/')[1]);
    if (el.dataset.feature) {
      const { feature } = el.dataset;
      const before = { ...state.settings.features };
      if (!await cash.okToSwitch(feature, el.checked)) { render(); return; }
      try { await commit((s) => B.setFeature(s, feature, el.checked, today)); } finally { render(); }
      payForm = newPayForm();
      resetPeriod();
      cash.switched(before, feature, el.checked);
    }
    if (el.dataset.tick) await cash.tick(el.dataset.list, el.dataset.tick, el.checked);
    if (el.dataset.setting) {
      const key = el.dataset.setting;
      await commit((s) => {
        if (key === 'resetTo') B.setLeftoverTo(s, el.value, today);
        else if (key === 'lockAfter') B.setLockAfter(s, minutesOr(el.value));
        else if (key === 'backupEvery') B.setBackupEvery(s, el.value ? Number(el.value) : null);
        else if (key === 'weekStartsOn') B.setWeekStart(s, Number(el.value), today);
        else s.settings[key] = el.value || null;
      });
      if (key === 'lockAfter') { if (typeof state.settings.lockAfter === 'number') stayUnlocked(true); else forgetKey(); }
      resetPeriod();
      render();
      toast(t.savedDone);
    }
    if (el.dataset.look) {
      const value = el.type === 'checkbox' ? el.checked : el.type === 'range' ? Number(el.value) : el.value;
      try { await commit((s) => B.setLook(s, { [el.dataset.look]: value })); } finally { if (el.type === 'color') render(); }
    }
    if ('photo' in el.dataset && el.files[0]) {
      toast(t.lookPage.preparing);
      const small = await shrinkPhoto(el.files[0]);
      await commit((s) => B.setLook(s, { photo: true }), null, small);
      render();
      toast(t.lookPage.photoSaved);
    }
    if ('restore' in el.dataset && el.files[0]) await restore(el.files[0]);
  } catch (error) {
    if (error.links) showLinks(error); else toast(explain(error));
  } finally {
    if (el.type === 'file') el.value = '';
  }
});

async function restore(file) {
  const box = readBox(await file.text());
  if (session && box.salt === session.salt) { // made with the current passcode
    await confirmRestore(readBackup(await openWithKey(box, session)));
    return;
  }
  openSheet(t.backups.open, h`${G.backupLogin(box.level)}
    <p class="error" role="alert"></p><button class="btn main">${t.backups.open}</button>`, async (data) => {
    const opened = await openWithPasscode(box, data.get('passcode'));
    const found = readBackup(opened.text);
    if (session) { await confirmRestore(found); return; }
    B.setLook(found.next, { photo: !!found.photo });
    firstRun = { session: opened.session, state: found.next, photo: found.photo };
    if (box.level === 'backup') { // the backup password isn't a passcode, so choose a lock for this device
      firstRun.backupKey = await createBackupKey(data.get('passcode'), box.salt, box.iterations);
      closeSheet();
      showGate(G.welcome(true));
      return;
    }
    closeSheet();
    await startBudget(t.backups.restored); // new phone: keep the backup's passcode
  });
}

/** Checks a backup, and takes the photo out of the budget data if there is one. */
function readBackup(text) {
  const next = B.readState(text);
  const found = isPhotoText(next.photo) ? next.photo : null;
  delete next.photo;
  return { next, photo: found };
}

/** A backup with a look but no photo keeps the photo already on this phone, if both use one. */
async function confirmRestore({ next, photo: found }) {
  const newest = B.sortedHistory(next)[0];
  const yes = await ask(t.backups.replaceTitle,
    `${newest ? t.backups.replace(next.history.length, showDate(newest.date, today)) : t.backups.replaceEmpty(next.history.length)}${state.people.length ? t.replacesTabs(state.people.length, next.people.length) : ''}${state.debts.length ? t.debts.replaces(state.debts.length, next.debts.length) : ''}${state.plans.length ? t.plans.replaces(state.plans.length, next.plans.length) : ''}`, t.backups.restore);
  if (!yes) return;
  await photoLoad;
  const nextPhoto = found ?? (next.settings.appearance.photo ? photo : null);
  B.setLook(next, { photo: !!nextPhoto });
  await commit((s) => { // the lock and reminder belong to this device, not to the backup
    const { lockAfter, backupEvery, lastBackupAt, passcodeChanged } = s.settings;
    replace(s, next);
    Object.assign(s.settings, { lockAfter, backupEvery, lastBackupAt, passcodeChanged });
  }, null, nextPhoto);
  resetPeriod();
  closeSheet();
  render();
  toast(t.backups.restored);
  payForm = newPayForm();
  await catchUp();
}

/** Runs on opening and on a new day: due payouts first, then the finished budget period. */
async function catchUp() {
  if (!state) return;
  await postPayouts();
  const pending = state && B.pendingLeftover(state, today);
  if (!pending) return;
  if (pending.fromId && !pending.leftoverCents) {
    await commit((s) => B.settleLeftover(s, 0, today));
    render();
  } else if (!sheet.open) openLeftover(); // otherwise Home shows a reminder
}

/** Shows what would move and waits for a yes. Closing it changes nothing and leaves a reminder on Home. */
function openLeftover() {
  const pending = B.pendingLeftover(state, today);
  if (!pending) return;
  openSheet(t.leftoverForm.title[V.weekOrPeriod(state)], V.leftoverSheet(state, pending), async (data) => {
    const cents = amountFrom(data);
    const change = (s) => B.settleLeftover(s, cents, today, data.get('toId'));
    tryOut(change);
    if (B.leavingProtected(state, tried(change)).length && !await okBelowZero(change)) return;
    await finish(change, cents ? t.leftoverForm.moved : t.leftoverForm.kept, (groupId) => (s) => B.voidGroup(s, groupId));
  });
}

/** Posts payouts that came due while the app was closed, and says so. */
async function postPayouts() {
  if (!B.runScheduledPayouts(structuredClone(state), today).length) return;
  const posted = await commit((s) => B.runScheduledPayouts(s, today));
  render();
  const short = posted.filter((p) => p.shortfallCents);
  if (!short.length) { toast(t.payoutForm.takenOut(posted[0].note)); return; }
  openSheet(t.payoutForm.shortTitle, h`${short.map((p) => h`<p>${fill(t.payoutForm.short, h`<strong>${p.note}</strong>`, showDate(p.date, today), formatMoney(-p.amountCents),
    B.getEnvelope(state, p.envelopeId).name, h`<strong class="bad">${formatMoney(p.shortfallCents)}</strong>`)}</p>`)}
    <p class="muted">${t.payoutForm.shortAbout}</p>
    <button type="button" class="btn main" data-act="close">${t.forms.ok}</button>`);
}

addEventListener('hashchange', () => { limit = 50; lending.startOver(); closeSheet(); render(); atTitle(); });

// Coming back to the app on a later day: refresh the date and check payouts.
document.addEventListener('visibilitychange', async () => {
  document.body.classList.toggle('covered', document.hidden);
  if (document.hidden) {
    if (state?.settings.lockAfter === 'now' && session.level !== 'none' && Date.now() - pickingAt > 2 * MINUTE) lock();
    else stayUnlocked(true);
  } else {
    pickingAt = 0;
    lockIfIdle();
  }
  if (document.hidden || !state || todayISO() === today) return;
  today = todayISO();
  resetPeriod();
  if (payForm.step === 'amount' && !payForm.payText) payForm = newPayForm();
  if (!sheet.open) { render(); }
  try { await catchUp(); } catch (error) { toast(explain(error)); }
});

// Swiping through the welcome story. The buttons do the same.
let swipeFrom = null;
addEventListener('touchstart', (event) => {
  const [finger] = event.touches;
  swipeFrom = event.touches.length === 1 && !sheet.open && event.target.closest?.('.story') ? { x: finger.clientX, y: finger.clientY } : null;
}, { passive: true });
addEventListener('touchend', (event) => {
  if (!swipeFrom || !$('.story')) return;
  const [finger] = event.changedTouches;
  const next = storyStep + swipeStep(finger.clientX - swipeFrom.x, finger.clientY - swipeFrom.y);
  swipeFrom = null;
  if (next !== storyStep && next >= 0 && next < STEPS) showStory(next);
}, { passive: true });
addEventListener('touchcancel', () => { swipeFrom = null; }, { passive: true });

// The on-screen keyboard changes size a moment after the place moves, and a phone doesn't always say so. So this looks right away and once more.
let fitting = 0;
function fitSoon() {
  requestAnimationFrame(fitKeyboard);
  clearTimeout(fitting);
  fitting = setTimeout(fitKeyboard, 400);
}
window.visualViewport?.addEventListener('resize', fitSoon);
for (const type of ['focusin', 'focusout', 'close']) sheet.addEventListener(type, fitSoon);
document.addEventListener('visibilitychange', fitSoon); // back from another app, where the keyboard may have gone

for (const type of ['pointerdown', 'keydown', 'input', 'scroll']) {
  addEventListener(type, () => { lockIfIdle(); lastActive = Date.now(); stayUnlocked(); }, { capture: true, passive: true });
}
setInterval(lockIfIdle, 1000);

async function start() {
  if (!globalThis.crypto?.subtle) { showGate(G.blocked()); return; }
  try {
    if (await read('vault')) await openOrLock();
    else if (await read('welcomed')) showLockChoice();
    else showStory(0);
  } catch (error) {
    console.error(error);
    showGate(h`<h1>${t.trouble.noStart}</h1><p>${t.trouble.noStartWhy}</p>`);
  }
  navigator.storage?.persist?.().catch(() => {});
}

start();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Offline mode is off', e));
