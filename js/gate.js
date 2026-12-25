// Screens shown before the budget opens: first-run setup and the lock screen.

import { h } from './html.js';
import { WEEKDAYS } from './dates.js';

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

export const choose = () => h`<h1>How do you want to start?</h1>
  <div class="stack"><button class="btn main" data-act="first-setup">Enter my own numbers</button>
    <button class="btn" data-act="first-sample">Look around with sample data</button>
    <p class="muted small">You can switch from sample data to your own numbers later in Settings.</p></div>`;

const money = (name, label, hint) => h`<label class="field"><span>${label}</span>
  <input name="${name}" inputmode="decimal" autocomplete="off" placeholder="0.00">${hint ? h`<small>${hint}</small>` : ''}</label>`;

export const setupFields = () => h`
  <p class="muted">These stay on this device, encrypted. Leave anything blank to set it up later in Settings.</p>
  <label class="field"><span>Which day do you get paid?</span><select name="paydayWeekday">
    ${WEEKDAYS.map((d, i) => h`<option value="${i}" ${i === 5 ? h`selected` : ''}>${d}</option>`)}</select></label>
  ${money('savings', 'Savings, each payday')}
  ${money('rent', 'Rent Pool, each payday')}
  ${money('rentTarget', 'Rent Pool target', 'When the pool is full, extra goes to Business Money.')}
  <label class="field"><span>Name of the monthly rent payout</span><input name="payoutName" maxlength="40" autocomplete="off" placeholder="Rent"></label>
  ${money('payout', 'Rent taken out on the 1st of each month')}`;

export const setup = () => h`<h1>Your numbers</h1>
  <form class="card stack" data-form="first-setup" novalidate>${setupFields()}${error}<button class="btn main">Continue</button></form>`;

export const firstBackup = (exported) => h`<h1>Save a backup first</h1>
  <div class="card stack"><p>Encryption turns on after you save an encrypted backup file. Keep it somewhere other than this phone, such as your computer.</p>
    <p class="muted small">The file opens only with your passcode.</p>
    <button class="btn ${exported ? '' : 'main'}" data-act="first-export">${exported ? 'Save the file again' : 'Save encrypted backup'}</button>
    <button class="btn main" data-act="first-finish" ${exported ? '' : h`disabled`}>I have the file. Turn on encryption</button></div>`;

export const locked = () => h`<h1>Budget is locked</h1>
  <form class="card stack" data-form="unlock" novalidate>${passcodeField('passcode', 'Passcode')}
    ${error}<button class="btn main" data-unlock>Unlock</button></form>`;
