// Whether the app is easy to see, tap and use, checked in a real browser. Run it before an upload: node tools/check-access.mjs
// Each part can run on its own, and two at a time at most: node tools/check-access.mjs looks-1 (or any other name in PARTS)
//   looks-1, looks-2, looks-3   text, example text and the edges of boxes stand out enough, in every theme, light and dark, plain and with a photo
//   names-en, names-es          every button and box has a name of its own, is at least 44×44, and is read in the order it is seen, and the big amounts on Home, Spending and Payday are one number
//   keys                        the whole app with only a keyboard, and where the keyboard's place is after each action
//   size-…, zoom-…              nothing is cut off with larger text (size-23, size-34 and size-53, in pixels; the app stops at 34) or at 200% zoom
//   welcome                     each welcome button shows without scrolling, also on small and zoomed screens
//   payday                      what is left changes with every letter typed and agrees with the review and what is saved, and Back and Save never cover anything
//   same                        at the normal text size every page and form looks the same as in 1.26.0, except Payday, where every amount, name and button has to be there
//   same-1.25.0                 the same with 1.25.0, except Spending too
//   same-1.24.0                 the same with 1.24.0, except Home too
//   same-1.23.0                 the same with 1.23.0, except what 1.24.0 changed on purpose
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODES, THEMES } from '../js/theme.js';
import { data, kinds, open, otherScreens, pages, walk } from './access.mjs';
import { serve, wait } from './browser.mjs';
import { releases } from './releases.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
let failed = 0;
const ok = (name, good) => { console.log(good === true ? 'ok  ' : 'FAIL', name, good === true ? '' : good || ''); if (good !== true) failed += 1; };
/** Remembers each problem with the first place it was seen. */
function notes() {
  const found = new Map();
  return { add: (where, list) => { for (const x of list) found.set(x, [...(found.get(x) ?? []), where]); }, result: () => (found.size ? [...found].map(([x, at]) => `${x} @ ${at[0]}${at.length > 1 ? ` and ${at.length - 1} more` : ''}`) : true) };
}
const noErrors = (page) => ok('no page errors', page.errors.length ? page.errors : true);

// ---------- Looks ----------

const looks = [...Object.keys(THEMES).flatMap((theme) => Object.keys(MODES).filter((m) => m !== 'auto' && m !== 'system').flatMap((mode) => [false, true].map((photo) => ({ theme, mode, photo })))),
  { theme: 'midnight', mode: 'dark', photo: false, background: '#ffff00', accent: '#777777' }, { theme: 'midnight', mode: 'light', photo: false, background: '#7f3f1f', accent: '#00ffff' }, { theme: 'ocean', mode: 'light', photo: true, accent: '#ffff00' }];
async function checkLooks(third, port) {
  const page = await open(port, 'en', data);
  try {
    for (const [i, look] of looks.entries()) {
      if (i % 3 !== third - 1) continue;
      const language = i % 2 ? 'es' : 'en';
      await page.fresh(language, { ...data, settings: { ...data.settings, appearance: { background: null, accent: null, dim: 0, backupPhoto: false, ...look } } }, look.photo);
      const found = notes();
      let n = 0;
      const each = async (where) => { const r = await page.run('return A.contrast()'); n += r.n; found.add(where, r.bad); };
      await walk(page, each, kinds);
      const has = await page.run("return q('#backdrop').classList.contains('photo')");
      ok(`${look.theme}, ${look.mode}${look.photo ? ', photo' : ''}${look.accent ? ', own colors' : ''}, ${language}: ${n} texts and edges stand out`, has !== look.photo ? 'the photo is missing' : found.result());
    }
    noErrors(page);
  } finally { await page.close(); }
}

// ---------- Names, sizes and order ----------

