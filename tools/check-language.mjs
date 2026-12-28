// Spanish, checked in a real browser. Run it before an upload: node tools/check-language.mjs
// Each part can run on its own, and at the same time as the others: node tools/check-language.mjs forms (or everyday, settings, setup, fit-320, fit-375, fit-390, fit-440, switch, problems or home-screen)
//   everyday, forms, settings, setup   the same taps in English and in Spanish: the same saved data, the same number of taps, and no English left on a Spanish screen
//   fit-…                              every page and form in Spanish at one width: nothing is cut off or wider than the screen
//   switch                             choosing a language: taps, every kind of lock, back and forth, a new phone, a restore, Start over, and with no internet
//   problems                           a choice that can't be read or saved, and a missing Spanish file
//   home-screen                        the small link on the lock choice to the Home Screen steps, as an iPhone's browser and as the opened icon would show it, in both languages
import { fileURLToPath } from 'node:url';
import { TEXT } from '../js/text.js';
import { ES } from '../js/text-es.js';
import { openBrowser, serve, wait } from './browser.mjs';
import { releases } from './releases.mjs';
import { END, FORMS, SETUP, STEPS, TOOLS, TOUR, everyPage, inParts, known, plainBudget } from './tours.mjs';

const PARTS = ['everyday', 'forms', 'settings', 'setup', 'fit-320', 'fit-375', 'fit-390', 'fit-440', 'switch', 'problems', 'home-screen'];
const only = process.argv[2];
if (only && !PARTS.includes(only)) throw new Error(`Choose one of ${PARTS.join(', ')}`);
const root = fileURLToPath(new URL('../', import.meta.url));
const EN = TEXT.en;
const { state: data, passcode, backup } = releases.at(-1);
data.settings.reset.handledWeek = '2026-12-04'; // so there is leftover money to move
const help = EN.help.groups.flatMap(([, list]) => list.map((x) => x.id)).filter((id) => id !== 'whats-new');

let failed = 0;
const ok = (name, good) => { console.log(good === true ? 'ok  ' : 'FAIL', name, good === true ? '' : good || ''); if (good !== true) failed += 1; };

const seal = (s) => `const V=await import('/js/vault.js');await put('vault',await V.seal(${JSON.stringify(JSON.stringify(s))},await V.createKey('${passcode}')));`;
const UNLOCK = `await until(()=>q('[data-unlock]')&&!q('[data-unlock]').disabled);q('#main [name=passcode]').value='${passcode}';await submit('#main form');await until(()=>q('#tabs button'));await w(400);if(q('#sheet').open)q('#sheet [data-act=close]').click();await w(100);`;

/** Opens the app in one language, with this data or as a new phone. */
async function open(port, language, s) {
  const page = await openBrowser(`http://localhost:${port}/`);
  await page.load();
  if (language !== 'en') await page.run(`await put('language','${language}')`);
  if (s) await page.run(seal(s));
  await page.load();
  if (s) await page.run(UNLOCK);
  return page;
}

// ---------- The same taps in both languages ----------

