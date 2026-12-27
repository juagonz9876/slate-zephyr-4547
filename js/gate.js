// Screens shown before the budget opens: first-run setup and the lock screen.

import { t } from './text.js';
import { h } from './html.js';
import { toInput } from './money.js';
import { WEEKDAYS, ordinal } from './dates.js';
import { COLORS, PRESETS, SUGGESTED } from './seed.js';

const error = h`<p class="error" role="alert"></p>`;

/** Lets a password manager tell the app's passcode and the backup password apart. There is no real user name. */
const account = (name) => h`<input class="offscreen" type="text" name="username" value="${name}" autocomplete="username" readonly tabindex="-1" aria-hidden="true">`;

export const passcodeField = (name, label, { hint = '', auto = 'current-password', digits = false } = {}) => h`<div class="field"><label><span>${label}</span>
  <input type="password" name="${name}" data-secret inputmode="${digits ? 'numeric' : 'text'}" autocomplete="${auto}" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="128"></label>
  ${hint ? h`<small>${hint}</small>` : ''}</div>`;
const reveal = h`<button type="button" class="link" data-act="reveal" aria-pressed="false">Show</button>`;
const suggest = h`<button type="button" class="link" data-act="suggest">Suggest a passphrase</button>`;

const newFields = (label) => h`${passcodeField('passcode', label, { auto: 'new-password' })}${passcodeField('again', 'Type it again', { auto: 'new-password' })}`;

export const LEVELS = {
  strong: ['Strong passcode', 'At least 6 letters, numbers, symbols or spaces. This protects you best if someone copies the data off your phone.'],
  short: ['Short passcode', '4 to 6 digits. This keeps people out of the app, but someone skilled who copied the data off your phone could try every number.'],
  none: ['No passcode', 'Anyone who can open your phone can open your budget, because only the phone’s own lock protects the saved data.'],
};

const DURATION = { 5: '5 minutes', 60: '1 hour', 1440: '1 day' };
export const lockAfterLabel = (value) => ({ now: 'Right away', old: 'After 2 minutes, and every time it opens' }[value] ?? DURATION[value]);
/** What each choice means for safety, in plain words. */
export const lockAfterMeaning = (value) => ({
  now: 'It locks when you leave the app, or after 2 minutes without a tap. Nothing that opens your data stays on the phone.',
  old: 'This is how the app worked before. Nothing that opens your data stays on the phone after you close it.',
}[value] ?? `For ${DURATION[value]} after your last tap, the app opens without the passcode, even if you closed it. To do that, the key to your data stays saved on this phone, so anyone who picks up your unlocked phone in that time can open your budget. After that the app refuses the key, and erases it the next time it opens.`);

export const lockAfterField = (selected, attributes) => h`<label class="field"><span>Lock again after</span><select ${attributes}>
  ${['now', ...(selected === 'old' ? ['old'] : []), 5, 60, 1440].map((v) => h`<option value="${v}" ${v === selected ? h`selected` : ''}>${lockAfterLabel(v)}</option>`)}</select>
  <small data-meaning>${lockAfterMeaning(selected)}</small></label>`;

/** Choosing a security level and its passcode. `first` adds the choices that are only asked once, `current` the field for the old passcode. */
export const lockFields = (level, first, current = '') => h`${account('Budget')}${current}
  <fieldset class="stack"><legend>How should the app lock?</legend>
    ${Object.entries(LEVELS).map(([id, [name, about]]) => h`<label class="check choice"><input type="radio" name="level" value="${id}" ${id === level ? h`checked` : ''}>
      <span><strong>${name}</strong><br><span class="muted small">${about}</span></span></label>`)}</fieldset>
  <div class="stack" data-when="level:strong|short">
    ${newFields('New passcode')}
    <div class="links">${reveal}<span data-when="level:strong">${suggest}</span></div>
    ${first ? lockAfterField(5, h`name="lockAfter"`) : ''}
    <div class="notice alert" style="margin-bottom:0"><strong>A forgotten passcode can’t be recovered.</strong>
      There is no reset. Without it, the data on this phone can’t be opened.</div>
    <label class="check"><input type="checkbox" name="understood"> I understand</label></div>`;

