// Proves that nothing changes while "Protected envelopes" and "Add or take out money" are off, also when envelopes still have their mark. Run it before an upload: node tools/check-off.mjs
// It makes the same taps in 1.15.0 and in this folder, in a real browser, and compares every screen, question, tap count and the saved data.
// The same for 1.18.0, also comparing the HTML: with its saved data, on every page with every optional feature on, and on every page with all of them off.
// A third run with the switch on shows how many taps the warning adds.
// Since 1.20.0 it also compares everything with 1.19.0, since 1.21.0 with 1.20.0, since 1.22.0 with 1.21.0, since 1.23.0 with 1.22.0, since 1.24.0 with 1.23.0, since 1.25.0 with 1.24.0, since 1.26.0 with 1.25.0, and since 1.27.0 with 1.26.0: every form, message and question, the first setup and the lock screens. Those have to be the same in every word.
// Home has a new layout since 1.25.0. There every amount, date, name, button and message is compared instead of the layout, and its messages, buttons for quick purchases, envelopes and history have to have the same HTML. Every other screen is compared as before.
// Spending has a new layout since 1.26.0, and is compared the same way. With 1.25.0, Home has to have the same HTML again.
// Payday has a new layout since 1.27.0, and is compared the same way on every step. With 1.26.0, Home and Spending have to have the same HTML again.
// The part "payday" draws every step of Payday in 1.26.0 and here for the saved data of every version, with many kinds of rules and paychecks, in both languages, and checks that its totals, its bar and what is left agree.
// The part "spending" draws Spending in 1.25.0 and here for the saved data of every version, with every filter, in both languages, and checks that its totals agree with its list.
// The part "home" draws Home in 1.24.0 and here for the saved data of every version, with everything on and off, in both languages.
// Each part can run on its own, and at the same time as the others: node tools/check-off.mjs 1.15.0 (or 1.18.0, 1.19.0, 1.19.0-forms, 1.19.0-settings, 1.19.0-setup, the same four for 1.20.0, 1.21.0, 1.22.0, 1.23.0, 1.24.0, 1.25.0 and 1.26.0, or home, or spending, or payday)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openSaved } from '../js/engine.js';
import { TEXT } from '../js/text.js';
import { openBrowser, serve } from './browser.mjs';
import { releases } from './releases.mjs';
import { END, FORMS, HOME, PAYDAY, SPENDING, WATCH, LOCKED, SETUP, STEPS, TOOLS, TOUR, everyPage, inParts, known, plainBudget } from './tours.mjs';

const PARTS = ['1.15.0', '1.18.0', '1.19.0', '1.19.0-forms', '1.19.0-settings', '1.19.0-setup', '1.20.0', '1.20.0-forms', '1.20.0-settings', '1.20.0-setup', '1.21.0', '1.21.0-forms', '1.21.0-settings', '1.21.0-setup', '1.22.0', '1.22.0-forms', '1.22.0-settings', '1.22.0-setup', '1.23.0', '1.23.0-forms', '1.23.0-settings', '1.23.0-setup', '1.24.0', '1.24.0-forms', '1.24.0-settings', '1.24.0-setup', '1.25.0', '1.25.0-forms', '1.25.0-settings', '1.25.0-setup', '1.26.0', '1.26.0-forms', '1.26.0-settings', '1.26.0-setup', 'home', 'spending', 'payday'];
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

/** Takes out what 1.21.0 added on purpose: the language row in Settings, and the small link to the other language before setup. Nothing else may differ. */
const withoutLanguage = (part) => part.replace(/<li><button class="row" data-act="go" data-to="settings\/language">[\s\S]*?<\/li>/, '').replace(/<div class="language">[\s\S]*?<\/div>/, '')
  .replace(/(<div class="ends"><span>)<button [^>]*data-act="language"[\s\S]*?<\/button>/, '$1').replace(/Language \/ Idioma\s+English\s*›\s*/, '').replace(/^Español\s+/, '');

/**
 * Puts back what 1.24.0 changed on purpose in the HTML: names that only VoiceOver reads, and sizes that follow the phone. No word on the screen changed, so the texts are compared as they are.
 * Each line is one kind of button or box, with exactly the name it has now. Any other difference still fails.
 */