async function checkNames(language, port) {
  const page = await open(port, language, data);
  try {
    const found = { names: notes(), small: notes(), order: notes(), contrast: notes() };
    let n = 0;
    const each = async (where) => {
      n += 1;
      const r = await page.run('return {names:A.names(),small:A.small(),order:A.order(),contrast:A.contrast().bad}');
      for (const key of Object.keys(found)) found[key].add(where, r[key]);
    };
    const forms = await walk(page, each);
    ok(`${language}: ${forms} forms were opened`, forms > 30 || forms);
    await otherScreens(page, language, each);
    for (const [key, name] of [['names', 'every button and box has a name of its own'], ['small', 'every button and box is at least 44×44'], ['order', 'each has one title, and is read from top to bottom'], ['contrast', 'all text stands out']]) ok(`${language}: on ${n} pages, forms and screens, ${name}`, found[key].result());
    await page.fresh(language, data);
    await page.send('Accessibility.enable');
    for (const [to, where] of [['home', 'Home'], ['spending', 'Spending']]) {
      await page.run(`await go('${to}')`);
      const read = (await page.send('Accessibility.getFullAXTree')).nodes.filter((node) => !node.ignored && node.role?.value === 'StaticText').map((node) => node.name.value);
      const big = await page.run("return q('.summary .whole').textContent");
      ok(`${language}: the big amount on ${where} is read as one number`, (/^\$\d+\.\d\d$/.test(big) && read.includes(big) && !read.some((x) => x === big.slice(0, -3) || x === big.slice(-3))) || [big, read]);
    }
    await page.run("await go('payday');fill('#main form',{amount:'900.00'});q('#main form').requestSubmit();await w(300)");
    const steps = (await page.send('Accessibility.getFullAXTree')).nodes.filter((node) => !node.ignored && node.role?.value === 'StaticText').map((node) => node.name.value);
    ok(`${language}: the paycheck on Payday is read as one number, after its step`, (steps.includes('$900.00') && !steps.includes('$900') && steps.findIndex((x) => /^(?:Step|Paso) 2 (?:of|de) 3$/.test(x)) < steps.indexOf('$900.00')) || steps);
    ok(`${language}: a message with Undo is read right before the page`, await page.run("return q('#toast').nextElementSibling===q('#main')"));
    noErrors(page);
  } finally { await page.close(); }
}

// ---------- Keyboard ----------

