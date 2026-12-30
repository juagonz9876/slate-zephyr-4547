// Screens shown before the budget opens: first-run setup and the lock screen.

import { language, t } from './text.js';
import { h } from './html.js';
import { toInput } from './money.js';
import { WEEKDAYS, ordinal } from './dates.js';
import { COLORS, PRESETS, SUGGESTED } from './seed.js';

const { lock: lockText, backups: backupText, setup: setupText, scheduleForm: scheduleText, trouble, leftoverForm: leftoverText } = t;
const error = h`<p class="error" role="alert"></p>`;

/** Lets a password manager tell the app's passcode and the backup password apart. There is no real user name. */
const account = (name) => h`<input class="offscreen" type="text" name="username" value="${name}" autocomplete="username" readonly tabindex="-1" aria-hidden="true">`;

export const passcodeField = (name, label, { hint = '', auto = 'current-password', digits = false } = {}) => h`<div class="field"><label><span>${label}</span>
  <input type="password" name="${name}" data-secret inputmode="${digits ? 'numeric' : 'text'}" autocomplete="${auto}" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="128"></label>
  ${hint ? h`<small>${hint}</small>` : ''}</div>`;
const reveal = h`<button type="button" class="link" data-act="reveal" aria-pressed="false">${lockText.show}</button>`;
const suggest = h`<button type="button" class="link" data-act="suggest">${lockText.suggest}</button>`;

const newFields = (label) => h`${passcodeField('passcode', label, { auto: 'new-password' })}${passcodeField('again', lockText.again, { auto: 'new-password' })}`;

export const LEVELS = lockText.levels;

export const lockAfterLabel = (value) => ({ now: lockText.afterNow, old: lockText.afterOld }[value] ?? lockText.durations[value]);
/** What each choice means for safety, in plain words. */
export const lockAfterMeaning = (value) => ({ now: lockText.meansNow, old: lockText.meansOld }[value] ?? lockText.meansStay(lockText.durations[value]));

export const lockAfterField = (selected, attributes) => h`<label class="field"><span>${lockText.after}</span><select ${attributes}>
  ${['now', ...(selected === 'old' ? ['old'] : []), 5, 60, 1440].map((v) => h`<option value="${v}" ${v === selected ? h`selected` : ''}>${lockAfterLabel(v)}</option>`)}</select>
  <small data-meaning>${lockAfterMeaning(selected)}</small></label>`;

/** Choosing a security level and its passcode. `first` adds the choices that are only asked once, `current` the field for the old passcode. */
export const lockFields = (level, first, current = '') => h`${account('Budget')}${current}
  <fieldset class="stack"><legend>${lockText.how}</legend>
    ${Object.entries(LEVELS).map(([id, [name, about]]) => h`<label class="check choice"><input type="radio" name="level" value="${id}" ${id === level ? h`checked` : ''}>
      <span><strong>${name}</strong><br><span class="muted small">${about}</span></span></label>`)}</fieldset>
  <div class="stack" data-when="level:strong|short">
    ${newFields(lockText.newPasscode)}
    <div class="links">${reveal}<span data-when="level:strong">${suggest}</span></div>
    ${first ? lockAfterField(5, h`name="lockAfter"`) : ''}
    <div class="notice alert" style="margin-bottom:0"><strong>${lockText.noRecovery}</strong>
      ${lockText.noReset}</div>
    <label class="check"><input type="checkbox" name="understood"> ${lockText.understand}</label></div>`;

export const backupPasswordFields = h`${account('Budget backup')}
  <p>${backupText.why}</p>
  ${newFields(backupText.password)}<div class="links">${reveal}${suggest}</div>
  <p class="muted small">${backupText.rules}</p>`;

export const currentPasscode = (level) => passcodeField('current', lockText.currentPasscode, { digits: !level || level === 'short' });
export const backupLogin = (level) => h`${account(level === 'backup' ? 'Budget backup' : 'Budget')}
  ${passcodeField('passcode', level === 'backup' ? backupText.password : backupText.passcodeFor, { hint: backupText.passcodeHint, digits: !level || level === 'short' })}
  <div class="links">${reveal}</div>`;

