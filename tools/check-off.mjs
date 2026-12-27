// Proves that nothing changes while "Protected envelopes" is off, also when envelopes still have their mark. Run it before an upload: node tools/check-off.mjs
// It makes the same taps in 1.15.0 and in this folder, in a real browser, and compares every screen, question, tap count and the saved data.
// The same for 1.17.0: once with its saved data, and once on every page with every optional feature off.
// A third run with the switch on shows how many taps the warning adds.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addPurchase, deposit, openSaved, saveQuickAdd } from '../js/engine.js';
import { newBudget } from '../js/seed.js';
import { TEXT } from '../js/text.js';
import { openBrowser, serve } from './browser.mjs';
import { releases } from './releases.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const { commit, state, passcode } = releases.find((r) => r.version === '1.15.0');
state.settings.reset.handledWeek = '2026-12-04'; // so there is leftover money to move
function unpack(version) {
  const folder = mkdtempSync(join(tmpdir(), 'budget-off-'));
  process.once('exit', () => rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  execFileSync('tar', ['-xf', '-'], { cwd: folder, input: execFileSync('git', ['-C', root, '-c', 'core.autocrlf=false', 'archive', '--format=tar', version], { maxBuffer: 1e8 }), maxBuffer: 1e8 });
  return folder;
}
const old = unpack(commit);

const marked = (on) => {
  const s = openSaved(JSON.stringify(state));
  s.envelopes.forEach((e) => { e.protected = true; });
  s.settings.features.protect = on;
  return s;
};

const TOOLS = `const log=[],taps={};let step='';
  const settle=async()=>{await w(120);await until(()=>!q('#sheet form')?.dataset.busy);await w(120)};
  const see=()=>log.push([step,q('#sheet').open?q('#sheet').innerText:'',q('#toast').textContent,q('#main').innerText]);
  const tap=async(s)=>{const el=typeof s==='function'?s():q(s);if(!el)throw new Error(step+': nothing to tap at '+s);taps[step]=(taps[step]??0)+1;el.click();await settle();see()};
  const yes='#sheet form button.main,#sheet form button.danger',asks=()=>q('#sheet').open&&q('#sheet .pair [data-act=close]');
  const save=async()=>{await tap(yes);while(asks())await tap(yes);if(q('#sheet').open)throw new Error(step+': '+q('#sheet').innerText)};
  const start=async(name)=>{step=name;await go('home')};
  const newest=()=>[...document.querySelectorAll('#main [data-act=entry]')].find(e=>/Coffee/.test(e.innerText)),note='Made up';
`;
const END = `
  const V=await import('/js/vault.js');const {text}=await V.openWithPasscode(await get('vault'),'${passcode}');
  return {log,taps,text};`;
const STEPS = `${TOOLS}
  await start('purchase');await tap('[data-act=purchase]');fill('#sheet',{amount:'12.00',note,envelopeId:'env-business'});await save();
  step='undo a purchase';await tap('#toast [data-act=undo]');
  await start('quick-add');await tap('[data-act=quick]');
  while(asks())await tap(yes);
  const open=async(name,id)=>{await start(name);await tap('[data-to="envelope/'+id+'"]')};
  await open('edit to a higher amount','env-spending');await tap(newest);fill('#sheet',{amount:'9.00'});await save();
  await open('edit to a lower amount','env-spending');await tap(newest);fill('#sheet',{amount:'5.00'});await save();
  await open('delete','env-spending');await tap(newest);await tap('#sheet [data-act=void]');await save();
  step='undo a delete';await tap('#toast [data-act=undo]');
  await open('delete again','env-spending');await tap(newest);await tap('#sheet [data-act=void]');await save();
  await open('bring back','env-spending');await tap(newest);await tap('#sheet [data-act=bring-back]');while(asks())await tap(yes);
  await open('take money out','env-business');await tap('[data-act=move][data-dir=out]');fill('#sheet',{amount:'10.00',note});await save();
  await open('add money','env-business');await tap('[data-act=move][data-dir=in]');fill('#sheet',{amount:'3.00',note});await save();
  await open('move money','env-business');await tap('[data-act=transfer]');fill('#sheet',{amount:'20.00',note,fromId:'env-business',toId:'env-savings'});await save();
  await open('lend','env-savings');await tap('[data-act=lend]');fill('#sheet',{amount:'8.00',note,personId:'new',newName:'Lee'});await save();
  await start('pay a debt');await tap('[data-to="i-owe"]');await tap('[data-act=debt-pay]');fill('#sheet',{amount:'5.00',envelopeId:'env-savings'});await save();
  await start('pay on a plan');await tap('[data-to="plans"]');await tap('[data-act=plan-pay]');fill('#sheet',{amount:'5.00',envelopeId:'env-savings'});await save();
  await start('below zero');await tap('[data-act=purchase]');fill('#sheet',{amount:'5000.00',note,envelopeId:'env-business'});await save();
  await start('leftover money');await tap('[data-act=leftover]');fill('#sheet',{amount:'1.00'});await save();${END}`;

// Every page and the everyday taps, for a budget with no optional features.
const TOUR = `${TOOLS}
  for(const p of ['home','envelope/env-savings','envelope/env-food','spending','history','settings','settings/envelopes','settings/features','settings/security','settings/start-over','appearance']){step='page '+p;await go(p);see()}
  await start('purchase');await tap('[data-act=purchase]');fill('#sheet',{amount:'12.00',note,envelopeId:'env-spending'});await save();
  step='undo';await tap('#toast [data-act=undo]');
  await start('quick-add');await tap('[data-act=quick]');while(asks())await tap(yes);
  const open=async(name,id)=>{await start(name);await tap('[data-to="envelope/'+id+'"]')};
  await open('edit','env-food');await tap(newest);fill('#sheet',{amount:'9.00'});await save();
  await open('delete','env-food');await tap(newest);await tap('#sheet [data-act=void]');await save();
  await open('add money','env-savings');await tap('[data-act=move][data-dir=in]');fill('#sheet',{amount:'3.00',note});await save();
  await open('take money out','env-savings');await tap('[data-act=move][data-dir=out]');fill('#sheet',{amount:'10.00',note});await save();
  await open('move money','env-savings');await tap('[data-act=transfer]');fill('#sheet',{amount:'20.00',note,fromId:'env-savings',toId:'env-food'});await save();
  await start('below zero');await tap('[data-act=purchase]');fill('#sheet',{amount:'5000.00',note,envelopeId:'env-food'});await save();${END}`;

function plainBudget() {
  const day = { date: '2026-12-10', today: '2026-12-10' };
  const s = newBudget(day.today, { envelopes: ['savings', 'spending', 'food'].map((key) => ({ key })) });
  for (const id of ['env-savings', 'env-spending', 'env-food']) deposit(s, { ...day, envelopeId: id, amountCents: 10000, note: 'Start' });
  addPurchase(s, { ...day, envelopeId: 'env-food', amountCents: 700, note: 'Lunch', categoryId: 'cat-food' });
  saveQuickAdd(s, null, { name: 'Coffee', amountCents: 450, envelopeId: 'env-food', categoryId: 'cat-food', note: '' });
  if (Object.values(s.settings.features).some(Boolean)) throw new Error('an optional feature is on');
  return s;
}

async function run(folder, data, port, steps = STEPS) {
  const server = await serve(folder, port);
  const page = await openBrowser(`http://localhost:${port}/`);
  try {
    await page.load();
    await page.run(`const V=await import('/js/vault.js');await put('vault',await V.seal(${JSON.stringify(JSON.stringify(data))},await V.createKey('${passcode}')))`);
    await page.load();
    await page.run(`await until(()=>q('[data-unlock]')&&!q('[data-unlock]').disabled);q('#main [name=passcode]').value='${passcode}';await submit('#main form');await until(()=>q('#tabs button'));await w(400);if(q('#sheet').open)q('#sheet [data-act=close]').click();await w(100)`);
    const result = await page.run(steps);
    if (page.errors.length) throw new Error(page.errors.join('\n'));
    return result;
  } finally { await page.close(); await server.stop(); }
}

/** Ids and times are different in every run, so each becomes its place in the order they appear. What the update adds is left out. */
function plain(text) {
  const s = JSON.parse(text);
  delete s.schemaVersion;
  delete s.settings.features.protect;
  s.envelopes.forEach((e) => { delete e.protected; });
  const seen = new Map();
  return JSON.stringify(s).replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'time').replace(/\b[a-z]+-[a-z0-9]{8}-[a-z0-9]{7,}\b/g, (id) => { if (!seen.has(id)) seen.set(id, `id${seen.size}`); return seen.get(id); });
}

