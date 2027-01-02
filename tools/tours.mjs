// The taps that check-off.mjs and check-language.mjs make in a real browser: everyday actions, every page, every form, question and error, and the first setup.
// They find buttons by what they do and never by their words, so they work in any language.
import { addPurchase, deposit, saveQuickAdd } from '../js/engine.js';
import { newBudget } from '../js/seed.js';

// In the steps, PASS stands for the passcode of the saved data, and BACKUP for its backup file. `known()` fills them in.
/**
 * What Home says and offers, read from its old layout (up to 1.24.0) or its new one (since 1.25.0), so the two can be compared fact by fact.
 * `facts` has every amount, date, name, button and message, without ids. `parts` is the HTML that has to be the same letter for letter. `rest` has any other text there is, so nothing can be added unseen.
 */
export const HOME = `const homeOf=(root)=>{
  const all=(s,e=root)=>[...e.querySelectorAll(s)],clean=(x)=>x.replace(/›/g,'').replace(/\\s+/g,' ').trim(),say=(e)=>e?clean(e.textContent):null,bad=(e)=>!!e?.classList.contains('bad');
  const old=root.querySelector('.hero'),f={title:say(root.querySelector('h1')),big:null,low:false,spent:null,until:null,next:null,from:null,counted:null};
  const tiles=all('.envelope').map(e=>[say(e.querySelector('.name')),say(e.querySelector('.amount')),bad(e.querySelector('.amount'))]);
  const big=root.querySelector('.big');f.low=bad(big);
  if(old){f.big=say(big);for(const p of all(':scope>p',old)){const x=say(p);let m;if(m=x.match(/^(?:Until|Hasta:) (.*)\\. (?:Spent so far|Gastado hasta ahora): (.*)$/))[,f.until,f.spent]=m;else if(m=x.match(/^(?:Next payday|Próximo día de pago): (.*)$/))f.next=m[1];else if(m=x.match(/^(?:From|De) (.*)$/))f.from=m[1];else f.about=x}
    const parts=all('.parts li',old);if(parts.length){f.from=parts.map(e=>say(e.firstElementChild).replace(/^\\S+ /,'')).join(', ');f.counted=parts.map(e=>[say(e.firstElementChild).replace(/^\\S+ /,''),say(e.lastElementChild),bad(e.lastElementChild)])}
  }else if(root.querySelector('.summary')){const [read,seen]=big?[...big.children].map(say):[null,null];f.big=read===seen?read:[read,seen];
    for(const p of all('.facts p')){const [name,value]=[...p.children].map(say);if(/^(?:Spent so far|Gastado hasta ahora)$/.test(name))f.spent=value;else if(/^(?:Next payday|Próximo día de pago)$/.test(name))f.next=value;else f.unknown=name}
    const day=all('.summary>p.small').map(say)[0],m=day?.match(/^(?:Day|Día) (\\d+) (?:of|de) (\\d+), (?:until|hasta)(?: el)? (.*)$/);if(day)f.until=m&&+m[1]>=1&&+m[1]<=+m[2]?m[3]:day;const about=root.querySelector('.summary>p:not(.small)');if(about)f.about=say(about);
    f.from=say(root.querySelector('.from p'))?.replace(/^(?:From|De) /,'')??null;const names=f.from===null?[]:tiles.filter(([n])=>(', '+f.from+', ').includes(', '+n+', '));if(names.length>1)f.counted=names}
  if(f.until)f.until=f.until.toLowerCase();
  const kind=(e)=>{const {touched,id,...d}=e.dataset;return JSON.stringify([d,say(e)])};
  f.buttons=all('button').map(kind).sort();f.tiles=tiles;f.headings=all('h2').map(say).filter(x=>!/^(?:Debts and totals|Deudas y totales)$/.test(x));f.messages=all('.notice').map(e=>[e.className,say(e)]);f.cards=all('.card').map(say);
  const left=root.cloneNode(true);all('h1,h2,.big,.hero>p,.parts,.facts,.summary>p,.from p,button,.notice,.envelopes,.card',left).forEach(e=>e.remove());
  const rows=all('.rows').filter(e=>e.querySelector('[data-act=entry]')).map(e=>e.innerHTML);
  return {facts:JSON.stringify(f),parts:[...all('.notice').map(e=>e.outerHTML),...all('.quick,.envelopes').map(e=>e.innerHTML),...rows].join('\\n'),rest:clean(left.textContent)}};`;