export const blocked = () => h`<h1>${trouble.notSecure}</h1>
  <p>${trouble.notSecureWhy}</p>`;

/** A small link to the other language, written in that language. Only for before there is a budget; later it is in Settings. */
export function languageLink() {
  const other = language === 'en' ? 'es' : 'en';
  return h`<button type="button" class="link" lang="${other}" data-act="language" data-to="${other}">${t.language.names[other]}</button>`;
}

/** The lock choice. `hint` is the name of a small link to the steps for the Home Screen, or empty when it isn't needed. */
export const welcome = (restored = false, hint = '') => h`${restored ? '' : h`<div class="language">${hint ? h`<button type="button" class="link" data-act="home-screen">${hint}</button>` : ''}${languageLink()}</div>`}<h1>${restored ? setupText.restoredTitle : setupText.lockTitle}</h1>
  <form class="card stack" data-form="first-passcode" novalidate>
    <p>${restored ? setupText.restoredAbout : setupText.lockAbout}</p>
    ${lockFields('strong', !restored)}
    ${error}<button class="btn main">${setupText.continue}</button></form>
  ${restored ? '' : h`<h2>${setupText.haveBackup}</h2>
  <label class="btn" style="position:relative">${t.restoreFile}
    <input type="file" data-restore accept=".json,application/json" style="position:absolute;inset:0;opacity:0;width:100%"></label>`}`;

const cancel = (restart) => (restart ? h`<button type="button" class="btn" data-act="setup-cancel">${setupText.keep}</button>` : '');

const money = (name, label, hint, spoken) => h`<label class="field"><span>${label}</span>
  <input name="${name}" inputmode="decimal" autocomplete="off" placeholder="0.00" ${spoken ? h`aria-label="${spoken}"` : ''}>${hint ? h`<small>${hint}</small>` : ''}</label>`;
export const weekdayOptions = (selected) => WEEKDAYS.map((d, i) => h`<option value="${i}" ${i === selected ? h`selected` : ''}>${d}</option>`);
export const dayField = (name, label, value) => h`<label class="field"><span>${label}</span><select name="${name}">
  ${Array.from({ length: 31 }, (_, i) => h`<option value="${i + 1}" ${i + 1 === value ? h`selected` : ''}>${ordinal(i + 1)}</option>`)}</select></label>`;

// data-when="field:value|value" shows a part of a form only while that field has one of those values.
// data-when="a|b:on" shows it while any of those fields does.
// `paid` is false when payday rules are off: then the schedule only sets how long a budget period is.
export function scheduleFields(s, today, paid = true) {
  return h`<label class="field"><span>${paid ? scheduleText.howOftenPaid : scheduleText.howOftenOver}</span><select name="frequency">
      ${Object.entries(scheduleText.names).map(([id, label]) => h`<option value="${id}" ${id === s.frequency ? h`selected` : ''}>${label}</option>`)}</select></label>
    <div ${paid ? h`data-when="frequency:weekly"` : h`hidden`}><label class="field"><span>${scheduleText.whichDay}</span><select name="payWeekday">${weekdayOptions(s.weekday ?? 5)}</select></label></div>
    <div data-when="frequency:biweekly"><label class="field"><span>${paid ? scheduleText.onePayday : scheduleText.firstWeek}</span><input type="date" name="payAnchor" value="${s.anchor ?? today}">
      <small>${paid ? scheduleText.onePaydayHelp : scheduleText.firstWeekHelp}</small></label></div>
    <div data-when="frequency:semimonthly|monthly">${dayField('payDay1', paid ? scheduleText.payday : scheduleText.startsOn, s.days?.[0] ?? 1)}</div>
    <div data-when="frequency:semimonthly">${dayField('payDay2', paid ? scheduleText.secondPayday : scheduleText.againOn, s.days?.[1] ?? 15)}</div>
    <p class="muted small" data-when="frequency:semimonthly|monthly">${scheduleText.shortMonths}</p>`;
}