const [before, off, on] = await Promise.all([run(old, state, 8130), run(root, marked(false), 8131), run(root, marked(true), 8132)]);
let failed = 0;
const ok = (name, good) => { console.log(good ? 'ok  ' : 'FAIL', name); if (!good) failed += 1; };
const different = before.log.findIndex((x, i) => JSON.stringify(x) !== JSON.stringify(off.log[i]));
ok('off: every screen, question and message is the same as in 1.15.0', different < 0 && before.log.length === off.log.length);
if (different >= 0) console.log(before.log[different], off.log[different]);
ok('off: the same number of taps', JSON.stringify(before.taps) === JSON.stringify(off.taps));
ok('off: the saved data is the same', plain(before.text) === plain(off.text));
ok('off: every mark is kept', JSON.parse(off.text).envelopes.every((e) => e.protected === true));
ok('on: after "Save anyway" the saved data is the same too', plain(before.text) === plain(on.text));
const warned = (step) => on.log.some(([s, sheet]) => s === step && /is protected/.test(sheet));
const never = ['undo a purchase', 'edit to a lower amount', 'delete', 'undo a delete', 'delete again', 'add money'];
for (const step of Object.keys(on.taps)) ok(`on: ${step} ${never.includes(step) ? 'does not warn' : 'warns'}`, warned(step) === !never.includes(step));

