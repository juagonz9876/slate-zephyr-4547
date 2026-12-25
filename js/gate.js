// Screens shown before the budget opens: first-run setup and the lock screen.

import { h } from './html.js';
import { toInput } from './money.js';
import { WEEKDAYS, ordinal } from './dates.js';
import { COLORS, PRESETS, SUGGESTED } from './seed.js';

const error = h`<p class="error" role="alert"></p>`;

export const passcodeField = (name, label, hint = '') => h`<label class="field"><span>${label}</span>
  <input type="password" name="${name}" inputmode="numeric" autocomplete="off" maxlength="64">${hint ? h`<small>${hint}</small>` : ''}</label>`;

export const newPasscodeFields = h`
  ${passcodeField('passcode', 'New passcode', 'At least 6 digits. 12 or more is far harder to crack if someone copies your data.')}
  ${passcodeField('again', 'Type it again')}`;

export const blocked = () => h`<h1>This address isn’t secure</h1>
  <p>Encryption only works on an https address, so the app won’t open here. Nothing was saved.</p>`;

export const welcome = () => h`<h1>Create your passcode</h1>
  <form class="card stack" data-form="first-passcode" novalidate>
    <p>Your passcode locks the app and encrypts everything in it.</p>
    ${newPasscodeFields}
    <div class="notice alert" style="margin-bottom:0"><strong>A forgotten passcode can’t be recovered.</strong>
      There is no reset. Without it, your data and your backups can never be opened.</div>
    <label class="check"><input type="checkbox" name="understood"> I understand</label>
    ${error}<button class="btn main">Continue</button></form>
  <h2>Already have a backup?</h2>
  <label class="btn" style="position:relative">Restore from a file
    <input type="file" data-restore accept=".json,application/json" style="position:absolute;inset:0;opacity:0;width:100%"></label>`;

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
    <p class="muted small">The file opens only with your passcode.</p>
    <button class="btn ${exported ? '' : 'main'}" data-act="first-export">${exported ? 'Save the file again' : 'Save encrypted backup'}</button>
    <button class="btn main" data-act="first-finish" ${exported ? '' : h`disabled`}>I have the file. Turn on encryption</button></div>`;

export const locked = () => h`<h1>Budget is locked</h1>
  <form class="card stack" data-form="unlock" novalidate>${passcodeField('passcode', 'Passcode')}
    ${error}<button class="btn main" data-unlock>Unlock</button></form>`;