/** Turns the few Spanish words that are saved, such as "Día de pago" as a note, into the English ones. */
function inEnglish(text) {
  const pairs = [...Object.entries(EN.notes).filter(([, v]) => typeof v === 'string').map(([k, v]) => [ES.notes[k], v]), ...['names', 'categories'].flatMap((g) => Object.keys(EN.setup[g]).map((k) => [ES.setup[g][k], EN.setup[g][k]])),
    [ES.setup.examplePayout, EN.setup.examplePayout], [ES.sample, EN.sample]];
  for (const [es, en] of pairs) text = text.replaceAll(`"${es}"`, `"${en}"`);
  const full = ES.notes.paydayFull('');
  const name = (x) => pairs.find(([es]) => es === x)?.[1] ?? x;
  return text.replace(new RegExp(`"${full}([^"]*)"`, 'g'), (all, x) => `"${EN.notes.paydayFull(name(x))}"`);
}
const sameIds = (text) => {
  const seen = new Map();
  return text.replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'time').replace(/\b[a-z]+-[a-z0-9]{8}-[a-z0-9]{7,}\b/g, (id) => { if (!seen.has(id)) seen.set(id, `id${seen.size}`); return seen.get(id); });
};
const ENGLISH = /\b(?:the|your|you|and|with|from|this|that|envelopes?|purchases?|save[ds]?|cancel|back|next|settings|payday|spending|balance|amount|today|yesterday|delete[ds]?|week|month|owe[sd]?|paid|left|add(?:ed)?|take|taken|choose|passcode|enter|must|can’t|try again|jan|apr|aug|dec|mon|tue|wed|thu|fri|sat|sun)\b/i;
// Words typed by the check or saved in the made-up data, and the names that stay in English.
const typed = new Set([...JSON.stringify([data, plainBudget()]).matchAll(/"(?:note|name|text)":"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]).filter((x) => ENGLISH.test(x)).sort((a, b) => b.length - a.length));
const leftOver = (screen) => { let x = screen; for (const name of typed) x = x.replaceAll(name, ''); return x.split('\n').filter((line) => ENGLISH.test(line) && !/“password”|\(.*\)\.$/.test(line)); };

async function compare(what, start, steps, port) {
  const results = await Promise.all(['en', 'es'].map(async (language) => {
    const page = await open(port, language, start);
    try {
      const out = await page.run(known(steps, { passcode, backup }));
      return { ...out, errors: page.errors };
    } finally { await page.close(); }
  }));
  const [a, b] = results;
  ok(`${what}: every step could be taken in both`, !a.missed?.length && !b.missed?.length ? true : [a.missed, b.missed]);
  ok(`${what}: the same saved data`, sameIds(a.text) === inEnglish(sameIds(b.text)) ? true : gap(sameIds(a.text), inEnglish(sameIds(b.text))));
  ok(`${what}: the same number of taps (${Object.values(a.taps).reduce((x, y) => x + y, 0)})`, JSON.stringify(a.taps) === JSON.stringify(b.taps) ? true : [a.taps, b.taps]);
  const english = [...new Set(b.log.flatMap(([step, ...parts]) => parts.flatMap(leftOver).map((line) => `${step}: ${line}`)))];
  ok(`${what}: no English on ${b.log.length} Spanish screens, questions and messages`, english.length ? english : true);
  ok(`${what}: no page errors`, a.errors.length + b.errors.length ? [...a.errors, ...b.errors] : true);
}
const gap = (a, b) => { const i = a.split('').findIndex((x, n) => x !== b[n]); return [a.slice(Math.max(0, i - 80), i + 120), b.slice(Math.max(0, i - 80), i + 120)]; };

// ---------- Fit ----------

/** Lists what doesn't fit: wider than the screen, or cut off inside its own box. */
const MISFITS = `const misfits=()=>{const bad=[],top=q('#sheet').open?q('#sheet'):document.body,wide=innerWidth;if(document.documentElement.scrollWidth>wide)bad.push('the page is '+document.documentElement.scrollWidth+' wide');
  for(const e of top.querySelectorAll('*')){if(!e.offsetParent||e.closest('.offscreen,[aria-hidden=true],svg')||/^(OPTION|INPUT)$/.test(e.tagName))continue;const r=e.getBoundingClientRect(),name=(e.className||e.tagName)+' '+(e.innerText||'').slice(0,50).replace(/\\n/g,' / ');
    if(r.width&&(r.right>wide+1||r.left<-1)&&getComputedStyle(e).position!=='fixed'&&!e.closest('#toast'))bad.push('off the screen: '+name);
    if(e.clientWidth&&e.scrollWidth>e.clientWidth+1&&getComputedStyle(e).display!=='inline')bad.push('cut off: '+name)}
  for(const b of document.querySelectorAll('#tabs button')){const s=b.querySelector('span')??b;if(s.getClientRects().length>1||s.offsetHeight>30&&s!==b)bad.push('two lines in the bar: '+b.innerText)}
  for(const s of top.querySelectorAll('select')){const c=document.createElement('canvas').getContext('2d'),g=getComputedStyle(s);c.font=g.fontWeight+' '+g.fontSize+' '+g.fontFamily;const room=s.clientWidth-parseFloat(g.paddingLeft)-parseFloat(g.paddingRight);const need=c.measureText(s.selectedOptions[0]?.text??'').width;if(s.offsetParent&&need>room+1)bad.push('the choice is cut off: '+s.selectedOptions[0].text)}
  return [...new Set(bad)]};`;

const pages = ['home', 'payday', 'spending', 'history', 'owed-to-me', 'i-owe', 'plans', 'total', 'add-or-take-out', 'several-at-once', 'appearance', 'settings', 'help', ...['envelopes', 'features', 'security', 'start-over', 'language', 'whats-new'].map((x) => `settings/${x}`),
  ...data.envelopes.map((e) => `envelope/${e.id}`), ...data.people.flatMap((p) => ['person', 'statement', 'interest'].map((x) => `${x}/${p.id}`)), ...data.debts.map((d) => `debt/${d.id}`), ...data.plans.map((p) => `plan/${p.id}`), ...help.map((x) => `help/${x}`)];

/** Every page, and every sheet that a button on it opens. Sheets are closed again without saving. */
const LOOK = `${MISFITS}const found=[];let sheets=0,seen=0;const check=(where)=>{seen++;for(const x of misfits())found.push(where+': '+x)};
  const s0=await get('vault');const act='[data-act]:not([data-act=go],[data-act=undo],[data-act=quick],[data-act=lock],[data-act=backup],[data-act=look],[data-act=reorder],[data-act=unarchive],[data-act=language],[data-act^=story],[data-act^=in-out],[data-act=clear-search],[data-act=bring-back],[data-act^=share],[data-act^=statement],[data-act=close],[data-act=setup-again],[data-act=reset-look],[data-act=debt-back],[data-act=plan-back])'; // these save right away, or leave the page
  const kinds=new Set(),saves=[];let last=JSON.stringify(s0);
  for(const p of PAGES){await go(p);check(p);for(const d of document.querySelectorAll('#main details'))d.open=true;check(p+', opened');
    for(let i=0;i<document.querySelectorAll('#main '+act).length;i++){const b=document.querySelectorAll('#main '+act)[i];if(!b||b.disabled)continue;const kind=b.dataset.act+(b.dataset.dir??'')+(b.dataset.kind??'')+(b.className.includes('row')?p.split('/')[0]:'')+(b.dataset.id?'id':'');if(kinds.has(kind))continue;kinds.add(kind);
      b.click();await w(120);if(q('#sheet').open){sheets++;check(p+' > '+b.dataset.act);for(const m of q('#sheet').querySelectorAll('select'))for(const o of [...m.options].slice(0,8)){m.value=o.value;m.dispatchEvent(new Event('input',{bubbles:true}));m.dispatchEvent(new Event('change',{bubbles:true}));for(const x of misfits())found.push(p+' > '+b.dataset.act+' > '+o.text+': '+x)}
        q('#sheet [data-act=close]')?.click();await w(60);if(q('#sheet').open)q('#sheet').close()}
      const now=JSON.stringify(await get('vault'));if(now!==last){saves.push(p+' > '+kind);last=now}if(location.hash.slice(1)!==p)await go(p)}}
  return {found:[...new Set(found)],sheets,seen,saves};`;

async function fit(width, port) {
  const height = { 320: 568, 375: 667, 390: 844, 440: 956 }[width];
  const page = await open(port, 'es', data);
  try {
    await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
    const r = await page.run(LOOK.replace('PAGES', JSON.stringify(pages)));
    ok(`${width} wide: ${r.seen} pages and ${r.sheets} forms fit`, r.found.length ? r.found : r.sheets > 20 || r.sheets);
    ok(`${width} wide: looking saved nothing`, r.saves.length ? r.saves : true);
    // Before there is a budget: the welcome, the lock and the setup.
    const story = [];
    for (const language of ['en', 'es']) {
      await page.run(`await wipe();await put("language","${language}")`);
      await page.load();
      for (let i = 0; i < 4; i++) {
        story.push(...await page.run(`${MISFITS}const bad=misfits().map(x=>'${language} welcome ${i + 1}: '+x);const b=q('.story .btn.main').getBoundingClientRect();if(b.bottom>innerHeight&&${width >= 375 || i === 3})bad.push('${language} welcome ${i + 1}: the button is at '+b.bottom+' of '+innerHeight);if(${i}<3)q('.story .btn.main').click();else q('.story .btn.main').click();await w(300);return bad`));
      }
    }
    story.push(...await page.run(`${MISFITS}const bad=[];for(const l of ['strong','short','none']){q('[name=level][value='+l+']').click();await w(80);bad.push(...misfits().map(x=>'lock '+l+': '+x))}q('[data-form=first-passcode]').requestSubmit();await until(()=>q('[data-form=setup]'));
      for(const b of [...document.querySelectorAll('[data-act=preset]')]){q('[data-act=preset][data-id='+b.dataset.id+']').click();await w(80);bad.push(...misfits().map(x=>'setup '+b.dataset.id+': '+x))}return bad`));
    ok(`${width} wide: the welcome in both languages, the lock and the setup fit${width >= 375 ? ', and each welcome button shows without scrolling' : ', and the last welcome button shows without scrolling'}`, story.length ? story : true);
    ok(`${width} wide: no page errors`, page.errors.length ? page.errors : true);
  } finally { await page.close(); }
}

// ---------- Choosing a language ----------

const TAP = `let n=0;const tap=async(s)=>{const el=q(s);if(!el)throw new Error('nothing to tap at '+s);n++;el.click();await w(120)};`;
async function switching(port, server) {
  const page = await open(port, 'en', data);
  const { run, load } = page;
  const settled = async (test) => { for (let i = 0; i < 150; i++) { await wait(100); try { if (await run(`return ${test}`)) return true; } catch { /* reloading */ } } return false; };
  const vault = () => run("return JSON.stringify(await get('vault'))");
  /** Chooses a language in Settings and waits until the app has reopened. Gives the taps, and whether the lock screen came. */
  const choose = async (to) => {
    await run(`window.before=true;await go('home');${TAP}await tap('#tabs [data-to=settings]');await tap('[data-to="settings/language"]');n++;setTimeout(()=>q('[data-act=language][data-to=${to}]').click(),50);if(n!==3)throw new Error('taps: '+n)`);
    const opened = await settled(`!window.before&&!!q('#main h1')&&document.documentElement.lang==='${to}'`);
    await wait(400);
    return opened && (await run("return !!q('[data-unlock]')") ? 'locked' : 'open');
  };
  try {
    ok('nobody gets a language record without choosing', await run("return await get('language')===null||await get('language')===undefined"));
    for (const lockAfter of [5, 60, 'now', 'old']) {
      const s = { ...data, settings: { ...data.settings, lockAfter } };
      await run(`await wipe();${seal(s)}`); await load(); await run(UNLOCK);
      const was = await vault();
      const stays = typeof lockAfter === 'number';
      for (const to of ['es', 'en', 'es', 'en']) {
        const got = await choose(to);
        ok(`lock again after ${lockAfter}: to ${to} in 3 taps${stays ? ', without the passcode' : ', and the passcode is asked once'}`, got === (stays ? 'open' : 'locked') || got);
        if (!stays) await run(UNLOCK);
        ok(`lock again after ${lockAfter}: back in Settings, in ${to}`, await run(`return location.hash==='#settings'&&q('h1').textContent==='${to === 'es' ? ES.nav.settings : EN.nav.settings}'`));
      }
      ok(`lock again after ${lockAfter}: the saved budget is exactly the same after switching four times`, await vault() === was);
    }
    // The language is the phone's: a restore and Start over leave it alone.
    await run(`await wipe();${seal(data)}`); await load(); await run(UNLOCK); await choose('es');
    if (await run("return !!q('[data-unlock]')")) await run(UNLOCK);
    await run(`await go('settings/security');give('[data-restore]',new File([${JSON.stringify(JSON.stringify(backup))}],'b.json'));await until(()=>q('#sheet [name=passcode]'));q('#sheet [name=passcode]').value='${passcode}';await submit('#sheet form');await until(()=>q('#sheet-title').textContent===${JSON.stringify(ES.backups.replaceTitle)});q('#sheet form').requestSubmit();await until(()=>q('#toast').textContent===${JSON.stringify(ES.backups.restored)})`);
    ok('an old backup made in English opens in Spanish, and the app stays in Spanish', await run("return await get('language')==='es'&&document.documentElement.lang==='es'"));
    await run("await go('settings/start-over');q('[data-act=reset]').click();await w(200);q('#sheet form').requestSubmit();await w(600)");
    await load();
    ok('Start over keeps Spanish', await run("return document.documentElement.lang==='es'"));

    // A new person who taps the small link: one tap more than in English, for each kind of lock.
    const secret = { strong: 'palabras inventadas para probar', short: '482915' };
    const newPerson = (level) => `${TAP}while(q('.story'))await tap('.story .btn.main');await until(()=>q('[data-form=first-passcode]'));if('${level}'!=='strong')await tap('[name=level][value=${level}]');
      if('${level}'!=='none'){await tap('[name=passcode]');fill('#main',{passcode:'${secret[level]}'});await tap('[name=again]');fill('#main',{again:'${secret[level]}'});await tap('[name=understood]')}
      await tap('[data-form=first-passcode] .btn.main');await until(()=>q('[data-form=setup]'));await tap('[data-act=preset][data-id=simple]');await tap('[data-form=setup] .btn.main');
      if('${level}'==='strong'){await until(()=>q('[data-act=first-export]'));await tap('[data-act=first-export]');await until(()=>q('[data-act=first-finish]')&&!q('[data-act=first-finish]').disabled);await tap('[data-act=first-finish]')}
      await until(()=>q('#tabs button'));await w(200);if(!txt().includes(${JSON.stringify(ES.homePage.left)}))throw new Error('not on Home');return n;`;
    for (const [level, english] of [['strong', 12], ['short', 11], ['none', 8]]) {
      await run('await wipe()'); await load();
      await run("window.before=true;setTimeout(()=>q('.story [data-act=language][data-to=es]').click(),50)");
      ok(`new user, ${level}: the link on the first welcome screen opens the welcome in Spanish`, await settled("!window.before&&!!q('.story')&&document.documentElement.lang==='es'&&q('.story').dataset.story==='0'"));
      const taps = 1 + await run(newPerson(level));
      ok(`new user, ${level}: reaches Home in Spanish in ${taps} taps, 1 more than in English`, taps === english + 1 || taps);
    }
    await run('await wipe()'); await load();
    await run("q('[data-act=story-end]').click();await until(()=>q('[data-form=first-passcode]'));await until(()=>get('welcomed'));window.before=true;setTimeout(()=>q('.language [data-to=es]').click(),50)");
    ok('the link on the lock choice screen opens that screen in Spanish', await settled(`!window.before&&q('h1')?.textContent===${JSON.stringify(ES.setup.lockTitle)}`));
    await run("window.before=true;setTimeout(()=>q('.language [data-to=en]').click(),50)");
    ok('and its English link goes back', await settled(`!window.before&&q('h1')?.textContent===${JSON.stringify(EN.setup.lockTitle)}`));

    // With no internet: the server is really stopped.
    await run(`await wipe();${seal({ ...data, settings: { ...data.settings, lockAfter: 60 } })}await navigator.serviceWorker.ready;await until(async()=>(await caches.keys()).length===1);await w(500)`);
    await load();
    await server.stop();
    await load(); await run(UNLOCK);
    ok('offline: choosing Spanish works', await choose('es') === 'open');
    ok('offline: a purchase is saved in Spanish', await run(`await go('home');q('[data-act=purchase]').click();await until(()=>q('#sheet [name=amount]'));fill('#sheet',{amount:'0.01',note:'x'});q('#sheet form').requestSubmit();await until(()=>q('#toast').textContent.startsWith(${JSON.stringify(ES.forms.purchaseSaved)})||q('#sheet .pair'));if(q('#sheet').open)q('#sheet form').requestSubmit();await until(()=>q('#toast').textContent.startsWith(${JSON.stringify(ES.forms.purchaseSaved)}));return true`));
    ok('offline: choosing English works', await choose('en') === 'open');
    const real = page.errors.filter((e) => !/sw\.js|Offline mode|ServiceWorker/i.test(e));
    ok('no page errors', real.length ? real : true);
  } finally { await page.close(); }
}

// ---------- When something goes wrong ----------

async function problems(port) {
  const page = await open(port, 'es', data);
  const { run, load, send } = page;
  try {
    await send('Network.enable');
    const vault = await run("return JSON.stringify(await get('vault'))");
    const opensIn = async (language, name) => {
      await load(); await run(UNLOCK);
      const title = { en: EN, es: ES }[language].nav.settings;
      ok(`${name}: the app opens in ${language === 'en' ? 'English' : 'Spanish'}, and the budget is not touched`, await run(`await go('settings');return q('h1').textContent==='${title}'&&document.documentElement.lang==='${language}'&&JSON.stringify(await get('vault'))===${JSON.stringify(vault)}`));
    };
    for (const value of ["'xx'", "{es:true}", '7', "''", "'ES'", 'null']) { await run(`await put('language',${value})`); await opensIn('en', `the choice is ${value}`); }
    await run("await put('language','es')");
    await opensIn('es', 'the choice is Spanish');
    const breaking = async (source, then) => { const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source }); await then(); await send('Page.removeScriptToEvaluateOnNewDocument', { identifier }); };
    await breaking("const g=IDBObjectStore.prototype.get;IDBObjectStore.prototype.get=function(k){if(k==='language')throw new Error('made up');return g.call(this,k)}", () => opensIn('en', 'the choice can’t be read'));
    await send('Network.setBypassServiceWorker', { bypass: true });
    await send('Network.setBlockedURLs', { urls: ['*text-es.js*'] });
    await opensIn('en', 'the Spanish file is missing');
    await send('Network.setBlockedURLs', { urls: [] });
    await send('Network.setBypassServiceWorker', { bypass: false });
    await opensIn('es', 'and once it is back');
    for (const [from, to, words] of [['es', 'en', ES], ['en', 'es', EN]]) {
      await run(`await put('language','${from}')`);
      await breaking("const p=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(v,k){if(k==='language')throw new Error('made up');return p.call(this,v,k)}", async () => {
        await load(); await run(UNLOCK);
        ok(`the choice can’t be saved, in ${from}: a clear message, and nothing changes`, await run(`await go('settings/language');q('[data-act=language][data-to=${to}]').click();await until(()=>q('#toast').textContent===${JSON.stringify(words.trouble.notSaved)});await w(500);return await get('language')==='${from}'&&document.documentElement.lang==='${from}'&&location.hash==='#settings/language'&&!q('[data-act=language][data-to=${to}]').disabled&&JSON.stringify(await get('vault'))===${JSON.stringify(vault)}`));
      });
      await load(); // so the page works normally again
    }
    const other = page.errors.filter((e) => !/made up|Opening in English|Failed to fetch dynamically/.test(e));
    ok('no other page errors', other.length ? other : true);
  } finally { await page.close(); }
}

// ---------- The link to the Home Screen steps ----------

/** Browsers on an iPhone have `navigator.standalone`. Here it is made up: false in the browser, true from the icon. */
async function homeScreenLink(port, server) {
  const page = await open(port, 'en');
  const { run, load, send, errors } = page;
  const LINK = '#main [data-act=home-screen]';
  let made = null;
  const pretend = async (value) => {
    if (made) await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: made });
    made = value === undefined ? null : (await send('Page.addScriptToEvaluateOnNewDocument', { source: `Object.defineProperty(navigator,'standalone',{get:()=>${value}})` })).identifier;
  };
  const press = async (key, code) => { for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: code, ...(key === 'Enter' && type === 'keyDown' ? { text: '\r' } : {}) }); await wait(200); };
  const everything = "JSON.stringify([await dbDo('readonly',s=>s.getAllKeys()),await dbDo('readonly',s=>s.getAll())])";
  const shown = `return !!q('${LINK}')`;
  const lockChoice = "if(q('.story')){q('[data-act=story-end]').click()}await until(()=>q('[data-form=first-passcode]'));await until(()=>get('welcomed'));";
  try {
    for (const [language, words] of [['en', EN], ['es', ES]]) {
      const topic = words.help.groups[0][1].find((x) => x.id === 'home-screen');
      const fresh = `await wipe();${language === 'es' ? "await put('language','es');" : ''}`;
      await pretend(false);
      await run(fresh); await load();
      const onStory = await run(`const seen=[];for(;;){seen.push(!!q('[data-act=home-screen]'));const b=q('.story .btn.main');const last=b.matches('[data-act=story-end]');b.click();await w(100);if(last)break}return seen.join()`);
      ok(`${language}: the link is on none of the four welcome screens`, onStory === 'false,false,false,false' || onStory);
      ok(`${language}: in an iPhone's browser the lock choice has the link, with the topic's title`, await run(`${lockChoice}return q('${LINK}')?.innerText===${JSON.stringify(topic.title)}`));
      await load();
      ok(`${language}: also when the page is opened again`, await run(`${lockChoice}${shown}`));
      const r = await run(`fill('#main',{passcode:'made up words'});const was=${everything};q('${LINK}').click();await w(300);const text=q('#sheet').innerText,lines=[...document.querySelectorAll('#sheet li')].map(e=>e.innerText);const open=q('#sheet').open;q('#sheet [data-act=close]').click();await w(150);
        return {open,title:text.startsWith(${JSON.stringify(topic.title)}),lines,closed:!q('#sheet').open,typed:q('#main [name=passcode]').value,same:was===${everything}}`);
      ok(`${language}: it opens the topic's six steps and six notes, word for word`, r.open && r.title && JSON.stringify(r.lines) === JSON.stringify([...topic.steps, ...topic.notes]) || r.lines);
      ok(`${language}: closing it goes back, keeps what was typed and saved nothing`, r.closed && r.typed === 'made up words' && r.same || r);
      await run(`q('${LINK}').focus()`); await press('Enter', 13);
      const byKey = await run("return q('#sheet').open&&q('#sheet').contains(document.activeElement)");
      await press('Escape', 27);
      ok(`${language}: the keyboard opens and closes it, and focus returns to the link`, byKey && await run(`return !q('#sheet').open&&document.activeElement===q('${LINK}')`));
      for (const [width, height] of [[320, 568], [375, 667], [390, 844], [440, 956]]) {
        await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
        const bad = await run(`${MISFITS}await w(100);const bad=misfits();const b=q('${LINK}').getBoundingClientRect(),c=q('.language [data-act=language]').getBoundingClientRect();if(b.right>c.left)bad.push('the links touch');if(b.height<44)bad.push('the link is only '+b.height+' high');q('${LINK}').click();await w(300);bad.push(...misfits().map(x=>'steps: '+x));q('#sheet [data-act=close]').click();await w(100);return bad`);
        ok(`${language}: the link and the steps fit at ${width} wide`, bad.length ? bad : true);
      }
      await send('Emulation.setDeviceMetricsOverride', { width: 440, height: 956, deviceScaleFactor: 1, mobile: true });
      const count = await run("let n=0;const tap=async(s)=>{n++;q(s).click();await w(100)};await tap('[name=level][value=none]');await tap('[data-form=first-passcode] .btn.main');await until(()=>q('[data-form=setup]'));await tap('[data-act=preset][data-id=simple]');await tap('[data-form=setup] .btn.main');await until(()=>q('#tabs button'));await w(200);return n");
      ok(`${language}: with the link there, going on takes the same 4 taps from the lock choice`, count === 4 || count);
      ok(`${language}: once there is a budget the link is nowhere, also not in the replayed welcome`, await run("const seen=[];for(const p of ['home','settings','settings/security','settings/start-over','welcome','help']){await go(p);seen.push(!!q('[data-act=home-screen]'))}return !seen.includes(true)"));
      ok(`${language}: Help shows the same steps`, await run(`await go('help/home-screen');return JSON.stringify([...document.querySelectorAll('#main li')].map(e=>e.innerText))===${JSON.stringify(JSON.stringify([...topic.steps, ...topic.notes]))}`));
      await run(`await wipe();${seal(data)}`); await load();
      ok(`${language}: not on the lock screen`, !(await run(shown)));
      await run(fresh); await load();
      ok(`${language}: not on the lock choice after opening a backup`, await run(`${lockChoice}give('[data-restore]',new File([${JSON.stringify(JSON.stringify({ ...backup, level: 'backup' }))}],'b.json'));await until(()=>q('#sheet [name=passcode]'));q('#sheet [name=passcode]').value='${passcode}';await submit('#sheet form');await until(()=>q('h1').textContent===${JSON.stringify(words.setup.restoredTitle)});return !q('[data-act=home-screen]')`));
      for (const [value, name] of [[true, 'opened from its icon'], [undefined, 'on a computer or another phone']]) {
        await pretend(value); await run(fresh); await load();
        ok(`${language}: ${name}, there is no link`, await run(`${lockChoice}return !q('${LINK}')&&!!q('.language [data-act=language]')`));
      }
    }
    // With no internet: the server is really stopped.
    await pretend(false); await run('await wipe()'); await load();
    await run("await navigator.serviceWorker.ready;await until(async()=>(await caches.keys()).length===1);await w(500)");
    await server.stop(); await load();
    ok('offline: the link and its steps open', await run(`${lockChoice}q('${LINK}').click();await w(300);return document.querySelectorAll('#sheet li').length===12`));
    const real = errors.filter((e) => !/sw\.js|Offline mode|ServiceWorker/i.test(e));
    ok('no page errors', real.length ? real : true);
  } finally { await page.close(); }
}

const JOBS = {
  everyday: async (port) => { await compare('everyday taps, everything on', data, STEPS, port); await compare('every page', data, everyPage(data), port); await compare('every optional feature off', plainBudget(), TOUR, port); },
  forms: (port) => compare('every form, question and error', data, inParts(FORMS, null, 'amount to offer'), port),
  settings: (port) => compare('every setting, passcode, backup and look', data, inParts(FORMS, 'amount to offer'), port),
  setup: (port) => compare('the first setup', null, SETUP, port),
  ...Object.fromEntries([320, 375, 390, 440].map((width) => [`fit-${width}`, (port) => fit(width, port)])),
  switch: switching,
  problems,
  'home-screen': homeScreenLink,
};
for (const part of PARTS.filter((p) => !only || p === only)) {
  const port = 8400 + PARTS.indexOf(part);
  const server = await serve(root, port);
  try { await JOBS[part](port, server); } catch (error) { ok(`${part} finished`, String(error.stack).slice(0, 700)); } finally { await server.stop(); }
}
console.log(failed ? `${failed} failed` : 'All good');
process.exitCode = failed ? 1 : 0;