async function checkKeys(port) {
  const [quick] = data.quickAdds; // a second quick button, so there is something to move
  const page = await open(port, 'en', { ...data, quickAdds: [quick, { ...quick, id: 'quick-second', name: 'Tea' }] });
  const { run, press } = page;
  const found = notes();
  let n = 0;
  /** Presses Tab until everything was reached. */
  const tabThrough = async (where) => {
    n += 1;
    const want = await run("window.seen=new Set();document.activeElement?.blur();if(!q('#sheet').open)q('#main').focus();const g=A.controls().filter(e=>!e.disabled&&e.tabIndex>=0&&!e.closest('#toast')),names=new Set();window.todo=new Set(g.filter(e=>e.type!=='radio'||!names.has(e.name)&&names.add(e.name)));return todo.size");
    for (let i = 0; i < want * 3 + 25 && await run('return todo.size'); i++) { // a date has several stops
      await press('Tab');
      const bad = await run(`const a=document.activeElement;if(!a||a===document.body)return [];todo.delete(a);if(a.type==='radio')for(const e of todo)if(e.name===a.name)todo.delete(e);if(seen.has(a))return [];seen.add(a);
        const marked=(e)=>{const g=getComputedStyle(e);return g.outlineStyle!=='none'&&parseFloat(g.outlineWidth)>=2&&+g.opacity>0},l=a.closest('label'),r=a.getBoundingClientRect(),bar=q('#tabs').getBoundingClientRect(),name=A.nm(a)+' '+A.short(A.said(a)),out=[];
        if(!marked(a)&&!(l&&marked(l))&&a.type!=='date')out.push('can’t be seen: '+name);
        const story=q('.story .btn.main'),floor=story&&a!==story?story.getBoundingClientRect().top:bar.height?bar.top:innerHeight;if(!q('#sheet').open&&!a.closest('#tabs')&&r.height<floor-60&&r.bottom>floor+1)out.push('under the bar: '+name+' '+Math.round(r.bottom)+' of '+Math.round(floor));return out`);
      found.add(where, bad);
    }
    found.add(where, await run("return [...todo].map(e=>'never reached: '+A.nm(e)+' '+A.short(A.said(e)))"));
  };
  try {
    await walk(page, tabThrough, kinds);
    await otherScreens(page, 'en', tabThrough);
    ok(`on ${n} pages, forms and screens, Tab reaches everything, and it always shows where it is`, found.result());

    // Where the keyboard's place is after each action.
    await page.fresh();
    const at = () => run("const a=document.activeElement;return a===document.body?'nowhere':a.closest('#sheet')?(a.matches('h2')?'title of the form':'in the form: '+A.said(a)):a===q('#main h1')?'title':(a.closest('#tabs')?'tab ':a.closest('#toast')?'message ':'')+(a.dataset.act??a.dataset.feature??a.dataset.setting??a.dataset.look??a.dataset.filter??(a.dataset.tick?'tick':a.name)??'')+' '+(a.dataset.dir??a.dataset.value??'')");
    const after = async (name, before, key, want, ms = 900) => {
      if (before) await run(before);
      if (key) await press(key);
      await wait(ms);
      const got = (await at()).trim();
      ok(`after ${name}: ${want}`, got === want || got);
    };
    const on = (s) => `q('${s}').focus();`;
    await after('opening a page', `await go('home');${on('[data-to="envelope/env-savings"]')}`, 'Enter', 'title');
    await after('going back', on('#main [data-act=go]'), 'Enter', 'title');
    await after('a bottom tab', on('#tabs [data-to=spending]'), 'Enter', 'title');
    await after('opening a form', `await go('home');${on('[data-act=purchase]')}`, 'Enter', 'title of the form');
    await after('closing it', '', 'Escape', 'purchase');
    await after('a mistake in a form', `${on('[data-act=purchase]')}q('[data-act=purchase]').click();await w(200);fill('#sheet',{amount:'abc'});${on('#sheet .btn.main')}`, 'Enter', 'in the form: Save purchase');
    await after('saving', `fill('#sheet',{amount:'1.00',note:'Made up',envelopeId:'env-savings'});${on('#sheet .btn.main')}`, 'Enter', 'title', 1500);
    if (await run("return q('#sheet').open")) { ok('saving asked nothing', false); await press('Escape'); }
    await press('Tab', true); await wait(100);
    ok('one step back from the title is Undo', (await at()).startsWith('message undo') || await at());
    await wait(21_000);
    ok('the message waits while the keyboard is on it', (await at()).startsWith('message undo') || await at());
    await after('Undo', '', 'Enter', 'title', 1200);
    ok('Undo took the purchase back', await run("await go('history');await w(100);return q('#main').innerText.includes('deleted')"));
    await after('one tap on a quick button', `await go('home');${on('[data-act=quick]')}`, 'Enter', 'title', 1500);
    if (await run("return q('#sheet').open")) await press('Escape');
    await after('a feature switch', `await go('settings/features');${on('[data-feature=totals]')}`, ' ', 'totals', 1200);
    await after('moving an envelope down', `await go('settings/envelopes');${on('[data-act=reorder][data-dir="1"]')}`, 'Enter', 'reorder 1');
    await run("await go('settings/envelopes');const all=[...document.querySelectorAll('[data-act=reorder][data-dir=\"1\"]')];all.at(-2).focus()");
    await after('moving it to the end, where “down” can’t be used', '', 'Enter', 'reorder -1');
    await after('moving a quick button', `await go('settings/envelopes');${on('[data-act=reorder-quick]:not([disabled])')}`, 'Enter', 'reorder-quick -1');
    await after('choosing a theme', `await go('appearance');${on('[data-act=look][data-value=forest]')}`, 'Enter', 'look forest');
    await after('choosing in a menu', "await go('settings/envelopes');const s=q('[data-setting=spendingEnvelopeId]');s.focus();dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown'}));s.selectedIndex=(s.selectedIndex+1)%s.options.length;s.dispatchEvent(new Event('change',{bubbles:true}))", '', 'spendingEnvelopeId');
    await after('Next on payday', `await go('payday');fill('#main form',{amount:'900.00'});${on('#main form .btn.main')}`, 'Enter', 'title');
    if (await run("return !!q('[data-form=pay-ask]')")) await after('the second Next', on('#main form .btn.main'), 'Enter', 'title');
    await after('Back on payday', on('[data-act=pay-back]'), 'Enter', 'title');
    await after('clearing a search', "await go('history');const i=q('[data-filter=historySearch]');i.value='Coffee';i.dispatchEvent(new Event('input',{bubbles:true}));await w(100);q('[data-act=clear-search]').focus()", 'Enter', 'title');
    await after('typing in a search', "await go('history');q('[data-filter=historySearch]').focus();q('[data-filter=historySearch]').value='a';q('[data-filter=historySearch]').dispatchEvent(new Event('input',{bubbles:true}))", '', 'historySearch');
    await after('ticking the checklist', "await go('home');const l=q('[data-to^=\"checklist/\"]');if(!l)throw new Error('no checklist');l.click();await w(300);q('[data-tick]:not(:checked)').focus()", ' ', 'tick', 1500);
    await after('taking a date off the form', `if(q('#sheet').open)q('#sheet').close();await go('i-owe');q('[data-act=debt-new]').click();await w(200);fill('#sheet',{plan:'dates'});q('#sheet [name=plan]:checked, #sheet select[name=plan]').dispatchEvent(new Event('change',{bubbles:true}));for(let i=0;i<2;i++)q('[data-act=debt-add-date]').click();await w(100);document.querySelectorAll('[data-act=debt-drop-date]')[1].focus()`, 'Enter', 'in the form: Remove this date, 2');
    const said = await run("return [...document.querySelectorAll('#date-rows [aria-label]')].map(e=>e.getAttribute('aria-label')).join()");
    ok('the dates below it move up a number', said === 'Date 1,Amount 1,Remove this date, 1,Date 2,Amount 2,Remove this date, 2' || said);
    await press('Escape');
    await after('locking', `if(q('#sheet').open)q('#sheet').close();await go('settings/security');${on('[data-act=lock]')}`, 'Enter', 'title');
    noErrors(page);
  } finally { await page.close(); }
}