/**
 * The same for Spending, from its old layout (up to 1.25.0) or its new one (since 1.26.0). In the new one the day is in a heading, so it is put back on each purchase: after that the rows have to be the same letter for letter.
 * `wrong` says where the parts of the page disagree: every total has to be the sum of what is under it.
 */
export const SPENDING = `const spendingOf=(root)=>{
  const all=(s,e=root)=>[...e.querySelectorAll(s)],clean=(x)=>x.replace(/\\s+/g,' ').trim(),say=(e)=>e?clean(e.textContent):null,bad=(e)=>!!e?.classList.contains('bad'),cents=(x)=>Math.round(Number(x.replace(/[$,]/g,'').replace('−','-'))*100),sum=(list)=>list.reduce((n,x)=>n+x,0);
  const f={wrong:[]},now=root.querySelector('.spend'),left=root.cloneNode(true),one=(e)=>e?[say(e.querySelector('.icon')),e.querySelector('.icon')?.getAttribute('style'),say(e.querySelector('.grow')),say(e.querySelector('strong')),bad(e.querySelector('strong'))]:null;
  const menu=root.querySelector('[data-filter=period]'),results=root.querySelector('#spending-results'),card=(e)=>[say(e.querySelector('span')),e.querySelector('.num')?.textContent];
  f.filters=all('[data-filter]').map(e=>[e.dataset.filter,say(e.closest('label').querySelector('span')),e.placeholder??'',e.value,[...e.options??[]].map(o=>[o.value,say(o)])]).sort();
  f.buttons=all('button:not([data-act=entry])').map(e=>JSON.stringify([{...e.dataset},say(e)])).sort();f.moved=say(root.querySelector('[data-act=undo-leftover]')?.closest('.card').querySelector('.grow'));
  f.newest=say(results.querySelector('p.center'));f.nothing=say(results.querySelector('.card.muted'));let rows;
  if(now){const [read,seen]=[...root.querySelector('.big').children].map(say);f.total=read===seen?read:[read,seen];f.label=say(root.querySelector('h1'));f.main=one(root.querySelector('.main-envelope'));
    f.week=menu?say(menu.options[0]).match(/\\((.*)\\)$/)[1]:null;f.period=say(root.querySelector('.range'));
    f.kinds=all('.kinds li').map(e=>[say(e.querySelector('.name')),say(e.querySelector('.num')),e.querySelector('.dot').getAttribute('style')]);
    const more=root.querySelector('.summary .more');if(more){const under=all('li .num',more).map(e=>cents(say(e))),head=say(more.querySelector('summary'));if(head.match(/^\\d+/)?.[0]!==String(under.length)||cents(say(more.querySelector('summary .num')))!==sum(under))f.wrong.push('more: '+head)}
    if(all('.stripe i').map(e=>e.getAttribute('style').split(';')[0]).join()!==f.kinds.map(x=>x[2]).join())f.wrong.push('stripe');
    let day=null,listed=0;const days=[],copy=results.cloneNode(true);for(const e of all('.rows>li',copy)){if(e.matches('.day')){day={name:say(e.querySelector('h3')),total:cents(say(e.querySelector('.num'))),sum:0,n:0};days.push(day);e.remove();continue}
      if(!day){f.wrong.push('no day');break}day.n++;listed++;day.sum-=cents(say(e.querySelector('.row>.num')));const text=e.querySelector('.sub').firstChild;text.data=day.name+(text.data.trim()?' · ':'')+text.data}
    for(const d of days)if(!d.n||d.sum!==d.total)f.wrong.push(d.name+': '+d.total+' but '+d.sum);if(new Set(days.map(d=>d.name)).size!==days.length)f.wrong.push('a day twice');
    if(!f.newest&&sum(days.map(d=>d.total))!==cents(read))f.wrong.push('days and total');rows=copy;
    f.headings=all('h2').map(say);left.querySelectorAll('.summary,.kinds,.day,.offscreen').forEach(e=>e.remove());
  }else{const cards=[...root.children].filter(e=>e.matches('.card')),box=results.querySelector('.card');f.total=say(box.querySelector('.num'));f.label=say(box.querySelector('span'));f.main=one(cards.find(e=>e.querySelector('.icon')));f.week=say(cards.find(e=>e.querySelector('br'))?.querySelector('strong'));
    f.period=say(results.querySelector('h2')).split(', ').slice(1).join(', ')||null;f.kinds=all('.bar').map(e=>[...all('div:first-child>span',e).map(say),e.querySelector('.meter').getAttribute('style')]);rows=results;f.headings=all('h2').slice(1).map(say)}
  if(sum(f.kinds.map(x=>cents(x[1])))!==cents(String(f.total)))f.wrong.push('categories and total');
  left.querySelectorAll('h1,h2,button,.card,.bar,.rows,p.center').forEach(e=>e.remove());
  return {facts:JSON.stringify(f),parts:[...all('.quick').map(e=>e.innerHTML),...all('.rows>li',rows).map(e=>e.outerHTML)].join('\\n'),rest:clean(left.textContent)}};`;
