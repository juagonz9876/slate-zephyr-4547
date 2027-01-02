// What check-access.mjs measures inside the page, and how it walks through every page, form and screen there is.
import { ES } from '../js/text-es.js';
import { TEXT } from '../js/text.js';
import { openBrowser } from './browser.mjs';
import { releases } from './releases.mjs';
import { HOME, PAYDAY, SPENDING } from './tours.mjs';

export const { state: data, passcode, backup, version } = releases.at(-1);
data.settings.reset.handledWeek = '2026-12-04'; // so there is leftover money to move

const WORDS = { en: TEXT.en, es: ES };
const topics = TEXT.en.help.groups.flatMap(([, list]) => list.map((x) => x.id)).filter((id) => id !== 'whats-new');
export const pages = ['home', 'payday', 'spending', 'history', 'owed-to-me', 'i-owe', 'plans', 'total', 'add-or-take-out', 'several-at-once', 'appearance', 'settings', 'help',
  ...['envelopes', 'features', 'security', 'start-over', 'language', 'whats-new'].map((x) => `settings/${x}`), ...data.envelopes.map((e) => `envelope/${e.id}`),
  ...data.people.flatMap((p) => ['person', 'statement', 'interest'].map((x) => `${x}/${p.id}`)), ...data.debts.map((d) => `debt/${d.id}`), ...data.plans.map((p) => `plan/${p.id}`), ...topics.map((x) => `help/${x}`)];