// ---------- Large text and zoom ----------

async function checkFit({ width, height, size, sharp = 1, name }, port) {
  for (const language of ['en', 'es']) {
    const page = await open(port, language, data, { size });
    try {
      await page.screen(width, height, sharp);
      const found = notes();
      const small = notes();
      let n = 0;
      const each = async (where) => { n += 1; const r = await page.run('return [A.misfits(),A.small()]'); found.add(where, r[0]); small.add(where, r[1]); };
      if (size) ok(`${language}, ${name}: the text grows, up to double`, await page.run(`const got=parseFloat(getComputedStyle(document.body).fontSize);return Math.abs(got-${Math.min(34, Math.max(17, size))})<.01||got`));
      await walk(page, each, pages.filter((p) => !p.startsWith('help/') || kinds.includes(p)));
      await otherScreens(page, language, each);
      ok(`${language}, ${name}: nothing is cut off on ${n} pages, forms and screens`, found.result());
      ok(`${language}, ${name}: every button and box is at least 44×44`, small.result());
      noErrors(page);
    } finally { await page.close(); }
  }
}

// ---------- Welcome ----------

async function checkWelcome(port) {
  const page = await open(port, 'en');
  try {
    for (const language of ['en', 'es']) {
      for (const [width, height] of [[320, 460], [320, 568], [375, 553], [375, 667], [390, 844], [440, 956], [195, 422], [160, 284]]) {
        await page.screen(width, height);
        await page.fresh(language, null);
        const bad = [];
        for (let i = 1; i < 5; i++) {
          bad.push(...await page.run(`const b=()=>q('.story .btn.main').getBoundingClientRect();const bad=[];if(b().bottom>innerHeight+.5||b().top<0)bad.push('welcome ${i}: the button ends at '+b().bottom+' of '+innerHeight);
            scrollTo(0,1e5);await w(60);const under=b().top,text=[...document.querySelectorAll('.story *')].filter(e=>!e.children.length&&e.textContent.trim()&&!e.closest('.btn.main,svg')&&A.vis(e)).map(e=>e.getBoundingClientRect().bottom);if(b().bottom>innerHeight+.5||q('.story .dots').getBoundingClientRect().bottom>b().top+1&&q('.story .dots').getBoundingClientRect().top<b().bottom-1)bad.push('welcome ${i}: something stays under the button');scrollTo(0,0);q('.story .btn.main').click();await w(120);return bad`));
        }
        ok(`${language}, ${width}×${height}: each welcome button shows without scrolling, and nothing stays hidden under it`, bad.length ? bad : true);
      }
    }
    await page.fresh('en', data);
    await page.screen(375, 553);
    ok('in a replay the button stays above the bottom tabs', await page.run("await go('settings/start-over');q('[data-act=story-replay]').click();await w(300);const b=q('.story .btn.main').getBoundingClientRect(),n=q('#tabs').getBoundingClientRect();return b.bottom<=(n.height?n.top:innerHeight)+.5||[b.bottom,n.top]"));
    noErrors(page);
  } finally { await page.close(); }
}

// ---------- The same as before ----------

