// Proves that nothing changes while "Protected envelopes" and "Add or take out money" are off, also when envelopes still have their mark. Run it before an upload: node tools/check-off.mjs
// It makes the same taps in 1.15.0 and in this folder, in a real browser, and compares every screen, question, tap count and the saved data.
// The same for 1.18.0, also comparing the HTML: with its saved data, on every page with every optional feature on, and on every page with all of them off.
// A third run with the switch on shows how many taps the warning adds.
// Since 1.20.0 it also compares everything with 1.19.0: every form, message and question, the first setup and the lock screens. Those have to be the same in every word.
// Each part can run on its own, and at the same time as the others: node tools/check-off.mjs 1.15.0 (or 1.18.0, 1.19.0, 1.19.0-forms, 1.19.0-settings or 1.19.0-setup)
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

const PARTS = ['1.15.0', '1.18.0', '1.19.0', '1.19.0-forms', '1.19.0-settings', '1.19.0-setup'];
const only = process.argv[2];
if (only && !PARTS.includes(only)) throw new Error(`Choose one of ${PARTS.join(', ')}`);
const wanted = (part) => !only || only === part;
const port = 8130 + 10 * (PARTS.indexOf(only) + 1); // so parts can run side by side

const root = fileURLToPath(new URL('../', import.meta.url));
const { commit, state, passcode } = releases.find((r) => r.version === '1.15.0');
state.settings.reset.handledWeek = '2026-12-04'; // so there is leftover money to move
function unpack(version) {
  const folder = mkdtempSync(join(tmpdir(), 'budget-off-'));
  process.once('exit', () => rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  execFileSync('tar', ['-xf', '-'], { cwd: folder, input: execFileSync('git', ['-C', root, '-c', 'core.autocrlf=false', 'archive', '--format=tar', version], { maxBuffer: 1e8 }), maxBuffer: 1e8 });
  return folder;
}

const marked = (on) => {
  const s = openSaved(JSON.stringify(state));
  s.envelopes.forEach((e) => { e.protected = true; });
  s.settings.features.protect = on;
  return s;
};

const TOOLS = `const log=[],html=[],taps={};let step='';
  const settle=async()=>{await w(120);await until(()=>!q('#sheet form')?.dataset.busy);await w(120)};
  const see=()=>{log.push([step,q('#sheet').open?q('#sheet').innerText:'',q('#toast').textContent,q('#main').innerText]);html.push([step,q('#sheet').innerHTML,q('#main').innerHTML,q('#tabs').innerHTML])};
  const tap=async(s)=>{const el=typeof s==='function'?s():q(s);if(!el)throw new Error(step+': nothing to tap at '+s);taps[step]=(taps[step]??0)+1;const n=said;el.click();await settle();
    if(s===yes||/act=(undo|quick|bring-back)\\]/.test(s))await until(()=>said>n||asks()||s===yes&&q('#sheet').open);see()};
  const yes='#sheet form button.main,#sheet form button.danger',asks=()=>q('#sheet').open&&q('#sheet .pair [data-act=close]');
  let said=0;new MutationObserver(list=>{if(list.some(m=>m.addedNodes.length))said++}).observe(q('#toast'),{childList:true}); // a change is saved once its message shows
  const save=async()=>{await tap(yes);while(asks())await tap(yes);if(q('#sheet').open)throw new Error(step+': '+q('#sheet').innerText)};
  const start=async(name)=>{step=name;await go('home')};
  const newest=()=>[...document.querySelectorAll('#main [data-act=entry]')].find(e=>/Coffee/.test(e.innerText)),note='Made up';
`;
const END = `
  const V=await import('/js/vault.js');const {text}=await V.openWithPasscode(await get('vault'),'${passcode}');
  return {log,html,taps,text};`;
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

// Every page there is, and the forms, for the saved data of 1.18.0 with everything on.
const everyPage = (s) => `${TOOLS}
  for(const p of ${JSON.stringify(['home', 'payday', 'spending', 'history', 'owed-to-me', 'i-owe', 'plans', 'total', 'appearance', 'settings', ...['envelopes', 'features', 'security', 'start-over'].map((x) => `settings/${x}`),
    ...s.envelopes.map((e) => `envelope/${e.id}`), ...s.people.flatMap((p) => ['person', 'statement', 'interest'].map((x) => `${x}/${p.id}`)), ...s.debts.map((d) => `debt/${d.id}`), ...s.plans.map((p) => `plan/${p.id}`),
    'help/purchase', 'help/fix'])}){step='page '+p;await go(p);see()}
  await go('history');for(const id of ${JSON.stringify(s.history.filter((x) => ['deposit', 'withdrawal', 'purchase', 'transfer', 'payday'].includes(x.type)).slice(-25).map((x) => x.id))}){step='entry '+id;const el=q('#main [data-act=entry][data-id="'+id+'"]');if(!el)continue;el.click();await settle();see();q('#sheet [data-act=close]').click();await w(60)}${END}`;

function plainBudget() {
  const day = { date: '2026-12-10', today: '2026-12-10' };
  const s = newBudget(day.today, { envelopes: ['savings', 'spending', 'food'].map((key) => ({ key })) });
  for (const id of ['env-savings', 'env-spending', 'env-food']) deposit(s, { ...day, envelopeId: id, amountCents: 10000, note: 'Start' });
  addPurchase(s, { ...day, envelopeId: 'env-food', amountCents: 700, note: 'Lunch', categoryId: 'cat-food' });
  saveQuickAdd(s, null, { name: 'Coffee', amountCents: 450, envelopeId: 'env-food', categoryId: 'cat-food', note: '' });
  if (Object.values(s.settings.features).some(Boolean)) throw new Error('an optional feature is on');
  return s;
}

/** Opens the app with this data, or as on a new phone when there is none, and takes the steps. */
async function run(folder, data, port, steps = STEPS) {
  const server = await serve(folder, port);
  const page = await openBrowser(`http://localhost:${port}/`);
  try {
    await page.load();
    if (data) await page.run(`const V=await import('/js/vault.js');await put('vault',await V.seal(${JSON.stringify(JSON.stringify(data))},await V.createKey('${passcode}')))`);
    await page.load();
    const opened = data && await page.run(`await until(()=>q('[data-unlock]')&&!q('[data-unlock]').disabled);q('#main [name=passcode]').value='${passcode}';await submit('#main form');await until(()=>q('#tabs button'));await w(400);const seen=['opening',q('#sheet').open?q('#sheet').innerText:'',q('#toast').textContent,''];if(q('#sheet').open)q('#sheet [data-act=close]').click();await w(100);return seen`);
    const result = await page.run(steps);
    if (page.errors.length) throw new Error(page.errors.join('\n'));
    if (opened) result.log.unshift(opened);
    return result;
  } finally { await page.close(); await server.stop(); }
}

/** Ids and times are different in every run, so each becomes its place in the order they appear. What the update adds is left out. */
function plain(text) {
  const s = JSON.parse(text);
  delete s.schemaVersion;
  delete s.settings.features.protect;
  delete s.settings.features.inout;
  delete s.settings.quickAmounts;
  s.envelopes.forEach((e) => { delete e.protected; });
  return sameIds(JSON.stringify(s));
}
function sameIds(text) {
  const seen = new Map();
  return text.replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'time').replace(/\b[a-z]+-[a-z0-9]{8}-[a-z0-9]{7,}\b/g, (id) => { if (!seen.has(id)) seen.set(id, `id${seen.size}`); return seen.get(id); });
}