/**
 * The same for every step of Payday, from its old layout (up to 1.26.0) or its new one (since 1.27.0). Recent paychecks, and the list to pick who gets less, have to be the same letter for letter.
 * `wrong` says where the new page disagrees with itself: the totals, the folded line, the colored bar, what is left to split, and the number of the step.
 */
export const PAYDAY = `const paydayOf=(root)=>{
  const all=(s,e=root)=>[...e.querySelectorAll(s)],one=(s,e=root)=>e.querySelector(s),clean=(x)=>x.replace(/\\s+/g,' ').trim(),say=(e)=>e?clean(e.textContent):null,cents=(x)=>Math.round(Number(x.replace(/[$,]/g,''))*100),sum=(list)=>list.reduce((n,x)=>n+x,0),money=(c)=>'$'+(c/100).toFixed(2).replace(/\\B(?=(\\d{3})+\\.)/g,',');
  const now=!!one('.pay'),es=document.documentElement.lang==='es',left=root.cloneNode(true),drop=(s)=>all(s,left).forEach(e=>e.remove()),f={wrong:[]},no=(x)=>f.wrong.push(x),parts=[];
  f.step=one('[data-form=pay-amount]')?'amount':one('[data-form=pay-ask]')?'ask':one('[data-act=pay-short]')?'short':'check';
  f.buttons=all('button').map(e=>[{...e.dataset},say(e),e.disabled,e.type,e.classList.contains('main')]);parts.push(...all('button').map(e=>e.cloneNode(false).outerHTML));f.error=say(one('.error[role]'));
  const named=(e)=>e.getAttribute('aria-label')??say(one('span',e.closest('label'))),box=(e)=>[named(e),...['name','type','inputmode','autocomplete','placeholder','max'].map(a=>e.getAttribute(a)),e.value];f.boxes=all('input').map(box);
  const pieces=all('.stripe i').map(e=>({color:e.style.getPropertyValue('--c'),empty:e.matches('.empty'),cents:Number(e.getAttribute('style').match(/flex-grow:(\\d+)/)[1])})),who=(e)=>[say(one('.icon',e)),one('.icon',e)?.getAttribute('style'),say(one('.title',e))];
  if(now){const m=say(one('.step'))?.match(/^(?:Step|Paso) (\\d) (?:of|de) (\\d)$/);if(!m||+m[1]!==({amount:1,ask:2}[f.step]??+m[2])||f.step==='ask'&&+m[2]!==3||+m[2]<2||+m[2]>3)no('step: '+say(one('.step')))}
  if(f.step!=='amount'){if(now){const [read,seen]=[...one('.big').children].map(say);f.pay=read===seen?read:[read,seen]}else f.pay=say(one('h1')).match(/\\$[\\d,.]+/)[0]}
  if(f.step==='amount'){
    f.schedule=say(now?one('.dates + p'):one('.field small'));f.headings=all('h2').map(say);f.none=say(one('.card.muted'));f.change=say([...root.querySelectorAll(now?'.pay>p.small':':scope>p.small')][0]);
    const lists=all('.rows').filter(e=>e.children.length),recent=lists.find(e=>one('.void,[data-act=undo-payday]',e));if(recent)parts.push(...[...recent.children].map(e=>e.outerHTML));const rules=lists.find(e=>e!==recent);
    f.rules=rules?all('.row',rules).map(e=>{const own=one('.row>.num',e)??(e.lastElementChild.matches('.num')?e.lastElementChild:null),sub=say(one('.sub',e));return [...who(e),!now||!own?sub:say(own)+(es?' cada día de pago':' each payday')+(sub?', '+sub[0].toLowerCase()+sub.slice(1):'')]}):[];
    if(now){if(!/\\S/.test(say(one('.next strong'))??''))no('no next payday');const fixed=rules?all('.row>.num',rules).map(e=>cents(say(e))):[],head=rules&&one('.day',rules);if(!!fixed.length!==!!head||head&&cents(say(one('.num',head)))!==sum(fixed))no('fixed total');
      const more=rules&&one('details',rules);if(more&&(+say(one('summary',more)).match(/^\\d+/)[0]!==all('li',more).length||fixed.length-all('li',more).length!==3)||!more&&fixed.length>4)no('more')}
  }else if(f.step==='ask'){f.used=null;const typed=sum(f.boxes.map(x=>/^\\$?[\\d,]*\\.?\\d*$/.test(x.at(-1))&&/\\d/.test(x.at(-1))?cents(x.at(-1)):0));let available;
    if(now){const amount=cents(say(one('.left strong'))),note=say(one('.left + p'))??'',cut=note.match(/^(?:You still need to cut|Todavía tienes que quitar) (\\$[\\d.,]+)\\.$/),empty=pieces.filter(x=>x.empty);available=cut?typed-cents(cut[1]):amount+typed;
      if(!cut&&!/^(?:The fixed amounts use|Las cantidades fijas usan|The rest goes to .*\\.$|Lo que quede va a .*\\.$|$)/.test(note))no('note: '+note);if(/^(?:The fixed|Las cantidades)/.test(note)){f.used=note;available=0}
      if(empty.length!==(amount?1:0)||sum(empty.map(x=>x.cents))!==amount||!cut&&!f.used&&sum(pieces.map(x=>x.cents))!==cents(String(f.pay)))no('bar');all('.asks .row').forEach((e,i)=>{if(!f.boxes[i][0].includes(say(one('.title',e))))no('name of a box')})
    }else{const text=say(one('form>p.muted'));available=text.match(/\\$[\\d.,]+[^$]*$/)?cents(text.match(/\\$([\\d.,]*\\d)/)[1]):0;if(!available)f.used=text}
    f.available=available>0?money(available):null;if(!f.available&&now&&!f.used)f.used=es?'Las cantidades fijas usan todo este pago. Deja esto en 0, a menos que quieras darle menos a otro sobre.':'The fixed amounts use up this whole check. Leave this at 0 unless you want to give another envelope less.';
  }else if(f.step==='short'){f.message=say(one(now?'.warn':'.notice'));f.heading=say(one('h2'));parts.push(...all('.rows>li').map(e=>e.outerHTML))}
  else{const list=one('.rows'),total=now?one('.day',list):list.lastElementChild;f.when=say(one(now?'.inside>p.small':':scope>p.muted'));f.twice=say(one(now?'.warn':'.notice'));f.nowhere=say(one('.error:not([role])'));f.total=[say(total.firstElementChild.matches('.row')?total.firstElementChild.firstElementChild:total.firstElementChild),say(one('.num',total))];
    f.lines=[...list.children].filter(e=>e!==total).map(e=>[...who(e),say(one('.sub',e))??(es?'Día de pago':'Payday'),say(one('.num:last-child',e))]);
    if(now){const lines=all('.slim .row').map(e=>[one('.icon',e).getAttribute('style').match(/--c:([^;]+)/)[1],cents(say(one('strong.num',e)))]),by=new Map();for(const [c,n] of lines)if(n)by.set(c,(by.get(c)??0)+n);const shown=new Map();for(const x of pieces)if(!x.empty)shown.set(x.color,(shown.get(x.color)??0)+x.cents);const free=cents(f.nowhere?.match(/\\$[\\d.,]*\\d/)?.[0]??'0');
      if(sum(lines.map(x=>x[1]))!==cents(f.total[1])||cents(f.total[1])+free!==cents(String(f.pay)))no('total');if(JSON.stringify([...by].sort())!==JSON.stringify([...shown].sort())||sum(pieces.filter(x=>x.empty).map(x=>x.cents))!==free)no('bar')}}
  drop(now?'.slip-top,.big,.left,.left+p,.dates,.dates+p,.rows,.warn,.pay>p.small,.inside>p.small':'.field,.notice,.rows,form>p.muted,:scope>p.small,:scope>p.muted');drop('h1,h2,button,.card.muted,.error');
  return {facts:JSON.stringify(f),parts:parts.join('\\n'),rest:clean(left.textContent)}};
/* \`same\` names the screens that have to be the same in full, such as 'home spending'. */
const factsOf=(root,same='')=>root.querySelector('.envelopes')?same.includes('home')?null:homeOf(root):root.querySelector('#spending-results')?same.includes('spending')?null:spendingOf(root):root.querySelector('[data-form^=pay-],[data-act=pay-short],[data-act=pay-save]')?paydayOf(root):null;`;
/** A screen is only looked at once every save has finished, from its encryption until the database closes. A computer's disk can pause for seconds, and then the screen from before the tap would still show. */
export const WATCH = `let saving=0,last=-1e9;const begin=()=>{let open=true;saving++;return()=>{if(open){open=false;saving--;last=performance.now()}}},saved=()=>!saving&&performance.now()-last>100;
const seal=crypto.subtle.encrypt.bind(crypto.subtle);Object.defineProperty(crypto.subtle,'encrypt',{configurable:true,value:async(...x)=>{const end=begin();try{return await seal(...x)}finally{end()}}});
const openDb=IDBFactory.prototype.open;IDBFactory.prototype.open=function(...x){const end=begin(),r=openDb.apply(this,x);r.addEventListener('error',end);r.addEventListener('success',()=>{const db=r.result,close=db.close.bind(db);db.close=()=>{close();end()}});return r};
`;
export const TOOLS = `${HOME}${SPENDING}${PAYDAY}const log=[],html=[],taps={};let step='';
  const settle=async()=>{await w(120);await until(()=>!q('#sheet form')?.dataset.busy);await w(120)};
  ${WATCH}
  const see=async()=>{await until(saved,30000);log.push([step,q('#sheet').open?q('#sheet').innerText:'',message,q('#main').innerText]);const home=factsOf(q('#main'),window.same);html.push([step,q('#sheet').innerHTML,q('#main').innerHTML,q('#tabs').innerHTML,home?home.facts+home.rest:'',home?home.parts:''])};
  const tap=async(s)=>{const el=typeof s==='function'?s():q(s);if(!el)throw new Error(step+': nothing to tap at '+s);taps[step]=(taps[step]??0)+1;const n=said;el.click();await settle();
    if(s===yes||/act=(undo|quick|bring-back)\\]/.test(s))await until(()=>said>n||asks()||s===yes&&q('#sheet').open);await see()};
  const yes='#sheet form button.main,#sheet form button.danger',asks=()=>q('#sheet').open&&q('#sheet .pair [data-act=close]');
  let said=0,message='';new MutationObserver(list=>{if(list.some(m=>m.addedNodes.length)){said++;message=q('#toast').textContent}}).observe(q('#toast'),{childList:true}); // a change is saved once its message shows. The text is kept as it arrived, because Undo leaves it after a while
  const save=async()=>{await tap(yes);while(asks())await tap(yes);if(q('#sheet').open)throw new Error(step+': '+q('#sheet').innerText)};
  const start=async(name)=>{step=name;await go('home')};
  const newest=()=>[...document.querySelectorAll('#main [data-act=entry]')].find(e=>/Coffee/.test(e.innerText)),note='Made up';
`;
export const END = `
  const V=await import('/js/vault.js');const {text}=await V.openWithPasscode(await get('vault'),'PASS');
  return {log,html,taps,text};`;