const last = releases.find((r) => r.version === '1.17.0');
last.state.settings.reset.handledWeek = '2026-12-04';
const older = unpack(last.commit);
const alone = plainBudget();
const pairs = await Promise.all([[last.state, STEPS], [alone, TOUR]].flatMap(([data, steps], i) => [run(older, data, 8133 + i * 2, steps), run(root, data, 8134 + i * 2, steps)]));
// Settings has one new row, for Help. Everything else on it has to be the same.
const helpRow = new RegExp(`${TEXT.en.help.title}\\\\n${TEXT.en.help.about}(\\\\n)+›(\\\\n)+`);
const noVersion = (log) => JSON.stringify(log).replace(/Version \d+\.\d+\.\d+/g, 'Version').replace(helpRow, '');
for (const [name, a, b] of [['1.17.0, saved data', pairs[0], pairs[1]], ['1.17.0, every optional feature off', pairs[2], pairs[3]]]) {
  const at = a.log.findIndex((x, i) => noVersion(x) !== noVersion(b.log[i] ?? null));
  ok(`${name}: all ${a.log.length} screens, questions and messages are the same, except the version number and the Help row in Settings`, at < 0 && a.log.length === b.log.length);
  if (at >= 0) console.log(a.log[at], b.log[at]);
  ok(`${name}: the same number of taps`, JSON.stringify(a.taps) === JSON.stringify(b.taps));
  ok(`${name}: the saved data is the same`, plain(a.text) === plain(b.text));
}
console.table(Object.fromEntries(Object.keys(on.taps).map((k) => [k, { '1.15.0': before.taps[k], off: off.taps[k], on: on.taps[k] }])));
console.log(failed ? `${failed} failed` : 'All good');
process.exitCode = failed ? 1 : 0;