export const FEATURES = {
  ...t.features, // payday, cushion, payouts, weekly, reset
  lending: t.feature,
  statements: t.statementFeature,
  interest: t.interestFeature,
  owing: t.debts.feature,
  payoff: t.plans.feature,
  cash: t.cash.feature,
  checklist: t.cash.checklistFeature,
  totals: t.cash.totalsFeature,
  protect: t.protect.feature,
  inout: t.inOut.feature,
};

const toggle = (id, details) => h`<div class="card"><label class="check"><input type="checkbox" name="${id}">
    <span><strong>${FEATURES[id][0]}</strong><br><span class="muted small">${FEATURES[id][1]}</span></span></label>
  <div class="stack" style="margin-top:12px" data-when="${id}:on">${details}</div></div>`;

export const LEFTOVER_CHOICES = t.leftoverChoices;

export const resetFields = (reset) => h`
  <label class="field"><span>${leftoverText.offerHow}</span><select name="resetMode">
    <option value="all">${leftoverText.offerAll}</option><option value="fixed" ${reset.mode === 'fixed' ? h`selected` : ''}>${leftoverText.offerSet}</option></select></label>
  <label class="field" data-when="resetMode:fixed"><span>${leftoverText.offerUpTo}</span>
    <input name="resetAmount" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${reset.amountCents ? toInput(reset.amountCents) : ''}"></label>
  <p class="muted small">${leftoverText.offerHelp}</p>`;

/** One tickable envelope. `key` is a suggested one's name, or own0, own1... for the person's own. */
export const envelopeTick = (key, { name, icon, color }, on) => h`<li><label class="row"><input type="checkbox" class="tick" name="has-${key}" value="${key}" data-envelope="${name}" ${on ? h`checked` : ''}>
  <span class="icon" style="--c:${color}" aria-hidden="true">${icon}</span><span class="grow">${name}</span></label></li>`;

export const envelopePay = (key, name) => (key === 'cushion'
  ? h`<p class="muted small" data-pay="${key}">${setupText.cushionAsks(name)}</p>`
  : h`<div class="pair" data-pay="${key}">${money(`pay-${key}`, setupText.eachPayday(name))}${money(`stop-${key}`, setupText.stopAt, '', t.labelFor(setupText.stopAt, name))}</div>`);

/** Options for "which envelope" menus, limited to the ones ticked. */
export const pickedOptions = (picked, selected, empty, extra = {}) => h`${Object.entries(extra).map(([id, label]) => h`<option value="${id}" ${id === selected ? h`selected` : ''}>${label}</option>`)}${empty ? h`<option value="">${empty}</option>` : ''}
  ${picked.map(({ key, name }) => h`<option value="${key}" ${key === selected ? h`selected` : ''}>${name}</option>`)}`;

const weekStartField = (body) => h`<div data-when="frequency:weekly|biweekly">${body}</div>`;

const pickMenu = (name, label, prefer, empty, hint) => h`<label class="field"><span>${label}</span>
  <select name="${name}" data-picked data-prefer="${prefer}" data-empty="${empty}"></select>${hint ? h`<small>${hint}</small>` : ''}</label>`;

export const colorPicker = (colors, selected) => h`<fieldset><legend>${t.forms.color}</legend><div class="picker">
  ${[...new Set([...colors, selected])].map((c) => h`<label><input type="radio" name="color" value="${c}" aria-label="${t.forms.colorNames[c] ?? t.forms.otherColor}" ${c === selected ? h`checked` : ''}>
    <span class="swatch" style="--c:${c}"></span></label>`)}</div></fieldset>`;