let failed = 0;
const ok = (name, good) => { console.log(good ? 'ok  ' : 'FAIL', name); if (!good) failed += 1; };

if (wanted('1.15.0')) {
const old = unpack(commit);
const [before, off, on] = await Promise.all([run(old, state, port), run(root, marked(false), port + 1), run(root, marked(true), port + 2)]);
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
console.table(Object.fromEntries(Object.keys(on.taps).map((k) => [k, { '1.15.0': before.taps[k], off: off.taps[k], on: on.taps[k] }])));
}

/** Where two texts start to differ. */
const gap = (a, b) => { const i = a.split('').findIndex((x, n) => x !== b[n]); return [a.slice(Math.max(0, i - 80), i + 120), b.slice(Math.max(0, i - 80), i + 120)]; };

if (wanted('1.18.0')) {
const last = releases.find((r) => r.version === '1.18.0');
last.state.settings.reset.handledWeek = '2026-12-04';
const older = unpack(last.commit);
const alone = plainBudget();
alone.schemaVersion = last.state.schemaVersion; // as 1.18.0 saved it, so both can open it
delete alone.settings.features.inout;
delete alone.settings.quickAmounts;
// One pair at a time: with more browsers at once, a message can disappear before the check reads it.
const pairs = [];
for (const [data, steps] of [[last.state, STEPS], [last.state, everyPage(last.state)], [alone, TOUR]]) pairs.push(...await Promise.all([run(older, data, port + 3, steps), run(root, data, port + 4, steps)]));
// Features has one new switch. Everything else has to be the same.
const [name, about] = TEXT.en.inOut.feature;
const noVersion = (log) => JSON.stringify(log).replace(/Version \d+\.\d+\.\d+/g, 'Version').replace(new RegExp(`(\\\\n)*${name}\\\\n${about}`), '');
const noSwitch = (list) => sameIds(JSON.stringify(list.map((x) => x.map((part) => part.replace(/Version \d+\.\d+\.\d+/g, 'Version').replace(/<label [^>]*>\s*<input type="checkbox" data-feature="inout"[\s\S]*?<\/label>/, '')))));
for (const [what, a, b] of [['saved data', pairs[0], pairs[1]], ['every page, everything on', pairs[2], pairs[3]], ['every optional feature off', pairs[4], pairs[5]]].map(([n, ...rest]) => [`1.18.0, ${n}`, ...rest])) {
  const first = a.log.findIndex((x, i) => noVersion(x) !== noVersion(b.log[i] ?? null));
  ok(`${what}: all ${a.log.length} screens, questions and messages are the same, except the version number and the new switch in Features`, first < 0 && a.log.length === b.log.length);
  if (first >= 0) console.log(a.log[first][0], gap(noVersion(a.log[first]), noVersion(b.log[first] ?? null)));
  ok(`${what}: the HTML is the same too`, noSwitch(a.html) === noSwitch(b.html));
  if (noSwitch(a.html) !== noSwitch(b.html)) console.log(gap(noSwitch(a.html), noSwitch(b.html)));
  ok(`${what}: the same number of taps`, JSON.stringify(a.taps) === JSON.stringify(b.taps));
  ok(`${what}: the saved data is the same`, plain(a.text) === plain(b.text));
}
}