export const backupPasswordFields = h`${account('Budget backup')}
  <p>Backup files leave your phone, so they need a stronger password than the app does. You’ll only type it here and when you restore.</p>
  ${newFields('Backup password')}<div class="links">${reveal}${suggest}</div>
  <p class="muted small">At least 6 letters, numbers, symbols or spaces. Longer is safer. Write it down somewhere safe: without it, a backup can’t be opened.</p>`;

export const currentPasscode = (level) => passcodeField('current', 'Current passcode', { digits: !level || level === 'short' });
export const backupLogin = (level) => h`${account(level === 'backup' ? 'Budget backup' : 'Budget')}
  ${passcodeField('passcode', level === 'backup' ? 'Backup password' : 'Passcode for this backup', { hint: 'The one you had when you made it.', digits: !level || level === 'short' })}
  <div class="links">${reveal}</div>`;

export const blocked = () => h`<h1>This address isn’t secure</h1>
  <p>Encryption only works on an https address, so the app won’t open here. Nothing was saved.</p>`;

export const welcome = (restored = false) => h`<h1>${restored ? 'Your backup is open' : 'Choose your lock'}</h1>
  <form class="card stack" data-form="first-passcode" novalidate>
    <p>${restored ? 'Now choose how to lock the app on this device.' : 'Your budget stays on this device. You can change this later in Settings.'}</p>
    ${lockFields('strong', !restored)}
    ${error}<button class="btn main">Continue</button></form>
  ${restored ? '' : h`<h2>Already have a backup?</h2>
  <label class="btn" style="position:relative">Restore from a file
    <input type="file" data-restore accept=".json,application/json" style="position:absolute;inset:0;opacity:0;width:100%"></label>`}`;

const cancel = (restart) => (restart ? h`<button type="button" class="btn" data-act="setup-cancel">Keep my current budget</button>` : '');

const money = (name, label, hint) => h`<label class="field"><span>${label}</span>
  <input name="${name}" inputmode="decimal" autocomplete="off" placeholder="0.00">${hint ? h`<small>${hint}</small>` : ''}</label>`;
export const weekdayOptions = (selected) => WEEKDAYS.map((d, i) => h`<option value="${i}" ${i === selected ? h`selected` : ''}>${d}</option>`);
export const dayField = (name, label, value) => h`<label class="field"><span>${label}</span><select name="${name}">
  ${Array.from({ length: 31 }, (_, i) => h`<option value="${i + 1}" ${i + 1 === value ? h`selected` : ''}>${ordinal(i + 1)}</option>`)}</select></label>`;

// data-when="field:value|value" shows a part of a form only while that field has one of those values.
// data-when="a|b:on" shows it while any of those fields does.
// `paid` is false when payday rules are off: then the schedule only sets how long a budget period is.
export function scheduleFields(s, today, paid = true) {
  const names = { weekly: 'Every week', biweekly: 'Every two weeks', semimonthly: 'Twice a month', monthly: 'Once a month' };
  return h`<label class="field"><span>${paid ? 'How often do you get paid?' : 'How often does your budget start over?'}</span><select name="frequency">
      ${Object.entries(names).map(([id, label]) => h`<option value="${id}" ${id === s.frequency ? h`selected` : ''}>${label}</option>`)}</select></label>
    <div ${paid ? h`data-when="frequency:weekly"` : h`hidden`}><label class="field"><span>On which day?</span><select name="payWeekday">${weekdayOptions(s.weekday ?? 5)}</select></label></div>
    <div data-when="frequency:biweekly"><label class="field"><span>${paid ? 'Date of one payday' : 'A date in the first week'}</span><input type="date" name="payAnchor" value="${s.anchor ?? today}">
      <small>${paid ? 'Your last one or your next one. The rest are counted from it.' : 'The two weeks are counted from the week with this date.'}</small></label></div>
    <div data-when="frequency:semimonthly|monthly">${dayField('payDay1', paid ? 'Payday' : 'Starts on', s.days?.[0] ?? 1)}</div>
    <div data-when="frequency:semimonthly">${dayField('payDay2', paid ? 'Second payday' : 'And again on', s.days?.[1] ?? 15)}</div>
    <p class="muted small" data-when="frequency:semimonthly|monthly">In shorter months, a late day moves to the last day.</p>`;
}