export const setup = (restart, today) => h`<h1>${setupText.title}</h1>
  <form data-form="setup" novalidate>
    <p class="muted">${setupText.about}</p>
    <h2>${setupText.quickStart}</h2>
    <div class="presets">${Object.entries(PRESETS).map(([id, p]) => h`<button type="button" class="btn" data-act="preset" data-id="${id}" aria-pressed="false">${p.title}</button>`)}</div>
    <h2>${setupText.envelopes}</h2>
    <ul class="rows" id="ticks">${Object.entries(SUGGESTED).map(([key, e]) => envelopeTick(key, e, false))}</ul>
    <button type="button" class="btn" style="margin-top:12px" data-act="add-own">${setupText.addOwn}</button>
    <h2>${setupText.extras}</h2>
    ${toggle('payday', h`<p class="muted small">${setupText.amountsOptional}</p>
      <div class="stack" id="pays">${Object.entries(SUGGESTED).map(([key, e]) => envelopePay(key, e.name))}</div>
      ${pickMenu('leftoverKey', setupText.restGoesTo, 'spending', setupText.decideLater)}
      ${pickMenu('overflowKey', setupText.fullGoesTo, '', t.envelopeForm.overflowDefault)}`)}
    ${toggle('payouts', h`<label class="field"><span>${setupText.payoutName}</span><input name="payoutName" maxlength="40" autocomplete="off" placeholder="${setupText.payoutHint}"></label>
      ${money('payoutAmount', setupText.payoutAmount)}${dayField('payoutDay', t.payoutForm.day, 1)}
      ${pickMenu('payoutFrom', t.comesFrom, 'bills', '', setupText.payoutHelp)}`)}
    ${toggle('weekly', h`${weekStartField(h`<label class="field"><span>${t.featuresPage.weeksStart}</span><select name="weekStartsOn">${weekdayOptions(0)}</select></label>`)}
      <p class="muted small">${setupText.periodAbout}</p>
      <label class="check"><input type="checkbox" name="reset"><span>${FEATURES.reset[0]}<br><span class="muted small">${FEATURES.reset[1]}</span></span></label>
      <div class="stack" data-when="reset:on">
        <label class="field"><span>${setupText.leftoverTo}</span><select name="resetTo" data-picked data-prefer="ask" data-empty="" data-without="spending" data-extra="leftover"></select></label>
        ${resetFields({ mode: 'all', amountCents: 0 })}
        <p class="muted small">${setupText.leftoverHelp}</p></div>`)}
    <div class="card stack" data-when="payday|weekly:on">${scheduleFields({ frequency: 'weekly' }, today)}</div>
    <div class="stack" style="margin-top:16px">${error}
      <button class="btn main">${restart ? setupText.replace : setupText.continue}</button>${cancel(restart)}</div></form>`;

export const ownSheet = (index) => h`<label class="field"><span>${t.forms.name}</span><input name="name" maxlength="40" autocomplete="off"></label>
  ${colorPicker(COLORS, COLORS[index % COLORS.length])}
  ${money('target', t.envelopeForm.target)}${error}<button class="btn main">${t.addEnvelope}</button>`;

export const firstBackup = (exported) => h`<h1>${backupText.firstTitle}</h1>
  <div class="card stack"><p>${backupText.firstAbout}</p>
    <p class="muted small">${backupText.firstWarning}</p>
    <button class="btn ${exported ? '' : 'main'}" data-act="first-export">${exported ? backupText.saveAgain : t.saveBackup}</button>
    <button class="btn main" data-act="first-finish" ${exported ? '' : h`disabled`}>${backupText.haveFile}</button></div>`;

export const locked = (level) => h`<h1>${lockText.locked}</h1>
  <form class="card stack" data-form="unlock" novalidate>${account('Budget')}${passcodeField('passcode', lockText.passcode, { digits: !level || level === 'short' })}
    <div class="links">${reveal}</div>${error}<button class="btn main" data-unlock>${lockText.unlock}</button></form>`;

/** With no passcode there is nothing to unlock, but only one tab can use the budget at a time. */
export const elsewhere = () => h`<h1>${trouble.elsewhere}</h1>
  <div class="card stack"><p>${trouble.elsewhereWhy}</p>
    <button class="btn main" data-act="open-here">${trouble.useHere}</button></div>`;

/** The saved data could not be opened or updated. It is still there, exactly as it was. */
export const updateFailed = (message, canCopy) => h`<h1>${trouble.safe}</h1>
  <div class="card stack"><p>${message}</p><p><strong>${trouble.nothingChanged}</strong> ${trouble.dontDelete}</p>
    ${canCopy ? h`<button class="btn main" data-act="save-original">${trouble.saveCopy}</button>
      <p class="muted small">${trouble.copyHelp}</p>` : ''}
    <button class="btn" data-act="try-again">${trouble.tryAgain}</button></div>`;