/** What 1.24.0 changed on purpose, taken back in the page. After that everything has to be at the same place, with the same size and colors. */
const BEFORE = `:root{--edge:var(--line)!important}.link::before{content:none!important}.person .link{min-width:0!important}main>.link{text-align:center!important}.more>summary{min-height:0!important;padding:8px 0!important}html:lang(en) p.num{white-space:nowrap!important}
  [data-act=language][aria-pressed=true]{box-shadow:none!important}.story .btn.main{position:static!important;box-shadow:inset 0 0 0 1px var(--link)!important}[data-act=language][aria-pressed=true]::before{content:none!important}`;

// ---------- Payday ----------

async function checkPayday(port) {
  const many = structuredClone(data);
  const like = many.envelopes.find((e) => e.rule?.type === 'fixed');
  for (let i = 0; i < 12; i += 1) many.envelopes.push({ ...structuredClone(like), id: `env-more${i}`, name: i % 4 ? `Made up ${i}` : `A made-up name that is quite long ${i}`, balanceCents: 0, rule: i % 5 ? { type: 'fixed', amountCents: 1000 + i, capAtTarget: false, overflowToId: null } : { type: 'ask' } });
  for (const language of ['en', 'es']) for (const size of [17, 20, 23, 28, 34]) {
    const page = await open(port, language, many, { size });
    const { run } = page;
    try {
      const next = "q('#main form').requestSubmit();await w(150);";
      if (size === 17) {
        await run(`await go('payday');fill('#main form',{amount:'900'});${next}`);
        const typed = await run(`const cents=(x)=>Math.round(Number(x.replace(/[$,]/g,''))*100),boxes=[...document.querySelectorAll('[data-form=pay-ask] input')],left=()=>cents(q('.left strong').textContent),bad=[],start=left();let n=0;
          const B=await import('/js/engine.js');for(const text of ['1','12','12.','12.5','12.50','','abc','-5','.','0','1,000','30']){boxes[1].value=text;boxes[1].dispatchEvent(new Event('input',{bubbles:true}));n++;const c=/^[\\d,]*\\.?\\d*$/.test(text)&&/\\d/.test(text)?cents(text):0;if(left()!==Math.max(0,start-c))bad.push([text,left()]);if(document.activeElement!==document.body&&!q('#main').contains(document.activeElement))bad.push('place lost')}
          return bad.length||boxes.length<4||!start?[bad,boxes.length,start]:true`);
        ok(`${language}: what is left follows every letter, also one that is no amount yet`, typed);
        ok(`${language}: what is left is what the review gives to the one who gets the rest, and the total is the paycheck`, await run(`const left=q('.left strong').textContent;${next}const rest=q('.slim li:last-child strong.num').textContent,total=q('.slim .day strong').textContent;return left===rest&&total==='$900.00'||[left,rest,total]`));
      }
      const found = notes();
      for (const [width, height] of [[440, 956], [390, 844], [375, 667], [320, 568], [956, 440], [220, 478], [160, 284]]) {
        await page.screen(width, height);
        // Each thing is looked for the way the keyboard and VoiceOver do: only as far as needed, from the top and from the end.
        found.add(`${width}x${height}`, await run(`await go('home');await go('payday');if(q('[data-form=pay-amount]')){fill('#main form',{amount:'900'});${next}}if(q('[data-form=pay-ask]')){${next}}
          const bar=q('.save-bar'),stays=getComputedStyle(bar).position==='sticky',tabs=q('#tabs'),floor=()=>Math.min(bar.getBoundingClientRect().top,tabs.getBoundingClientRect().top),out=[],frame=()=>new Promise(r=>requestAnimationFrame(r)),things=[...document.querySelectorAll('.pay :is(h1,h2,.row,.day,.warn,.error,.inside>p)')].filter(e=>e.getBoundingClientRect().height);
          scrollTo(0,1e6);await frame();if(things.at(-1).getBoundingClientRect().bottom>bar.getBoundingClientRect().top+1)out.push('the last line is covered');if(bar.getBoundingClientRect().bottom>tabs.getBoundingClientRect().top+1)out.push('the buttons are covered');
          if(stays)for(const from of [0,1e6])for(const e of things){scrollTo(0,from);e.scrollIntoView({block:'nearest'});await frame();if(e.getBoundingClientRect().bottom>floor()+1)out.push('covered: '+A.short(e.textContent))}return out`));
      }
      ok(`${language}, text size ${size}: on seven sizes of screen, Back and Save cover no line, warning or title`, found.result());
      noErrors(page);
    } finally { await page.close(); }
  }
}