export const FEATURES = {
  payday: ['Payday rules', 'Split each paycheck between envelopes automatically.'],
  cushion: ['Money Cushion', 'An envelope for emergencies. With payday rules on, it asks how much to add each time.'],
  payouts: ['Recurring payouts', 'Take a set amount out of an envelope each month, such as rent or a subscription.'],
  weekly: ['Budget periods', 'See what you spent this week, two weeks or month. The count starts over each period.'],
  reset: ['Leftover money', 'When a budget period ends, offers to move unspent money to an envelope you choose. It always asks first.'],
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

export const LEFTOVER_CHOICES = { ask: 'Ask me each time', leave: 'Leave it where it is' };

export const resetFields = (reset) => h`
  <label class="field"><span>How much should it offer to move?</span><select name="resetMode">
    <option value="all">Everything left over</option><option value="fixed" ${reset.mode === 'fixed' ? h`selected` : ''}>A set amount</option></select></label>
  <label class="field" data-when="resetMode:fixed"><span>Up to</span>
    <input name="resetAmount" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${reset.amountCents ? toInput(reset.amountCents) : ''}"></label>
  <p class="muted small">If your periods are weekly or every two weeks, start your week on payday, so a new paycheck isn’t counted as leftover.</p>`;

/** One tickable envelope. `key` is a suggested one's name, or own0, own1... for the person's own. */
export const envelopeTick = (key, { name, icon, color }, on) => h`<li><label class="row"><input type="checkbox" class="tick" name="has-${key}" value="${key}" data-envelope="${name}" ${on ? h`checked` : ''}>
  <span class="icon" style="--c:${color}" aria-hidden="true">${icon}</span><span class="grow">${name}</span></label></li>`;

export const envelopePay = (key, name) => (key === 'cushion'
  ? h`<p class="muted small" data-pay="${key}">${name} asks how much to add each payday.</p>`
  : h`<div class="pair" data-pay="${key}">${money(`pay-${key}`, `${name}, each payday`)}${money(`stop-${key}`, 'Stop when it has')}</div>`);

/** Options for "which envelope" menus, limited to the ones ticked. */
export const pickedOptions = (picked, selected, empty, extra = {}) => h`${Object.entries(extra).map(([id, label]) => h`<option value="${id}" ${id === selected ? h`selected` : ''}>${label}</option>`)}${empty ? h`<option value="">${empty}</option>` : ''}
  ${picked.map(({ key, name }) => h`<option value="${key}" ${key === selected ? h`selected` : ''}>${name}</option>`)}`;

const weekStartField = (body) => h`<div data-when="frequency:weekly|biweekly">${body}</div>`;

const pickMenu = (name, label, prefer, empty, hint) => h`<label class="field"><span>${label}</span>
  <select name="${name}" data-picked data-prefer="${prefer}" data-empty="${empty}"></select>${hint ? h`<small>${hint}</small>` : ''}</label>`;

export const colorPicker = (colors, selected) => h`<fieldset><legend>Color</legend><div class="picker">
  ${[...new Set([...colors, selected])].map((c) => h`<label><input type="radio" name="color" value="${c}" aria-label="Color ${c}" ${c === selected ? h`checked` : ''}>
    <span class="swatch" style="--c:${c}"></span></label>`)}</div></fieldset>`;

export const setup = (restart, today) => h`<h1>Pick your envelopes</h1>
  <form data-form="setup" novalidate>
    <p class="muted">Tick what you want and leave the rest. You can change everything later in Settings. Your answers stay on this device, encrypted.</p>
    <h2>Quick start</h2>
    <div class="presets">${Object.entries(PRESETS).map(([id, p]) => h`<button type="button" class="btn" data-act="preset" data-id="${id}" aria-pressed="false">${p.title}</button>`)}</div>
    <h2>Envelopes</h2>
    <ul class="rows" id="ticks">${Object.entries(SUGGESTED).map(([key, e]) => envelopeTick(key, e, false))}</ul>
    <button type="button" class="btn" style="margin-top:12px" data-act="add-own">Add my own</button>
    <h2>Extras</h2>
    ${toggle('payday', h`<p class="muted small">Amounts are optional. Leave one blank to add nothing on payday.</p>
      <div class="stack" id="pays">${Object.entries(SUGGESTED).map(([key, e]) => envelopePay(key, e.name))}</div>
      ${pickMenu('leftoverKey', 'Whatever is left goes to', 'spending', 'Decide later')}
      ${pickMenu('overflowKey', 'When an envelope is full, extra goes to', '', 'Whatever gets the leftovers')}`)}
    ${toggle('payouts', h`<label class="field"><span>What is it for?</span><input name="payoutName" maxlength="40" autocomplete="off" placeholder="Name"></label>
      ${money('payoutAmount', 'Amount each month')}${dayField('payoutDay', 'Day of the month', 1)}
      ${pickMenu('payoutFrom', 'Comes out of', 'bills', '', 'Leave the name blank to skip this. You can add more payouts in Settings.')}`)}
    ${toggle('weekly', h`${weekStartField(h`<label class="field"><span>Weeks start on</span><select name="weekStartsOn">${weekdayOptions(0)}</select></label>`)}
      <p class="muted small">A budget period is as long as the time between your paydays.</p>
      <label class="check"><input type="checkbox" name="reset"><span>${FEATURES.reset[0]}<br><span class="muted small">${FEATURES.reset[1]}</span></span></label>
      <div class="stack" data-when="reset:on">
        <label class="field"><span>Where should leftover Spending Power go?</span><select name="resetTo" data-picked data-prefer="ask" data-empty="" data-without="spending" data-extra="leftover"></select></label>
        ${resetFields({ mode: 'all', amountCents: 0 })}
        <p class="muted small">Without a Spending Power envelope there is nothing to move, so your money stays where it is.</p></div>`)}
    <div class="card stack" data-when="payday|weekly:on">${scheduleFields({ frequency: 'weekly' }, today)}</div>
    <div class="stack" style="margin-top:16px">${error}
      <button class="btn main">${restart ? 'Replace my budget' : 'Continue'}</button>${cancel(restart)}</div></form>`;

export const ownSheet = (index) => h`<label class="field"><span>Name</span><input name="name" maxlength="40" autocomplete="off"></label>
  ${colorPicker(COLORS, COLORS[index % COLORS.length])}
  ${money('target', 'Target (optional)')}${error}<button class="btn main">Add envelope</button>`;

export const firstBackup = (exported) => h`<h1>Save a backup first</h1>
  <div class="card stack"><p>Encryption turns on after you save an encrypted backup file. Keep it somewhere other than this phone, such as your computer.</p>
    <p class="muted small">The file opens only with your passcode. Without the passcode, nobody can open it, including you.</p>
    <button class="btn ${exported ? '' : 'main'}" data-act="first-export">${exported ? 'Save the file again' : 'Save encrypted backup'}</button>
    <button class="btn main" data-act="first-finish" ${exported ? '' : h`disabled`}>I have the file. Turn on encryption</button></div>`;

export const locked = (level) => h`<h1>Budget is locked</h1>
  <form class="card stack" data-form="unlock" novalidate>${account('Budget')}${passcodeField('passcode', 'Passcode', { digits: !level || level === 'short' })}
    <div class="links">${reveal}</div>${error}<button class="btn main" data-unlock>Unlock</button></form>`;

/** With no passcode there is nothing to unlock, but only one tab can use the budget at a time. */
export const elsewhere = () => h`<h1>Budget is open in another tab</h1>
  <div class="card stack"><p>Only one tab can be used at a time, so nothing gets overwritten.</p>
    <button class="btn main" data-act="open-here">Use it here</button></div>`;

/** The saved data could not be opened or updated. It is still there, exactly as it was. */
export const updateFailed = (message, canCopy) => h`<h1>Your data is safe, but it could not be opened</h1>
  <div class="card stack"><p>${message}</p><p><strong>Nothing was changed or deleted.</strong> Please don’t delete the app or clear its data, because that would erase your budget.</p>
    ${canCopy ? h`<button class="btn main" data-act="save-original">Save a copy of the encrypted data</button>
      <p class="muted small">The copy opens with your passcode once the app is fixed.</p>` : ''}
    <button class="btn" data-act="try-again">Try again</button></div>`;