// ---------- Every word the same as in 1.19.0 ----------

/** Each part of a tour runs on its own, so a step that can't be taken doesn't hide the ones after it. */
const inParts = (steps, from, to) => {
  const [first, ...rest] = steps.split(/\n  (?=await at\()/);
  const end = rest.at(-1).lastIndexOf('\n  const V=');
  const last = rest.at(-1).slice(end);
  rest[rest.length - 1] = rest.at(-1).slice(0, end);
  const place = (name) => rest.findIndex((x) => x.startsWith(`await at('${name}'`));
  const chosen = rest.slice(from ? place(from) : 0, to ? place(to) : undefined);
  return `${first}\nconst missed=[];${chosen.map((x) => `try{${x}}catch(e){missed.push(step+': '+e.message);await shut()}`).join('\n')}${last.replace('{log,', '{missed,log,')}`;
};
const FORMS = `${TOOLS}
  const go2=async(p)=>{await go(p);await settle();see()},send=async(v)=>{if(v)fill('#sheet',v);const n=said;taps[step]=(taps[step]??0)+1;q(yes).click();await settle();await calm(n);see()},
    calm=async(n)=>{const t=Date.now();await until(()=>said>n||q('#sheet').open||Date.now()-t>1500);await settle()},shut=async()=>{if(q('#sheet').open){q('#sheet [data-act=close]').click();await w(80)}};
  const main=async(v,form='#main form')=>{if(v)fill(form,v);const n=said;q(form).requestSubmit();taps[step]=(taps[step]??0)+1;await settle();await until(()=>!q(form)?.dataset.busy);await w(150);see()};
  const at=async(name,page)=>{await shut();step=name;await go2(page)};
  const pick=async(sel,value)=>{const el=q(sel);if(!el)throw new Error(step+': no '+sel);if(el.type==='checkbox')el.checked=value;else el.value=value;const n=said;for(const e of ['input','change'])el.dispatchEvent(new Event(e,{bubbles:true}));await settle();if(el.dataset.feature||el.dataset.setting)await calm(n);see()};
  const future='2027-12-31',B='env-business',M='env-spending';
  await at('purchase errors','home');await tap('[data-act=purchase]');for(const v of [{amount:'abc'},{amount:'0'},{amount:'5.00'},{note:'Made up',date:future}])await send(v);
  await at('move money errors','envelope/'+B);await tap('[data-act=transfer]');for(const v of [{amount:'x'},{amount:'1.00',fromId:B,toId:B},{toId:M,date:future},{date:'2026-12-20'}])await send(v);
  await at('add money errors','envelope/'+B);await tap('[data-act=move][data-dir=in]');for(const v of [{amount:''},{amount:'2.00',date:future}])await send(v);
  await at('leftover forms','home');await tap('[data-act=leftover]');for(const v of ['1','99999','x'])await pick('#sheet [name=amount]',v);await send({amount:'99999.00'});await send({amount:'1.00'});
  await at('undo the leftover move','spending');await tap('[data-act=undo-leftover]');await send();
  await at('can I afford this','home');await tap('[data-act=afford]');for(const v of ['5','450','90000','x'])await pick('#sheet [name=amount]',v);
  await at('what counts','home');await tap('[data-act=choose-left]');for(const e of document.querySelectorAll('#sheet [name=counted]'))e.checked=false;await send();q('#sheet [name=counted]').checked=true;await send();
  await at('payday','payday');await main({amount:'nope'});await main({amount:'10.00',date:future});await main({amount:'10.00',date:'2026-12-18'});if(q('[data-form=pay-ask]'))await main();
  for(let i=0;i<8&&q('[data-act=pay-short]');i++)await tap('[data-act=pay-short]');for(let i=0;i<3&&q('[data-act=pay-back]');i++)await tap('[data-act=pay-back]');
  await main({amount:'600.00',date:'2026-12-20'});if(q('[data-form=pay-ask]')){await main({'env-cushion':'zz'},'[data-form=pay-ask]');await main({'env-cushion':'9000'},'[data-form=pay-ask]');if(q('[data-act=pay-back]'))await tap('[data-act=pay-back]');if(q('[data-form=pay-ask]'))await main({'env-cushion':'5'},'[data-form=pay-ask]')}
  taps[step]++;q('[data-act=pay-save]').click();await until(()=>location.hash!=='#payday');await settle();see();
  await at('undo a paycheck','payday');await tap('[data-act=undo-payday]');await send();
  await at('search spending','spending');for(const v of ['Coffee','zzz','6.49',''])await pick('[data-filter=search]',v);await pick('[data-filter=period]','');await pick('[data-filter=categoryId]','cat-food');
  await at('search history','history');for(const v of ['Dec 18','zzz','yesterday',''])await pick('[data-filter=historySearch]',v);await pick('[data-filter=historyFrom]','2026-12-20');await pick('[data-filter=historyTo]','2026-12-01');if(q('[data-act=clear-search]'))await tap('[data-act=clear-search]');
  await at('envelope form','settings/envelopes');await tap('[data-act=edit-envelope]:not([data-id])');for(const v of [{name:''},{name:'Trip',target:'zz'},{target:'0'},{target:'',ruleType:'fixed',ruleAmount:''},{ruleAmount:'5.00',cap:'on'}])await send(v);q('#sheet [name=cap]').checked=true;await send();await send({ruleType:'remainder'});await send({ruleType:'none'});
  await at('archive errors','settings/envelopes');for(const id of [M,B,'env-savings','env-bills']){step='archive '+id;await tap('[data-act=edit-envelope][data-id="'+id+'"]');await tap('#sheet [data-act=archive]');await shut();await go('settings/envelopes')}
  await at('archive and bring back','settings/envelopes');await tap(()=>[...document.querySelectorAll('[data-act=edit-envelope]')].find(e=>/Trip/.test(e.innerText)&&!/Old/.test(e.innerText)));await tap('#sheet [data-act=archive]');await tap('[data-act=unarchive]');await tap('[data-act=reorder]:not([disabled])');
  await at('quick-add button','settings/envelopes');await tap('[data-act=edit-quick]:not([data-id])');for(const v of [{name:'',amount:'1.00'},{name:'Tea',amount:'x'},{amount:'0'},{amount:'2.00'}])await send(v);await tap('[data-act=edit-quick][data-id]');await tap('#sheet [data-act=delete-quick]');await send();
  await at('category','settings/envelopes');await tap('[data-act=edit-category]:not([data-id])');await send({name:''});await send({name:'Pets'});await tap('[data-act=edit-category][data-id]');q('#sheet [name=archived]').checked=true;await send();
  await at('payout','settings/features');await tap('[data-act=edit-payout]:not([data-id])');for(const v of [{name:'',amount:'5.00'},{name:'Gym',amount:'0'},{amount:'x'},{amount:'9.00',dayOfMonth:'31'}])await send(v);await tap('[data-act=edit-payout][data-id]');await tap('#sheet [data-act=delete-payout]');await send();
  await at('amount to offer','settings/features');await tap('[data-act=edit-reset]');await send({resetMode:'fixed',resetAmount:''});await send({resetAmount:'7.00'});
  for(const [i,v] of [{frequency:'weekly',payWeekday:'5'},{frequency:'monthly',payDay1:'31'},{frequency:'semimonthly',payDay1:'5',payDay2:'5'},{frequency:'semimonthly',payDay1:'1',payDay2:'15'},{frequency:'biweekly',payAnchor:'2026-12-18'}].entries()){await at('pay schedule '+i,'settings/features');await tap('[data-act=edit-schedule]');await send(v);await shut();for(const p of ['home','spending','payday','settings/features'])await go2(p)}
  await at('switches','settings/features');for(const id of [...document.querySelectorAll('[data-feature]')].map(e=>e.dataset.feature))for(const on of [false,true]){if(q('[data-feature="'+id+'"]').checked===on)continue;step='switch '+id+' '+on;await pick('[data-feature="'+id+'"]',on);for(let i=0;i<3&&asks();i++)await tap(yes);await shut()}
  await at('settings menus','settings/features');for(const v of ['leave','ask'])await pick('[data-setting=resetTo]',v);await go2('settings/envelopes');await pick('[data-setting=spendingEnvelopeId]','');await go2('settings/features');await go2('home');await go2('settings/envelopes');await pick('[data-setting=spendingEnvelopeId]',M);
  await at('security menus','settings/security');for(const v of ['old','5','60','now'])await pick('[data-setting=lockAfter]',v);for(const e of [...q('[data-setting=backupEvery]').options])await pick('[data-setting=backupEvery]',e.value);await tap('[data-act=backup]');
  await at('look','appearance');for(const b of [...document.querySelectorAll('[data-act=look]')].map(e=>'[data-key="'+e.dataset.key+'"][data-value="'+e.dataset.value+'"]'))if(q(b))await tap(b);give('#main input[type=file]',new File(['x'],'x.txt',{type:'text/plain'}));await w(500);see();
  const c=document.createElement('canvas');c.width=c.height=40;c.getContext('2d').fillRect(0,0,40,40);give('#main input[type=file]',new File([await new Promise(r=>c.toBlob(r))],'x.png',{type:'image/png'}));await until(()=>q('[data-act=remove-photo]'));await settle();see();await tap('[data-act=remove-photo]');await send();await go2('appearance');await tap('[data-act=reset-look]');
  await at('restore','settings/security');const file=(t)=>give('#main input[type=file]',new File([t],'b.json',{type:'application/json'}));
  for(const t of ['nothing','{}','{"a":1}']){file(t);await w(300);see();await shut()}file(BACKUP);await until(()=>q('#sheet').open);see();for(const p of ['','wrong one here 12',PASS])await send({passcode:p});for(let i=0;i<3&&asks();i++)await tap(yes);await w(400);see();
  await at('passcode','settings/security');await tap('[data-act=change-passcode]');for(const v of [{current:''},{current:PASS,level:'strong',passcode:'a'},{passcode:'short',again:'short'}])await send(v);q('#sheet [name=understood]').checked=true;for(const p of ['short','aaaaaaaaaaaa']){await send({current:PASS,passcode:p,again:p})}await tap('#sheet [data-act=reveal]');
  await send({current:PASS,level:'short',passcode:'12a',again:'12a'});for(const p of ['1234','111111','123456','294817'])await send({passcode:p,again:p,current:PASS});await settle();await go2('settings/security');await go2('settings');
  step='backup password';await go2('settings/security');await tap('[data-act=backup]');for(const v of [{passcode:'a',again:'b'},{passcode:'short',again:'short'},{passcode:'plum river stone lamp',again:'plum river stone lamp'}])await send(v);await until(()=>q('#sheet [data-act=backup]'));await tap('#sheet [data-act=backup]');
  await at('sample and start over','settings/start-over');await tap('[data-act=setup-again]');await send();await tap('[data-act=setup-cancel]');await go2('settings/start-over');await tap('[data-act=reset]');await send();for(const p of ['home','payday','spending','history','settings/envelopes'])await go2(p);
  await at('lock','settings/security');await tap('[data-act=lock]');for(const p of ['','111112','111113','111114','111115','111116','111117'])if(!q('[data-unlock]').disabled)await main({passcode:p});await w(200);see();
  const V=await import('/js/vault.js');let text;for(const p of ['294817',PASS])try{({text}=await V.openWithPasscode(await get('vault'),p));break}catch{}if(!text)missed.push('the saved data at the end');return {log,html,taps,text};`;

const SETUP = `${FORMS.slice(0, FORMS.indexOf("await at('purchase errors'"))}
  step='story';see();for(let i=0;i<8&&q('[data-act=story-step]');i++){const b=[...document.querySelectorAll('[data-act=story-step]')].at(-1);if(!b.matches('.main'))break;await tap(()=>b)}await tap(()=>[...document.querySelectorAll('[data-act=story-end]')].at(-1));
  const file=(t)=>give('#main input[type=file]',new File([t],'b.json',{type:'application/json'}));step='restore first';file('nothing');await w(300);see();if(q('#sheet').open)await shut();
  step='passcode';await main({level:'strong',passcode:'',again:''});await main({passcode:'a',again:'b'});await main({passcode:'violet harbor maple 42',again:'violet harbor maple 42'});await tap('[data-act=reveal]');for(const v of ['now','old','5','60'])await pick('[name=lockAfter]',v);
  for(const l of ['none','short','strong']){q('[name=level][value='+l+']').click();await settle();see()}q('[name=understood]').checked=true;await main();
  step='setup';for(const b of [...document.querySelectorAll('[data-act=preset]')].map(e=>e.dataset.id))await tap('[data-act=preset][data-id='+b+']');
  for(const f of ['weekly','biweekly','semimonthly','monthly'])await pick('[name=frequency]',f);await pick('[name=frequency]','weekly');
  await tap('[data-act=add-own]');await send({name:''});await send({name:'Kites',target:'x'});await send({target:'50.00'});
  await pick('[name=stop-bills]','20');await main();await pick('[name=pay-bills]','abc');await main();await pick('[name=pay-bills]','30');for(const b of [...document.querySelectorAll('[data-envelope]')].map(e=>e.value))q('[name=has-'+b+']').checked=false;await main();
  await tap('[data-act=preset][data-id=full]');for(const [n,v] of [['payoutAmount','x'],['payoutAmount','50'],['resetAmount','5']])if(q('[name='+n+']').offsetParent){await pick('[name='+n+']',v);if(v==='x')await main()}await main();
  await until(()=>q('[data-act=first-export]'));see();await tap('[data-act=first-export]');await until(()=>!q('[data-act=first-finish]').disabled);await tap('[data-act=first-finish]');await until(()=>q('#tabs button'),9000).catch(()=>{throw new Error(step+' finish: '+q('#toast').textContent+q('#main').innerText.slice(0,300))});await w(300);see();
  for(const p of ['home','payday','spending','history','settings','settings/envelopes','settings/features','settings/security','settings/start-over','appearance'])await go2(p);
  step='set up again';await go2('settings/start-over');await tap('[data-act=setup-again]');await send();await tap('[data-act=preset]:nth-of-type(2)');await main();await until(()=>q('#tabs button'),4000).catch(()=>{throw new Error(step+': '+[...document.querySelectorAll('.error')].map(e=>e.textContent)+location.hash+q('#main').innerText.slice(0,300))});await w(300);see();
  const V=await import('/js/vault.js');const {text}=await V.openWithPasscode(await get('vault'),'violet harbor maple 42');return {log,html,taps,text};`;

// A saved budget from a newer version, which this one can't open.
const LOCKED = `${TOOLS}
  const V=await import('/js/vault.js');const box=await get('vault');const {session}=await V.openWithPasscode(box,'PASS');step='newer data';
  const {text}=await V.openWithPasscode(box,'PASS');const bad={...JSON.parse(text),schemaVersion:99};await put('vault',await V.seal(JSON.stringify(bad),session));await go('settings/security');await tap('[data-act=lock]');fill('#main form',{passcode:'PASS'});q('#main form').requestSubmit();await until(()=>q('[data-act=try-again]'));see();
  return {log,html,taps,text};`;

for (const part of PARTS.slice(2).filter(wanted)) {
  const { commit: then, state: data, passcode: pass, backup } = releases.find((r) => r.version === '1.19.0');
  data.settings.reset.handledWeek = '2026-12-04';
  const alone = plainBudget();
  const short = structuredClone(data); // a payout that is due and more than its envelope has
  Object.assign(short.scheduledPayouts[0], { lastAppliedMonth: '2026-10', dayOfMonth: 1, amountCents: 60000 });
  const known = (steps) => steps.replaceAll('BACKUP', () => JSON.stringify(typeof backup === 'string' ? backup : JSON.stringify(backup))).replaceAll("'PASS'", () => JSON.stringify(pass)).replaceAll('PASS', () => JSON.stringify(pass));
  const runs = {
    '1.19.0': [['everyday taps, everything on', data, STEPS], ['every page, everything on', data, everyPage(data)], ['every optional feature off', alone, TOUR]],
    '1.19.0-forms': [['every form, question and error', data, known(inParts(FORMS, null, 'amount to offer'))], ['leaving the leftover', data, `${TOOLS}await start('leftover');await tap('[data-act=leftover]');await tap('[data-act=leftover-keep]');${END}`]],
    '1.19.0-settings': [['every setting, passcode, backup and look', data, known(inParts(FORMS, 'amount to offer'))]],
    '1.19.0-setup': [['the first setup', null, SETUP], ['a payout that came up short', short, STEPS], ['data from a newer version', data, known(LOCKED)]],
  }[part];
  const folder = unpack(then);
  for (const [i, [what, start, steps]] of runs.entries()) {
    const [a, b] = await Promise.all([run(folder, start, port + 5, steps), run(root, start, port + 6, steps)]);
    ok(`1.19.0, ${what}: every step could be taken`, !b.missed?.length);
    if (b.missed?.length) console.log(b.missed);
    const same = (x) => sameIds(JSON.stringify(x ?? null)).replace(/Version \d+\.\d+\.\d+/g, 'Version').replace(/(\D)\d+( seconds)/g, '$1N$2').replace(/Try again in \d+:\d+/g, 'Try again').replace(/(?:\\n|\s)+/g, ' ').replace(/blob:[^"\\]*/g, 'blob');
    const first = a.log.findIndex((x, n) => same(x) !== same(b.log[n]));
    ok(`1.19.0, ${what}: all ${a.log.length} screens, questions and messages are the same`, first < 0 && a.log.length === b.log.length);
    if (first >= 0) console.log(a.log[first][0], gap(same(a.log[first]), same(b.log[first])));
    ok(`1.19.0, ${what}: the HTML is the same too`, same(a.html) === same(b.html));
    if (same(a.html) !== same(b.html)) console.log(gap(same(a.html), same(b.html)));
    ok(`1.19.0, ${what}: the same number of taps (${Object.values(a.taps).reduce((x, y) => x + y, 0)})`, JSON.stringify(a.taps) === JSON.stringify(b.taps));
    ok(`1.19.0, ${what}: the saved data is the same`, sameIds(a.text ?? '') === sameIds(b.text ?? ''));
    if (process.env.SHOW) console.log(JSON.stringify([...new Set(a.log.flatMap(([step, sheet, message]) => [message, /[.?]\n/.test(sheet) && sheet.split('\n').slice(-6).join(' / ')].filter(Boolean).map((x) => `${step}: ${x}`)))], null, 1));
    if (what === 'everyday taps, everything on' || what === 'every optional feature off') console.table(Object.fromEntries(Object.keys(a.taps).map((k) => [k, { '1.19.0': a.taps[k], now: b.taps[k] }])));
  }
}
console.log(failed ? `${failed} failed` : 'All good');
process.exitCode = failed ? 1 : 0;