const SAME = { '1.25.0': 'home', '1.26.0': 'home spending' }; // the screens that already had today's layout, so they have to be the same in full
async function checkSame(version, style, port) {
  const folder = mkdtempSync(join(tmpdir(), 'budget-same-'));
  process.once('exit', () => rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const { commit } = releases.find((r) => r.version === version);
  execFileSync('tar', ['-xf', '-'], { cwd: folder, input: execFileSync('git', ['-C', root, '-c', 'core.autocrlf=false', 'archive', '--format=tar', commit], { maxBuffer: 1e8 }), maxBuffer: 1e8 });
  const old = await serve(folder, port + 1);
  try {
    for (const [width, height] of [[320, 568], [390, 844]]) {
      for (const language of ['en', 'es']) {
        const shots = [];
        for (const p of [port + 1, port]) {
          const page = await open(p, language, data, { style: p === port ? style : '' });
          try {
            await page.screen(width, height);
            const seen = new Map();
            const each = async (where) => { seen.set(where, await page.run(`scrollTo(0,0);return A.picture(${JSON.stringify(SAME[version])})`)); };
            await walk(page, each, pages.filter((x) => x !== 'settings/whats-new'));
            await otherScreens(page, language, each);
            shots.push(seen);
          } finally { await page.close(); }
        }
        const [before, now] = shots;
        const found = notes();
        for (const [where, was] of before) {
          const is = now.get(where);
          if (!is || is.length !== was.length) { found.add(where, [`${was.length} things then and ${is?.length} now`]); continue; }
          was.forEach((x, i) => {
            const y = is[i];
            const what = x.what.replace(/\d+\.\d+\.\d+/, 'Version');
            if (what !== y.what.replace(/\d+\.\d+\.\d+/, 'Version')) found.add(where, [`${x.what} is now ${y.what}`]);
            if (x.at !== y.at) found.add(where, [`moved: ${what} from ${x.at} to ${y.at}`]);
            if (x.look !== y.look) found.add(where, [`looks different: ${what} ${x.look} → ${y.look}`]);
          });
        }
        ok(`${language}, ${width} wide: ${before.size} pages, forms and screens are the same as in ${version}`, found.result());
      }
    }
  } finally { await old.stop(); }
}

const fits = { 'size-23': { size: 23, name: 'text 23 of 17' }, 'size-34': { size: 34, name: 'text doubled' }, 'size-53': { size: 53, name: 'the largest text there is' } };
const JOBS = {
  'looks-1': (port) => checkLooks(1, port), 'looks-2': (port) => checkLooks(2, port), 'looks-3': (port) => checkLooks(3, port),
  'names-en': (port) => checkNames('en', port), 'names-es': (port) => checkNames('es', port),
  keys: checkKeys,
  'size-17': (port) => checkFit({ width: 320, height: 568, size: 17, name: 'normal text, 320 wide' }, port),
  ...Object.fromEntries(Object.entries(fits).map(([id, x]) => [id, (port) => checkFit({ width: 390, height: 844, ...x }, port)])),
  ...Object.fromEntries([[375, 667], [390, 844], [440, 956]].map(([w, h]) => [`zoom-${w}`, (port) => checkFit({ width: Math.round(w / 2), height: Math.round(h / 2), sharp: 2, name: `${w} wide at 200% zoom` }, port)])),
  welcome: checkWelcome,
  payday: checkPayday,
  same: (port) => checkSame('1.26.0', '', port),
  'same-1.25.0': (port) => checkSame('1.25.0', '', port),
  'same-1.24.0': (port) => checkSame('1.24.0', '', port),
  'same-1.23.0': (port) => checkSame('1.23.0', BEFORE, port),
};
const PARTS = Object.keys(JOBS);
const only = process.argv[2];
if (only && !PARTS.includes(only)) throw new Error(`Choose one of ${PARTS.join(', ')}`);
for (const part of PARTS.filter((p) => !only || p === only)) {
  const port = 8600 + 2 * PARTS.indexOf(part);
  const server = await serve(root, port);
  console.log(`--- ${part}`);
  try { await JOBS[part](port); } catch (error) { ok(part, error.stack ?? error); } finally { await server.stop(); }
}
console.log(failed ? `${failed} failed` : 'All good');
process.exitCode = failed ? 1 : 0;