/** One page of each kind, for checks that are repeated many times. */
export const kinds = pages.filter((p, i) => pages.findIndex((x) => x.split('/')[0] === p.split('/')[0] && !/^(settings|help)\//.test(p)) === i || p.startsWith('settings/') || ['help/purchase', 'help/legal'].includes(p));

/** Puts `window.A` in the page. Every measuring function returns plain lists. */
const MEASURE = `${HOME}${SPENDING}${PAYDAY}window.A=(()=>{
  const cv=document.createElement('canvas').getContext('2d',{willReadFrequently:true}),known=new Map();
  const rgba=(c)=>{if(!known.has(c)){cv.clearRect(0,0,1,1);cv.fillStyle='#000';cv.fillStyle=c;cv.fillRect(0,0,1,1);const d=cv.getImageData(0,0,1,1).data;known.set(c,[d[0],d[1],d[2],d[3]/255])}return known.get(c)};
  const over=(f,b,a=f[3])=>[0,1,2].map(i=>f[i]*a+b[i]*(1-a)).concat(1);
  const light=(c)=>{const [r,g,b]=c.map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4});return .2126*r+.7152*g+.0722*b};
  const con=(a,b)=>{const [h,l]=[light(a),light(b)].sort((x,y)=>y-x);return (h+.05)/(l+.05)};
  // Everything that can be behind an element: the nearest solid color, or the colors of the page, or PHOTO.
  const behind=(el)=>{const stack=[];for(let e=el;e&&e!==document.documentElement;e=e.parentElement){const b=rgba(getComputedStyle(e).backgroundColor);if(b[3]>0){stack.push(b);if(b[3]===1)break}}
    const base=stack.at(-1)?.[3]===1?[stack.pop()]:q('#backdrop').classList.contains('photo')?['PHOTO']:(getComputedStyle(document.documentElement).getPropertyValue('--page').match(/#[0-9a-f]{6}/gi)??[]).map(rgba);
    return base.map(b=>b==='PHOTO'?b:[...stack].reverse().reduce((x,y)=>over(y,x),b))};
  const vis=(e)=>e.checkVisibility({visibilityProperty:true})&&e.getClientRects().length>0;
  const top=()=>q('#sheet').open?q('#sheet'):document.body;
  const short=(x)=>(x??'').slice(0,40).replace(/\\n/g,' / ');
  const nm=(e)=>e.tagName.toLowerCase()+(typeof e.className==='string'&&e.className?'.'+e.className.trim().replace(/\\s+/g,'.'):'');
  const FOC='button,a[href],input:not([type=hidden]),select,textarea,summary';
  const controls=()=>[...top().querySelectorAll(FOC)].filter(e=>vis(e)&&!e.matches('.offscreen'));
  const box=(e)=>/^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName)&&!/^(radio|checkbox|file|range|hidden)$/.test(e.type)&&!e.matches('.offscreen');
  const contrast=()=>{const bad=[];let n=0;const add=(what,r,need,words,e)=>{n++;if(r<need)bad.push(what+' '+r.toFixed(2)+' '+nm(e)+' '+short(words))};
    for(const e of top().querySelectorAll('*')){if(!vis(e)||e.closest('svg,script,noscript'))continue;const g=getComputedStyle(e);
      let own=[...e.childNodes].filter(x=>x.nodeType===3).map(x=>x.data).join('').trim();if(e.tagName==='SELECT')own=e.selectedOptions[0]?.text??'';
      if(box(e)&&e.tagName!=='SELECT'&&e.type!=='color'){own=e.value;if(!e.value&&e.placeholder){const p=getComputedStyle(e,'::placeholder'),f=rgba(p.color);for(const b of behind(e))add('example text',con(over(f,b,f[3]*p.opacity),b),4.5,e.placeholder,e)}}
      if(box(e)){const edge=rgba(g.borderTopColor);for(const b of [...behind(e.parentElement),...behind(e)])add('edge of a box',b==='PHOTO'?0:con(edge,b),3,'',e)}
      if(!/[\\p{L}\\p{N}›‹↑↓✕]/u.test(own)||e.closest(':disabled'))continue;
      let op=1;for(let p=e;p;p=p.parentElement)op*=getComputedStyle(p).opacity;if(op===0)continue;
      const f=rgba(g.color),size=parseFloat(g.fontSize),need=size>=24||size>=18.66&&g.fontWeight>=700?3:4.5;
      for(const b of behind(e))add('text',b==='PHOTO'?0:con(over(f,b,f[3]*op),b),need,own,e)}
    return {n,bad}};
  const small=()=>controls().map(e=>{const l=e.closest('label'),r=(l&&/radio|checkbox/.test(e.type)?l:e).getBoundingClientRect();return [e,r.width,r.height]}).filter(([e,w,h])=>w<43.99||h<43.99).map(([e,w,h])=>'only '+w.toFixed(1)+'×'+h.toFixed(1)+': '+nm(e)+' '+short(e.getAttribute('aria-label')||e.innerText||e.name));
  const said=(e)=>{const read=(x)=>x.getAttribute?.('aria-hidden')==='true'?'':x.nodeType===3?x.data:[...x.childNodes].map(read).join(' ');return (e.getAttribute('aria-label')||[...(e.labels??[])].map(read).join(' ')||(/^(BUTTON|SUMMARY|A)$/.test(e.tagName)?read(e):'')).replace(/\\s+/g,' ').trim()};
  // No name at all, an arrow in the name, or two that do different things and have the same name.
  const names=()=>{const bad=[],seen=new Map();for(const e of controls()){const name=said(e);if(!name)bad.push('no name: '+nm(e)+' '+(e.name??''));if(/[‹›↑↓✕]/.test(name))bad.push('an arrow is read out: '+name);
      if(e.type==='radio'||e.dataset.act==='entry')continue; // two payments can really be the same in every word
      const does=JSON.stringify([e.tagName,e.name??'',{...e.dataset}]);if(seen.has(name)&&seen.get(name)!==does)bad.push('the same name twice: '+name);seen.set(name,does)}return bad};
  const misfits=()=>{const bad=[],wide=innerWidth,out=document.documentElement.scrollWidth;if(out>wide+1)bad.push('the page is '+out+' wide of '+wide);
    for(const e of top().querySelectorAll('*')){if(!e.offsetParent&&getComputedStyle(e).position!=='fixed'||e.closest('.offscreen,[aria-hidden=true],svg,#toast')||/^(OPTION|INPUT)$/.test(e.tagName))continue;const r=e.getBoundingClientRect(),name=nm(e)+' '+short(e.innerText);
      if(r.width&&(r.right>wide+1||r.left<-1))bad.push('off the screen: '+name);if(e.clientWidth&&e.scrollWidth>e.clientWidth+1&&getComputedStyle(e).display!=='inline')bad.push('cut off: '+name)}
    for(const i of top().querySelectorAll('[inputmode=decimal]'))if(vis(i)&&i.value&&i.clientWidth&&i.scrollWidth>i.clientWidth+1)bad.push('cut off while typing: '+i.name+' '+i.value);
    return [...new Set(bad)]};
  // One title, and nothing that is read after something lower on the screen, unless it is in a column further to the right.
  const order=()=>{const bad=[],root=q('#sheet').open?q('#sheet'):q('#main'),titles=[...root.querySelectorAll(q('#sheet').open?'h2':'h1')].filter(vis);if(titles.length<1||!q('#sheet').open&&titles.length>1)bad.push(titles.length+' titles');
    const text=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let last=null;for(let x=text.nextNode();x;x=text.nextNode()){const p=x.parentElement;if(!x.data.trim()||!vis(p)||p.closest('[aria-hidden=true],option,textarea')||p.closest('.story .btn.main'))continue;
      const g=document.createRange();g.selectNodeContents(x);const b=g.getBoundingClientRect();if(last&&b.bottom<=last.top+2&&b.left<=last.left+2)bad.push('“'+short(x.data.trim())+'” is read after “'+last.text+'”, which is lower');last={top:b.top,left:b.left,text:short(x.data.trim())}}
    return bad};
  // Where everything is and how it looks, to compare with an older version. Payday has a new layout since 1.27.0, Spending since 1.26.0, and Home since 1.25.0, so there it is what it says. "same" names the ones to compare in full.
  const picture=(same)=>{const read=!q('#sheet').open&&factsOf(q('#main'),same);if(read){const {facts,rest,parts}=read;return [{what:facts+rest+(q('[data-form^=pay-],[data-act=pay-short],[data-act=pay-save]')?parts.replace(/ aria-label="[^"]*"/g,''):''),at:'',look:''}]}const list=[],root=q('#sheet').open?q('#sheet'):q('#main');for(const e of [...root.querySelectorAll('*'),...document.querySelectorAll('#tabs *')]){if(!vis(e)||e.closest('svg')&&e.tagName!=='svg'||e.matches('span[aria-hidden]')&&e.textContent==='‹ ')continue;const r=e.getBoundingClientRect(),g=getComputedStyle(e);
      list.push({what:nm(e)+' '+short(e.innerText),at:[r.x,r.y,r.width,r.height].map(v=>Math.round(v*2)/2).join(' '),look:[g.fontSize,g.fontWeight,g.lineHeight,g.color,g.backgroundColor,g.boxShadow,g.borderTopColor,g.borderTopWidth,g.textAlign].join('|'),pressed:e.getAttribute('aria-pressed')})}return list};
  return {contrast,small,names,misfits,order,picture,controls,said,vis,top,nm,short}})();`;

const seal = (s, photo) => `const V=await import('/js/vault.js');const K=await V.createKey('${passcode}');await put('vault',await V.seal(${JSON.stringify(JSON.stringify(s))},K));${photo ? `
  const c=document.createElement('canvas');c.width=c.height=400;const g=c.getContext('2d');for(let i=0;i<10;i++)for(let j=0;j<10;j++){g.fillStyle=(i+j)%2?'#fff':'#111';g.fillRect(i*40,j*40,40,40)}await put('photo',await V.seal(c.toDataURL('image/jpeg',.6).split(',')[1],K));` : ''}`;
const UNLOCK = `await until(()=>q('[data-unlock]')&&!q('[data-unlock]').disabled);q('#main [name=passcode]').value='${passcode}';await submit('#main form');await until(()=>q('#tabs button'));await w(500);if(q('#sheet').open)q('#sheet [data-act=close]').click();await w(100);`;

/** The app in one language, with this data or as a new phone. Things that move are switched off, so nothing is measured half way. */
export async function open(port, language, s, { photo = false, size, style = size ? `html{font-size:${size}px}` : '' } = {}) {
  const page = await openBrowser(`http://localhost:${port}/`);
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  // The text size of an iPhone reaches the app as the size of the whole page, which is what rem means.
  const ready = async () => page.run(`${MEASURE}${style ? `const s=document.createElement('style');s.textContent=${JSON.stringify(style)};document.head.append(s);await w(80);` : ''}`);
  const fresh = async (lang = language, budget = s, withPhoto = photo) => {
    await page.run(`await wipe();${lang === 'en' ? '' : `await put('language','${lang}');`}${budget ? seal(budget, withPhoto) : ''}`);
    await page.load();
    if (budget) await page.run(UNLOCK);
    await ready();
  };
  await page.load();
  await fresh();
  const KEYS = { Tab: 9, Enter: 13, Escape: 27, ' ': 32, ArrowDown: 40 };
  const press = async (key, shift = false) => {
    for (const type of ['keyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type, key, code: key === ' ' ? 'Space' : key, windowsVirtualKeyCode: KEYS[key], modifiers: shift ? 8 : 0, ...(type === 'keyDown' && { Enter: { text: '\r' }, ' ': { text: ' ' } }[key]) });
  };
  const screen = (width, height, sharp = 1) => page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: sharp, mobile: true });
  return { ...page, fresh, ready, press, screen };
}

const OPENS = ':is([data-act]):not([data-act=go],[data-act=undo],[data-act=quick],[data-act=lock],[data-act=backup],[data-act=look],[data-act=reorder],[data-act=reorder-quick],[data-act=unarchive],[data-act=language],[data-act^=story],[data-act^=in-out],[data-act=clear-search],[data-act=bring-back],[data-act^=share],[data-act^=statement],[data-act=close],[data-act=setup-again],[data-act=reset-look],[data-act=debt-back],[data-act=plan-back],[data-act=pay-save],[data-act=list-close],[data-act=more])';

/** Every page in the list, with everything on it unfolded, and one form of each kind that opens from it. Nothing is saved. Gives the number of forms. */
export async function walk(page, each, list = pages) {
  const seen = new Set();
  let forms = 0;
  const show = (p) => page.run(`if(location.hash.slice(1)!==${JSON.stringify(p)})await go(${JSON.stringify(p)});for(const d of document.querySelectorAll('#main details'))d.open=true`);
  for (const p of list) {
    await show(p);
    await each(p);
    const count = await page.run(`return document.querySelectorAll('#main ${OPENS}').length`);
    for (let i = 0; i < count; i++) {
      const kind = await page.run(`const b=document.querySelectorAll('#main ${OPENS}')[${i}];return !b||b.disabled?'':b.dataset.act+(b.dataset.dir??'')+(b.className.includes('row')?'${p.split('/')[0]}'+!!b.querySelector('.tag')+b.className.includes('void'):'')+(b.dataset.id?'id':'')`);
      if (!kind || seen.has(kind)) continue;
      seen.add(kind);
      if (await page.run(`document.querySelectorAll('#main ${OPENS}')[${i}].click();await w(130);return q('#sheet').open`)) {
        forms += 1;
        await page.run("for(const d of q('#sheet').querySelectorAll('details'))d.open=true");
        await each(`${p} > ${kind}`);
        await page.run("q('#sheet [data-act=close]')?.click();await w(60);if(q('#sheet').open)q('#sheet').close();await w(30)");
      }
      await show(p);
    }
  }
  return forms;
}

/** The two screens that say why the app can't be used here. */
export async function errorScreens(page, language, each) {
  // Not secure: encryption is missing, as on a plain http address.
  const { identifier } = await page.send('Page.addScriptToEvaluateOnNewDocument', { source: "Object.defineProperty(Crypto.prototype,'subtle',{get:()=>undefined})" });
  await page.load();
  await page.ready();
  await page.run(`await until(()=>q('h1').textContent===${JSON.stringify(WORDS[language].trouble.notSecure)})`);
  await each('not secure');
  await page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
  // Open in another tab: a budget without a passcode, and another tab saying that it has opened.
  await page.fresh(language, null);
  await page.run("while(q('.story')){q('.story .btn.main').click();await w(150)}await until(()=>q('[name=level][value=none]'));q('[name=level][value=none]').click();q('#main form').requestSubmit();await until(()=>q('[data-form=setup]'));q('[data-act=preset][data-id=simple]').click();await w(80);q('[data-form=setup]').requestSubmit();await until(()=>q('#tabs button'));await w(200)");
  await page.run(`new BroadcastChannel('budget-app').postMessage('opened');await until(()=>q('h1').textContent===${JSON.stringify(WORDS[language].trouble.elsewhere)})`);
  await each('open in another tab');
  const back = await page.run("q('[data-act=open-here]').click();await until(()=>q('#tabs button'));await w(200);return location.hash");
  return back === '' || back === '#home';
}

/** Every screen that isn't a page or a form: the welcome, the lock and the setup, the payday steps, a warning, and what shows when the data can't be opened. */
export async function otherScreens(page, language, each) {
  const { run } = page;
  await page.fresh(language, null);
  for (let i = 1; i < 5; i++) { await each(`welcome ${i}`); await run("q('.story .btn.main').click();await w(150)"); }
  await run("await until(()=>q('[name=level]'))");
  for (const level of ['none', 'short', 'strong']) { await run(`q('[name=level][value=${level}]').click();await w(80)`); await each(`lock choice, ${level}`); }
  await run("q('#main form').requestSubmit();await w(200)"); await each('lock choice, with an error');
  await run("fill('#main form',{passcode:'violet harbor maple 42',again:'violet harbor maple 42'});q('[name=understood]').checked=true;q('#main form').requestSubmit();await until(()=>q('[data-form=setup]'))");
  for (const preset of ['empty', 'simple', 'full']) { await run(`q('[data-act=preset][data-id=${preset}]').click();await w(100)`); await each(`setup, ${preset}`); }
  await run("for(const e of document.querySelectorAll('#main [type=checkbox]'))if(!e.checked)e.click();await w(100)"); await each('setup, everything ticked');
  await run("q('[data-act=add-own]').click();await w(150)"); await each('setup > your own envelope');
  await run("q('#sheet [data-act=close]').click();await w(80);q('[data-act=preset][data-id=simple]').click();await w(80);q('#main form').requestSubmit();await until(()=>q('[data-act=first-export]'))"); await each('first backup');
  await errorScreens(page, language, each);
  await page.fresh(language, data);
  await run("await go('payday');fill('#main form',{amount:'600.00'});q('#main form').requestSubmit();await w(400)"); await each('payday, how much');
  await run("const f=q('[data-form=pay-ask]');if(f){for(const i of f.querySelectorAll('input'))i.value='5';f.requestSubmit();await w(400)}"); await each('payday, check');
  await run("for(let i=0;i<3&&q('[data-act=pay-back]');i++){q('[data-act=pay-back]').click();await w(100)}fill('#main form',{amount:'10.00'});q('#main form').requestSubmit();await w(300);if(q('[data-form=pay-ask]')){q('#main form').requestSubmit();await w(300)}"); await each('payday, too small');
  await run("for(let i=0;i<9&&q('[data-act=pay-short]');i++){q('[data-act=pay-short]').click();await w(100)}"); await each('payday, after giving less');
  await run("await go('home');q('[data-act=purchase]').click();await w(200);fill('#sheet',{amount:'5000.00',note:'Made up',envelopeId:'env-spending'});q('#sheet form').requestSubmit();await w(600)"); await each('a warning');
  await run("q('#sheet [data-act=close]').click();await w(100);await go('home');q('[data-act=purchase]').click();await w(200);fill('#sheet',{amount:'1.00',note:'Made up',envelopeId:'env-savings'});q('#sheet form').requestSubmit();await until(()=>q('#toast button')||q('#sheet .pair [data-act=close]'));if(q('#sheet').open){q('#sheet form').requestSubmit();await until(()=>q('#toast button'))}await w(200)"); await each('a message with Undo');
  await run("await go('settings/security');q('[data-act=lock]').click();await w(300)"); await each('lock screen');
  await run("q('#main form').requestSubmit();await w(300)"); await each('lock screen, with an error');
  await run(`const V=await import('/js/vault.js');const {session,text}=await V.openWithPasscode(await get('vault'),'${passcode}');await put('attempts',null);await put('vault',await V.seal(JSON.stringify({...JSON.parse(text),schemaVersion:99}),session));q('#main [name=passcode]').value='${passcode}';q('#main form').requestSubmit();await until(()=>q('[data-act=try-again]'))`);
  await each('data that can’t be opened');
}
