// Screens shown before the budget opens: first-run setup and the lock screen.

import { h } from './html.js';
import { WEEKDAYS, ordinal } from './dates.js';
import { STARTERS, starterEnvelopes } from './seed.js';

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

export const choose = (restart) => h`<h1>How do you want to start?</h1>
  <ul class="rows">${Object.entries(STARTERS).map(([id, s]) => h`<li><button class="row" data-act="setup-starter" data-id="${id}">
    <span class="grow"><strong class="title">${s.title}</strong><span class="sub">${s.about}</span></span><span aria-hidden="true">›</span></button></li>`)}</ul>
  <p class="muted small" style="margin:12px 0">You can rename, add or archive envelopes any time.</p>${cancel(restart)}`;

const money = (name, label, hint) => h`<label class="field"><span>${label}</span>
  <input name="${name}" inputmode="decimal" autocomplete="off" placeholder="0.00">${hint ? h`<small>${hint}</small>` : ''}</label>`;
export const weekdayOptions = (selected) => WEEKDAYS.map((d, i) => h`<option value="${i}" ${i === selected ? h`selected` : ''}>${d}</option>`);
export const dayField = (name, label, value) => h`<label class="field"><span>${label}</span><select name="${name}">
  ${Array.from({ length: 31 }, (_, i) => h`<option value="${i + 1}" ${i + 1 === value ? h`selected` : ''}>${ordinal(i + 1)}</option>`)}</select></label>`;

// data-when="field:value|value" shows a part of a form only while that field has one of those values.
export function scheduleFields(s, today) {
  const names = { weekly: 'Every week', biweekly: 'Every two weeks', semimonthly: 'Twice a month', monthly: 'Once a month' };
  return h`<label class="field"><span>How often do you get paid?</span><select name="frequency">
      ${Object.entries(names).map(([id, label]) => h`<option value="${id}" ${id === s.frequency ? h`selected` : ''}>${label}</option>`)}</select></label>
    <div data-when="frequency:weekly"><label class="field"><span>On which day?</span><select name="payWeekday">${weekdayOptions(s.weekday ?? 5)}</select></label></div>
    <div data-when="frequency:biweekly"><label class="field"><span>Date of one payday</span><input type="date" name="payAnchor" value="${s.anchor ?? today}">
      <small>Your last one or your next one. The rest are counted from it.</small></label></div>
    <div data-when="frequency:semimonthly|monthly">${dayField('payDay1', 'Payday', s.days?.[0] ?? 1)}</div>
    <div data-when="frequency:semimonthly">${dayField('payDay2', 'Second payday', s.days?.[1] ?? 15)}</div>
    <p class="muted small" data-when="frequency:semimonthly|monthly">In shorter months, a late day moves to the last day.</p>`;
}

export const FEATURES = {
  payday: ['Payday rules', 'Split each paycheck between envelopes automatically.'],
  cushion: ['Money Cushion', 'An envelope for emergencies. With payday rules on, it asks how much to add each time.'],
  payouts: ['Recurring payouts', 'Take a set amount out of an envelope each month, such as rent or a subscription.'],
  weekly: ['Weekly spending', 'See what you spent this week. The count starts over on a day you choose.'],
};

const toggle = (id, on, details) => h`<div class="card"><label class="check"><input type="checkbox" name="${id}" ${on ? h`checked` : ''}>
    <span><strong>${FEATURES[id][0]}</strong><br><span class="muted small">${FEATURES[id][1]}</span></span></label>
  ${details ? h`<div class="stack" style="margin-top:12px" data-when="${id}:on">${details}</div>` : ''}</div>`;

export function setup(starter, restart, today) {
  const on = STARTERS[starter].features;
  const envelopes = starterEnvelopes(starter);
  const full = starter === 'full';
  return h`<h1>What do you want to use?</h1>
    <form data-form="setup" novalidate>
      <p class="muted" style="margin-bottom:14px">Turn on only what you need. You can change all of this later in Settings. Your answers stay on this device, encrypted.</p>
      ${toggle('payday', on.includes('payday'), h`${scheduleFields({ frequency: 'weekly' }, today)}
        ${envelopes.length ? money('savings', 'Savings, each payday') : ''}
        ${full ? h`${money('pool', 'Rent Pool, each payday')}${money('poolTarget', 'Rent Pool target', 'When the pool is full, extra goes to Business Money.')}` : ''}
        ${envelopes.length ? '' : h`<p class="muted small">After you add envelopes, open each one in Settings to choose what it gets.</p>`}`)}
      ${toggle('cushion', on.includes('cushion'))}
      ${toggle('payouts', on.includes('payouts'), envelopes.length ? h`
        <label class="field"><span>What is it for?</span><input name="payoutName" maxlength="40" autocomplete="off" placeholder="Name" value="${full ? 'Rent' : ''}"></label>
        ${money('payoutAmount', 'Amount each month')}${dayField('payoutDay', 'Day of the month', 1)}
        <label class="field"><span>Comes out of</span><select name="payoutFrom">
          ${envelopes.map((e) => h`<option value="${e.id}" ${e.id === 'env-pool' ? h`selected` : ''}>${e.name}</option>`)}</select>
          <small>${full ? '' : 'Leave the name blank to skip this. '}You can add more payouts in Settings.</small></label>`
        : h`<p class="muted small">Add an envelope first, then add payouts in Settings.</p>`)}
      ${toggle('weekly', on.includes('weekly'), h`<label class="field"><span>Weeks start on</span><select name="weekStartsOn">${weekdayOptions(0)}</select></label>`)}
      <div class="stack" style="margin-top:16px">${error}
        <button class="btn main">${restart ? 'Replace my budget' : 'Continue'}</button>
        <button type="button" class="btn" data-act="setup-back">Back</button>${cancel(restart)}</div></form>`;
}

export const firstBackup = (exported) => h`<h1>Save a backup first</h1>
  <div class="card stack"><p>Encryption turns on after you save an encrypted backup file. Keep it somewhere other than this phone, such as your computer.</p>
    <p class="muted small">The file opens only with your passcode.</p>
    <button class="btn ${exported ? '' : 'main'}" data-act="first-export">${exported ? 'Save the file again' : 'Save encrypted backup'}</button>
    <button class="btn main" data-act="first-finish" ${exported ? '' : h`disabled`}>I have the file. Turn on encryption</button></div>`;

export const locked = () => h`<h1>Budget is locked</h1>
  <form class="card stack" data-form="unlock" novalidate>${passcodeField('passcode', 'Passcode')}
    ${error}<button class="btn main" data-unlock>Unlock</button></form>`;