export const STEPS = `${TOOLS}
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
export const TOUR = `${TOOLS}
  for(const p of ['home','envelope/env-savings','envelope/env-food','spending','history','settings','settings/envelopes','settings/features','settings/security','settings/start-over','appearance']){step='page '+p;await go(p);await see()}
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
export const everyPage = (s) => `${TOOLS}
  for(const p of ${JSON.stringify(['home', 'payday', 'spending', 'history', 'owed-to-me', 'i-owe', 'plans', 'total', 'appearance', 'settings', ...['envelopes', 'features', 'security', 'start-over'].map((x) => `settings/${x}`),
    ...s.envelopes.map((e) => `envelope/${e.id}`), ...s.people.flatMap((p) => ['person', 'statement', 'interest'].map((x) => `${x}/${p.id}`)), ...s.debts.map((d) => `debt/${d.id}`), ...s.plans.map((p) => `plan/${p.id}`),
    'help/purchase', 'help/fix'])}){step='page '+p;await go(p);await see()}
  await go('history');for(const id of ${JSON.stringify(s.history.filter((x) => ['deposit', 'withdrawal', 'purchase', 'transfer', 'payday'].includes(x.type)).slice(-25).map((x) => x.id))}){step='entry '+id;const el=q('#main [data-act=entry][data-id="'+id+'"]');if(!el)continue;el.click();await settle();await see();q('#sheet [data-act=close]').click();await w(60)}${END}`;