const quoted = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const { en } = TEXT;
const withoutNames = (html) => {
  const gone = (before, name) => { html = html.replace(new RegExp(`(<${before}[^>]*?) aria-label="${name}"`, 'g'), '$1'); };
  html = html.replaceAll('<span aria-hidden="true">‹ </span>', '‹ ').replace(/font-size:calc\((\d+) \* var\(--pt\)\)/g, 'font-size:$1px'); // the same size at the normal text size
  gone('button class="btn" data-act="debt-pay"', `${quoted(en.debts.paid)}, [^"]+`);
  gone('button class="(?:btn|link)" data-act="plan-pay"', `${quoted(en.plans.record)}, [^"]+`);
  gone('button class="row" data-act="go" data-to="person/', '[^"]+, [^"]+');
  gone('button class="link" data-act="go" data-to="checklist/', 'Checklist for [A-Z][a-z]{2} \\d+, \\d{4}, \\$[\\d.,]+');
  gone('button class="link" data-act="undo-payday"', 'Undo paycheck of [A-Z][a-z]{2} \\d+, \\d{4}, \\$[\\d.,]+');
  gone('button class="link" data-act="unarchive"', 'Bring back [^"]+');
  gone('input type="date" name="dueDate"', 'Date \\d+');
  gone('input name="dueAmount"', 'Amount \\d+');
  gone('input name="stop-', `${quoted(en.setup.stopAt)}, [^"]+`);
  html = html.replace(/aria-label="Remove this date, \d+"/g, 'aria-label="Remove this date"');
  const colors = Object.values(en.forms.colorNames).join('|');
  return html.replace(new RegExp(`(name="color" value=")([^"]+)" aria-label="(?:${colors}|${en.forms.otherColor})"`, 'g'), '$1$2" aria-label="Color $2"');
};

/** Opens the app with this data, or as on a new phone when there is none, and takes the steps. */
async function run(folder, data, port, steps = STEPS, strip = true, names = true, same = '') {
  const server = await serve(folder, port);
  const page = await openBrowser(`http://localhost:${port}/`);
  try {
    await page.load();
    if (data) await page.run(`const V=await import('/js/vault.js');await put('vault',await V.seal(${JSON.stringify(JSON.stringify(data))},await V.createKey('${passcode}')))`);
    await page.load();
    const opened = data && await page.run(`${WATCH}await until(()=>q('[data-unlock]')&&!q('[data-unlock]').disabled);q('#main [name=passcode]').value='${passcode}';await submit('#main form');await until(()=>q('#tabs button'));await w(400);await until(saved,30000);await w(200);const seen=['opening',q('#sheet').open?q('#sheet').innerText:'',q('#toast').textContent,''];if(q('#sheet').open)q('#sheet [data-act=close]').click();await w(100);return seen`);
    const result = await page.run(`window.same=${JSON.stringify(same)};` + known(steps, { passcode, backup: releases.find((r) => r.version === '1.20.0').backup }));
    if (page.errors.length) throw new Error(page.errors.join('\n'));
    if (opened) result.log.unshift(opened);
    result.html = result.html.map((x) => x.map((part) => (folder === root && names ? withoutNames(part) : part).replace(/<h1([^>]*?) tabindex="-1"/g, '<h1$1'))); // the title takes the keyboard's place since 1.24.0
    // On Home, Spending and Payday the facts take the place of the page, in both versions.
    result.html.forEach((x, i) => { const [facts, same] = x.splice(4); if (facts) { result.log[i + (opened ? 1 : 0)][3] = facts; x[2] = facts + same; } });
    if (folder === root && strip) Object.assign(result, { log: result.log.map((x) => x.map(withoutLanguage)), html: result.html.map((x) => x.map(withoutLanguage)) });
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

// ---------- Home, for the data of every version ----------

if (wanted('home')) {
  const last = releases.find((r) => r.version === '1.24.0');
  const folder = unpack(last.commit);
  const states = releases.map((r) => [r.version, openSaved(JSON.stringify(r.state))]).concat([['no optional features', plainBudget()]]);
  // The dates cover the first and last day of a period, the days around a payday, and payments that are due.
  const draw = `${HOME}const B=await import('/js/engine.js'),V=await import('/js/views.js'),out=[];const all=Object.keys((await import('/js/gate.js')).FEATURES).filter(f=>f!=='cushion');
    const empty={envelopes:[],history:[],tabEntries:[],debts:[],plans:[],quickAdds:[],scheduledPayouts:[],cash:{start:'bank',moves:[],checklists:[]}};
    for(const [version,saved] of ${JSON.stringify(states)})for(const mode of ['as saved','all on','all off','monthly','twice a month','sample','nothing counted','one counted','below zero','large','no envelopes'])for(const day of ['2026-12-20','2026-12-26','2026-12-31','2027-01-15','2027-01-31']){
      let s=structuredClone(saved);const on=(v)=>{for(const f of all)s.settings.features[f]=v};
      if(['all on','monthly','twice a month'].includes(mode))on(true);if(mode==='all off')on(false);if(mode==='monthly')s.settings.paySchedule={frequency:'monthly',days:[31]};if(mode==='twice a month')s.settings.paySchedule={frequency:'semimonthly',days:[1,15]};if(mode==='sample')s.isSample=true;
      if(mode==='nothing counted'){for(const e of s.envelopes)e.countsTowardSpendable=false;s.settings.spendingEnvelopeId=null}if(mode==='one counted')s.envelopes.forEach((e,i)=>{e.countsTowardSpendable=i===0});
      if(mode==='below zero')s.envelopes.forEach((e,i)=>{e.balanceCents=i%2?-123456:-5});if(mode==='large')s.envelopes.forEach(e=>{e.balanceCents=123456789});if(mode==='no envelopes'){s={...s,...empty,settings:{...s.settings,spendingEnvelopeId:null}}}
      const root=document.createElement('div');root.innerHTML=String(V.home(s,day));const h=homeOf(root);out.push([version+', '+mode+', '+day,h.facts,h.rest,h.parts])}
    return out`;
  for (const language of ['en', 'es']) {
    const [then, now] = await Promise.all([folder, root].map(async (where, i) => {
      const server = await serve(where, port + i);
      const page = await openBrowser(`http://localhost:${port + i}/`);
      try { await page.load(); await page.run(`await put('language','${language}')`); await page.load(); return await page.run(draw); } finally { await page.close(); await server.stop(); }
    }));
    const wrong = then.filter((x, i) => JSON.stringify(x) !== JSON.stringify(now[i]));
    ok(`${language}: ${then.length} Homes, with the data of ${states.length - 1} versions, have the same amounts, dates, names, buttons and messages as in 1.24.0`, then.length > 1000 && then.length === now.length && !wrong.length);
    if (wrong.length) { const x = wrong[0]; const y = now[then.indexOf(x)]; console.log(wrong.length, x[0], gap(JSON.stringify(x), JSON.stringify(y))); }
    ok(`${language}: all of Home was understood`, now.every(([, facts, rest]) => !rest && !/"unknown"/.test(facts)) && now.some(([, facts]) => JSON.parse(facts).counted) && now.some(([, facts]) => JSON.parse(facts).next) && now.some(([, facts]) => JSON.parse(facts).spent));
  }
}

// ---------- Spending, for the data of every version and every filter ----------

if (wanted('spending')) {
  const folder = unpack(releases.find((r) => r.version === '1.25.0').commit);
  const states = releases.map((r) => [r.version, openSaved(JSON.stringify(r.state))]).concat([['no optional features', plainBudget()]]);
  const draw = `${HOME}${SPENDING}const B=await import('/js/engine.js'),V=await import('/js/views.js'),out=[],all=Object.keys((await import('/js/gate.js')).FEATURES).filter(f=>f!=='cushion');
    for(const [version,saved] of ${JSON.stringify(states)})for(const mode of ['as saved','all on','all off','many categories'])for(const day of ['2026-12-20','2027-01-08']){
      const s=structuredClone(saved);if(mode!=='as saved')for(const f of all)s.settings.features[f]=mode!=='all off';
      if(mode==='many categories')for(let i=0;i<9;i++){s.categories.push({...s.categories[0],id:'cat-new'+i,name:'Made up '+i});const {id}=B.addPurchase(s,{envelopeId:B.activeEnvelopes(s)[0].id,amountCents:101+i*7,date:'2026-12-'+(12+i%5),note:'Thing '+i,categoryId:'cat-new'+i,today:'2026-12-31'});if(i===4)B.voidEntry(s,id);if(i===5)B.editEntry(s,id,{amountCents:999,date:'2026-12-13',note:'Changed',categoryId:'cat-new5',today:'2026-12-31'})}
      const first=document.createElement('div');first.innerHTML=String(V.spending(s,{period:'',envelopeId:'',categoryId:'',search:''},day));const values=(k)=>[...first.querySelector('[data-filter='+k+']')?.options??[{value:''}]].map(o=>o.value);
      const filters=[];for(const period of values('period'))for(const envelopeId of values('envelopeId'))for(const categoryId of values('categoryId').slice(0,8))filters.push({period,envelopeId,categoryId,search:''});for(const search of ['coffee','12','Dec 14','14 dic','zzz'])filters.push({period:'',envelopeId:'',categoryId:'',search});
      for(const filter of filters){const root=document.createElement('div');root.innerHTML=String(V.spending(s,filter,day));const h=spendingOf(root);out.push([version+', '+mode+', '+day+', '+JSON.stringify(filter),h.facts,h.rest,h.parts.replace(/data-id="[^"]+"/g,'')])}}
    return out.map(([name,...x])=>[name,x[0],x[1],x[2].length,Array.from(x[2]).reduce((n,c)=>(n*31+c.charCodeAt(0))|0,7)])`;
  for (const language of ['en', 'es']) {
    const [then, now] = await Promise.all([folder, root].map(async (where, i) => {
      const server = await serve(where, port + i);
      const page = await openBrowser(`http://localhost:${port + i}/`);
      try { await page.load(); await page.run(`await put('language','${language}')`); await page.load(); return await page.run(draw); } finally { await page.close(); await server.stop(); }
    }));
    const wrong = then.filter((x, i) => JSON.stringify(x) !== JSON.stringify(now[i]));
    ok(`${language}: ${then.length} views of Spending, with the data of ${states.length - 1} versions and every filter, have the same amounts, dates, names, buttons and purchases as in 1.25.0`, then.length > 5000 && then.length === now.length && !wrong.length);
    if (wrong.length) { const x = wrong[0]; const y = now[then.indexOf(x)]; console.log(wrong.length, x[0], gap(JSON.stringify(x), JSON.stringify(y))); }
    const facts = now.map((x) => JSON.parse(x[1]));
    ok(`${language}: the total, the categories, each day and the list agree every time, and all of the page was understood`, facts.every((f) => !f.wrong.length) && now.every((x) => !x[2]) && facts.some((f) => f.kinds.length > 5) && facts.some((f) => f.nothing) && facts.some((f) => f.moved) && facts.some((f) => f.week));
    if (process.env.SHOW) console.log(['kinds', 'nothing', 'moved', 'week'].map((k) => [k, facts.filter((f) => (k === 'kinds' ? f.kinds.length > 5 : f[k])).length]));
    const odd = facts.findIndex((f, i) => f.wrong.length || now[i][2]); if (odd >= 0) console.log(now[odd][0], facts[odd].wrong, now[odd][2]);
  }
}

// ---------- Payday, for the data of every version, every kind of rule and every step ----------

if (wanted('payday')) {
  const folder = unpack(releases.find((r) => r.version === '1.26.0').commit);
  const states = releases.map((r) => [r.version, openSaved(JSON.stringify(r.state))]);
  const draw = `${PAYDAY}const B=await import('/js/engine.js'),V=await import('/js/views.js'),{toInput}=await import('/js/money.js'),out=[],all=Object.keys((await import('/js/gate.js')).FEATURES).filter(f=>f!=='cushion');
    for(const [version,saved] of ${JSON.stringify(states)})for(const mode of ['as saved','all on','two ask','none asks','no place for the rest','no rules','full','stops, extra goes nowhere','many','monthly']){
      const s=structuredClone(saved),open=B.activeEnvelopes(s),free=open.filter(e=>!e.rule),asks=()=>B.activeEnvelopes(s).filter(e=>e.rule?.type==='ask');s.settings.features.payday=true;
      if(mode==='all on')for(const f of all)s.settings.features[f]=true;if(mode==='two ask')(free[0]??open[0]).rule={type:'ask'};if(mode==='none asks')for(const e of asks())e.rule=null;if(mode==='no place for the rest')open.find(e=>e.rule?.type==='remainder').rule=null;if(mode==='no rules')for(const e of open)e.rule=null;
      const capped=open.find(e=>e.rule?.capAtTarget);if(mode==='full'&&capped)capped.targetCents=Math.max(1,capped.balanceCents-capped.balanceCents%7+500);if(mode==='stops, extra goes nowhere'&&capped)capped.rule={...capped.rule,overflowToId:null};if(mode==='monthly')s.settings.paySchedule={frequency:'monthly',days:[31]};
      if(mode==='many')for(let i=0;i<9;i++)s.envelopes.push({...structuredClone(open[0]),id:'env-new'+i,name:'Made up '+i,color:'#'+(100000+i*7),balanceCents:0,cushion:false,rule:i===4?{type:'ask'}:{type:'fixed',amountCents:500+i,capAtTarget:false,overflowToId:null}});
      const see=(name,form,plan,day)=>{const root=document.createElement('div');root.innerHTML=String(V.payday(s,form,plan,day));const h=paydayOf(root);out.push([version+', '+mode+', '+name,h.facts,h.rest,h.parts])};
      for(const day of ['2026-12-31','2027-01-08','2027-01-31']){const form={step:'amount',payText:'',askText:{},askCents:{},shortIds:[],payCents:0,date:day};see(day,form,null,day);if(day!=='2027-01-08')continue;
        const fixed=open.concat(mode==='many'?s.envelopes.slice(-9):[]).filter(e=>e.rule?.type==='fixed').reduce((n,e)=>n+e.rule.amountCents,0);
        for(const payCents of [1,777,Math.max(1,fixed),fixed+250,90000,123456789])for(const part of asks().length?[0,1,0.5,2]:[0]){
          const list=asks(),askCents=Object.fromEntries(list.map((e,i)=>[e.id,Math.round(Math.max(100,payCents-fixed)*part/list.length)+i])),askText=Object.fromEntries(Object.entries(askCents).map(([id,c])=>[id,c?toInput(c):'']));let f={...form,payCents,askCents,askText,payText:toInput(payCents)};const name=payCents+' '+part;
          if(list.length)see('how much '+name,{...f,step:'ask'},B.previewPayday(s,f),day);let plan=B.previewPayday(s,f);for(let i=0;i<30&&plan.shortfallCents;i++){see('less '+i+' '+name,{...f,step:'short'},plan,day);f={...f,shortIds:[...f.shortIds,plan.choices.find(c=>!f.shortIds.includes(c.envelopeId)&&c.amountCents).envelopeId]};plan=B.previewPayday(s,f)}
          for(const duplicate of [false,true])see('check '+name+duplicate,{...f,step:'preview',duplicate},plan,day)}}}
    return out.map(([name,facts,rest,parts])=>[name,facts,rest,parts.length,Array.from(parts).reduce((n,c)=>(n*31+c.charCodeAt(0))|0,7)])`;
  for (const language of ['en', 'es']) {
    const [then, now] = await Promise.all([folder, root].map(async (where, i) => {
      const server = await serve(where, port + i);
      const page = await openBrowser(`http://localhost:${port + i}/`);
      try { await page.load(); await page.run(`await put('language','${language}')`); await page.load(); return await page.run(draw); } finally { await page.close(); await server.stop(); }
    }));
    const facts = now.map((x) => JSON.parse(x[1]));
    const noted = ([name, x, ...rest]) => JSON.stringify([name, { ...JSON.parse(x), wrong: null }, ...rest]); // `wrong` is checked on its own
    const wrong = then.filter((x, i) => noted(x) !== noted(now[i]));
    ok(`${language}: ${then.length} views of Payday, with the data of ${states.length} versions and every step, have the same amounts, dates, names, warnings and buttons as in 1.26.0`, then.length > 5000 && then.length === now.length && !wrong.length);
    if (wrong.length) { const x = wrong[0]; const y = now[then.indexOf(x)]; console.log(wrong.length, x[0], gap(noted(x), noted(y))); }
    const some = { ask: facts.some((f) => f.step === 'ask' && f.available), used: facts.some((f) => f.used), short: facts.some((f) => f.step === 'short'), nowhere: facts.some((f) => f.nowhere), twice: facts.some((f) => f.twice), none: facts.some((f) => f.none), many: facts.some((f) => f.rules?.length > 10), full: facts.some((f) => f.lines?.some((x) => /is full|llen[oa]/.test(x[3]))), cut: facts.some((f) => f.lines?.some((x) => /cut by|menos$/.test(x[3]))) };
    ok(`${language}: every total, the bar, what is left and the steps agree every time, and all of the page was understood`, facts.every((f) => !f.wrong.length) && now.every((x) => !x[2]) && Object.values(some).every(Boolean));
    const odd = facts.findIndex((f, i) => f.wrong.length || now[i][2]); if (odd >= 0 || !Object.values(some).every(Boolean)) console.log(some, now[odd]?.[0], facts[odd]?.wrong, now[odd]?.[2]);
  }
}

// ---------- Every word the same as in 1.19.0 to 1.26.0 ----------

/** The last welcome screen was changed on purpose in 1.23.0. Exactly that text is put back before comparing, so any other difference still fails. */
const oldWelcome = (text) => text.replaceAll(TEXT.en.welcome.screens[3][1], 'No accounts, no sign-up, no one watching. Your numbers are stored on this phone. Save a backup now and then, because nobody else can recover them for you.');

const SAME = { '1.25.0': 'home', '1.26.0': 'home spending' }; // the screens that already had today's layout, so they have to be the same in full
for (const part of PARTS.slice(2, -3).filter(wanted)) {
  const [version, piece = ''] = part.split('-');
  const { commit: then, state: data, passcode: pass, backup } = releases.find((r) => r.version === version);
  data.settings.reset.handledWeek = '2026-12-04';
  const alone = plainBudget();
  const short = structuredClone(data); // a payout that is due and more than its envelope has
  Object.assign(short.scheduledPayouts[0], { lastAppliedMonth: '2026-10', dayOfMonth: 1, amountCents: 60000 });
  const fill = (steps) => known(steps, { passcode: pass, backup });
  const runs = {
    '': [['everyday taps, everything on', data, STEPS], ['every page, everything on', data, everyPage(data)], ['every optional feature off', alone, TOUR]],
    forms: [['every form, question and error', data, fill(inParts(FORMS, null, 'amount to offer'))], ['leaving the leftover', data, `${TOOLS}await start('leftover');await tap('[data-act=leftover]');await tap('[data-act=leftover-keep]');${END}`]],
    settings: [['every setting, passcode, backup and look', data, fill(inParts(FORMS, 'amount to offer'))]],
    setup: [['the first setup', null, SETUP], ['a payout that came up short', short, STEPS], ['data from a newer version', data, fill(LOCKED)]],
  }[piece];
  const folder = unpack(then);
  for (const [i, [what, start, steps]] of runs.entries()) {
    const [a, b] = await Promise.all([run(folder, start, port + 5, steps, true, true, SAME[version]), run(root, start, port + 6, steps, !['1.21.0', '1.22.0', '1.23.0', '1.24.0', '1.25.0', '1.26.0'].includes(version), !['1.24.0', '1.25.0', '1.26.0'].includes(version), SAME[version])]); // these have the ways to choose a language too, so nothing is taken out
    ok(`${version}, ${what}: every step could be taken`, !b.missed?.length);
    if (b.missed?.length) console.log(b.missed);
    const same = (x) => sameIds(['1.23.0', '1.24.0', '1.25.0', '1.26.0'].includes(version) ? JSON.stringify(x ?? null) : oldWelcome(JSON.stringify(x ?? null))).replace(/Version \d+\.\d+\.\d+/g, 'Version').replace(/(\D)\d+( seconds)/g, '$1N$2').replace(/Try again in \d+:\d+/g, 'Try again').replace(/(?:\\n|\s)+/g, ' ').replace(/blob:[^"\\]*/g, 'blob');
    const first = a.log.findIndex((x, n) => same(x) !== same(b.log[n]));
    ok(`${version}, ${what}: all ${a.log.length} screens, questions and messages are the same`, first < 0 && a.log.length === b.log.length);
    if (first >= 0) console.log(a.log[first][0], gap(same(a.log[first]), same(b.log[first])));
    ok(`${version}, ${what}: the HTML is the same too`, same(a.html) === same(b.html));
    if (same(a.html) !== same(b.html)) console.log(gap(same(a.html), same(b.html)));
    ok(`${version}, ${what}: the same number of taps (${Object.values(a.taps).reduce((x, y) => x + y, 0)})`, JSON.stringify(a.taps) === JSON.stringify(b.taps));
    ok(`${version}, ${what}: the saved data is the same`, sameIds(a.text ?? '') === sameIds(b.text ?? ''));
    if (process.env.SHOW) console.log(JSON.stringify([...new Set(a.log.flatMap(([step, sheet, message]) => [message, /[.?]\n/.test(sheet) && sheet.split('\n').slice(-6).join(' / ')].filter(Boolean).map((x) => `${step}: ${x}`)))], null, 1));
    if (what === 'everyday taps, everything on' || what === 'every optional feature off') console.table(Object.fromEntries(Object.keys(a.taps).map((k) => [k, { [version]: a.taps[k], now: b.taps[k] }])));
  }
}
console.log(failed ? `${failed} failed` : 'All good');
process.exitCode = failed ? 1 : 0;