export function plainBudget() {
  const day = { date: '2026-12-10', today: '2026-12-10' };
  const s = newBudget(day.today, { envelopes: ['savings', 'spending', 'food'].map((key) => ({ key })) });
  for (const id of ['env-savings', 'env-spending', 'env-food']) deposit(s, { ...day, envelopeId: id, amountCents: 10000, note: 'Start' });
  addPurchase(s, { ...day, envelopeId: 'env-food', amountCents: 700, note: 'Lunch', categoryId: 'cat-food' });
  saveQuickAdd(s, null, { name: 'Coffee', amountCents: 450, envelopeId: 'env-food', categoryId: 'cat-food', note: '' });
  if (Object.values(s.settings.features).some(Boolean)) throw new Error('an optional feature is on');
  return s;
}

/** Each part of a tour runs on its own, so a step that can't be taken doesn't hide the ones after it. */
export const inParts = (steps, from, to) => {
  const [first, ...rest] = steps.split(/\n  (?=await at\()/);
  const end = rest.at(-1).lastIndexOf('\n  const V=');
  const last = rest.at(-1).slice(end);
  rest[rest.length - 1] = rest.at(-1).slice(0, end);
  const place = (name) => rest.findIndex((x) => x.startsWith(`await at('${name}'`));
  const chosen = rest.slice(from ? place(from) : 0, to ? place(to) : undefined);
  return `${first}\nconst missed=[];${chosen.map((x) => `try{${x}}catch(e){missed.push(step+': '+e.message);await shut()}`).join('\n')}${last.replace('{log,', '{missed,log,')}`;
};
export const FORMS = `${TOOLS}
  const go2=async(p)=>{await go(p);await settle();await see()},send=async(v)=>{if(v)fill('#sheet',v);const n=said;taps[step]=(taps[step]??0)+1;q(yes).click();await settle();await calm(n);await see()},
    calm=async(n)=>{const t=Date.now();await until(()=>said>n||q('#sheet').open||Date.now()-t>1500);await settle()},shut=async()=>{if(q('#sheet').open){q('#sheet [data-act=close]').click();await w(80)}};
  const main=async(v,form='#main form')=>{if(v)fill(form,v);const n=said;q(form).requestSubmit();taps[step]=(taps[step]??0)+1;await settle();await until(()=>!q(form)?.dataset.busy);await w(150);await see()};
  const at=async(name,page)=>{await shut();step=name;await go2(page)};
  const pick=async(sel,value)=>{const el=q(sel);if(!el)throw new Error(step+': no '+sel);if(el.type==='checkbox')el.checked=value;else el.value=value;const n=said;for(const e of ['input','change'])el.dispatchEvent(new Event(e,{bubbles:true}));await settle();if(el.dataset.feature||el.dataset.setting)await calm(n);await see()};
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
  taps[step]++;q('[data-act=pay-save]').click();await until(()=>location.hash!=='#payday');await settle();await see();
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
  await at('look','appearance');for(const b of [...document.querySelectorAll('[data-act=look]')].map(e=>'[data-key="'+e.dataset.key+'"][data-value="'+e.dataset.value+'"]'))if(q(b))await tap(b);give('#main input[type=file]',new File(['x'],'x.txt',{type:'text/plain'}));await w(500);await see();
  const c=document.createElement('canvas');c.width=c.height=40;c.getContext('2d').fillRect(0,0,40,40);give('#main input[type=file]',new File([await new Promise(r=>c.toBlob(r))],'x.png',{type:'image/png'}));await until(()=>q('[data-act=remove-photo]'));await settle();await see();await tap('[data-act=remove-photo]');await send();await go2('appearance');await tap('[data-act=reset-look]');
  await at('restore','settings/security');const file=(t)=>give('#main input[type=file]',new File([t],'b.json',{type:'application/json'}));
  for(const t of ['nothing','{}','{"a":1}']){file(t);await w(300);await see();await shut()}file(BACKUP);await until(()=>q('#sheet').open);await see();for(const p of ['','wrong one here 12',PASS])await send({passcode:p});for(let i=0;i<3&&asks();i++)await tap(yes);await w(400);await see();
  await at('passcode','settings/security');await tap('[data-act=change-passcode]');for(const v of [{current:''},{current:PASS,level:'strong',passcode:'a'},{passcode:'short',again:'short'}])await send(v);q('#sheet [name=understood]').checked=true;for(const p of ['short','aaaaaaaaaaaa']){await send({current:PASS,passcode:p,again:p})}await tap('#sheet [data-act=reveal]');
  await send({current:PASS,level:'short',passcode:'12a',again:'12a'});for(const p of ['1234','111111','123456','294817'])await send({passcode:p,again:p,current:PASS});await settle();await go2('settings/security');await go2('settings');
  step='backup password';await go2('settings/security');await tap('[data-act=backup]');for(const v of [{passcode:'a',again:'b'},{passcode:'short',again:'short'},{passcode:'plum river stone lamp',again:'plum river stone lamp'}])await send(v);await until(()=>q('#sheet [data-act=backup]'));await tap('#sheet [data-act=backup]');
  await at('sample and start over','settings/start-over');await tap('[data-act=setup-again]');await send();await tap('[data-act=setup-cancel]');await go2('settings/start-over');await tap('[data-act=reset]');await send();for(const p of ['home','payday','spending','history','settings/envelopes'])await go2(p);
  await at('lock','settings/security');await tap('[data-act=lock]');for(const p of ['','111112','111113','111114','111115','111116','111117'])if(!q('[data-unlock]').disabled)await main({passcode:p});await w(200);await see();
  const V=await import('/js/vault.js');let text;for(const p of ['294817',PASS])try{({text}=await V.openWithPasscode(await get('vault'),p));break}catch{}if(!text)missed.push('the saved data at the end');return {log,html,taps,text};`;

export const SETUP = `${FORMS.slice(0, FORMS.indexOf("await at('purchase errors'"))}
  step='story';await see();for(let i=0;i<8&&q('[data-act=story-step]');i++){const b=[...document.querySelectorAll('[data-act=story-step]')].at(-1);if(!b.matches('.main'))break;await tap(()=>b)}await tap(()=>[...document.querySelectorAll('[data-act=story-end]')].at(-1));
  const file=(t)=>give('#main input[type=file]',new File([t],'b.json',{type:'application/json'}));step='restore first';file('nothing');await w(300);await see();if(q('#sheet').open)await shut();
  step='passcode';await main({level:'strong',passcode:'',again:''});await main({passcode:'a',again:'b'});await main({passcode:'violet harbor maple 42',again:'violet harbor maple 42'});await tap('[data-act=reveal]');for(const v of ['now','old','5','60'])await pick('[name=lockAfter]',v);
  for(const l of ['none','short','strong']){q('[name=level][value='+l+']').click();await settle();await see()}q('[name=understood]').checked=true;await main();
  step='setup';for(const b of [...document.querySelectorAll('[data-act=preset]')].map(e=>e.dataset.id))await tap('[data-act=preset][data-id='+b+']');
  for(const f of ['weekly','biweekly','semimonthly','monthly'])await pick('[name=frequency]',f);await pick('[name=frequency]','weekly');
  await tap('[data-act=add-own]');await send({name:''});await send({name:'Kites',target:'x'});await send({target:'50.00'});
  await pick('[name=stop-bills]','20');await main();await pick('[name=pay-bills]','abc');await main();await pick('[name=pay-bills]','30');for(const b of [...document.querySelectorAll('[data-envelope]')].map(e=>e.value))q('[name=has-'+b+']').checked=false;await main();
  await tap('[data-act=preset][data-id=full]');for(const [n,v] of [['payoutAmount','x'],['payoutAmount','50'],['resetAmount','5']])if(q('[name='+n+']').offsetParent){await pick('[name='+n+']',v);if(v==='x')await main()}await main();
  await until(()=>q('[data-act=first-export]'));await see();await tap('[data-act=first-export]');await until(()=>!q('[data-act=first-finish]').disabled);await tap('[data-act=first-finish]');await until(()=>q('#tabs button'),9000).catch(()=>{throw new Error(step+' finish: '+q('#toast').textContent+q('#main').innerText.slice(0,300))});await w(300);await see();
  for(const p of ['home','payday','spending','history','settings','settings/envelopes','settings/features','settings/security','settings/start-over','appearance'])await go2(p);
  step='set up again';await go2('settings/start-over');await tap('[data-act=setup-again]');await send();await tap('[data-act=preset]:nth-of-type(2)');await main();await until(()=>q('#tabs button'),4000).catch(()=>{throw new Error(step+': '+[...document.querySelectorAll('.error')].map(e=>e.textContent)+location.hash+q('#main').innerText.slice(0,300))});await w(300);await see();
  const V=await import('/js/vault.js');const {text}=await V.openWithPasscode(await get('vault'),'violet harbor maple 42');return {log,html,taps,text};`;

// A saved budget from a newer version, which this one can't open.
export const LOCKED = `${TOOLS}
  const V=await import('/js/vault.js');const box=await get('vault');const {session}=await V.openWithPasscode(box,'PASS');step='newer data';
  const {text}=await V.openWithPasscode(box,'PASS');const bad={...JSON.parse(text),schemaVersion:99};await put('vault',await V.seal(JSON.stringify(bad),session));await go('settings/security');await tap('[data-act=lock]');fill('#main form',{passcode:'PASS'});q('#main form').requestSubmit();await until(()=>q('[data-act=try-again]'));await see();
  return {log,html,taps,text};`;

/** Puts the real passcode and backup file into the steps. */
export const known = (steps, { passcode, backup }) => steps.replaceAll('BACKUP', () => JSON.stringify(typeof backup === 'string' ? backup : JSON.stringify(backup))).replaceAll("'PASS'", () => JSON.stringify(passcode)).replaceAll('PASS', () => JSON.stringify(passcode));
