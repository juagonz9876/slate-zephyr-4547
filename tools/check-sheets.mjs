// Whether every sheet opens at its full height, and sits right above the keyboard while someone types. Run it before an upload: node tools/check-sheets.mjs
// This computer has no on-screen keyboard, so what a phone says about it is imitated, also when the phone is wrong, late or says nothing.
// Each part can run on its own, and two at a time at most: node tools/check-sheets.mjs wrong-en (or any other name in PARTS)
//   wrong-en, wrong-es    every sheet after a wrong, late or missing report about the keyboard. In Spanish on the smallest screen, with double text
//   zoomed                every sheet while the screen is zoomed in with two fingers. Nothing is imitated here
//   typing, typing-small  every sheet with a text box while someone types in it, changes boxes and stops
//   other                 questions, backups, setup, one sheet after another, fast taps, turning the phone, and the outline on the title
// A folder with another version after the part shows whether that version has the fault: node tools/check-sheets.mjs wrong-en some/folder
import { fileURLToPath } from 'node:url';
import { backup, data, open, walk } from './access.mjs';
import { serve } from './browser.mjs';

const root = process.argv[3] ?? fileURLToPath(new URL('../', import.meta.url));
let failed = 0;
const ok = (name, good) => { console.log(good === true ? 'ok  ' : 'FAIL', name, good === true ? '' : good || ''); if (good !== true) failed += 1; };
/** Up to three examples, and how many there are. */
const none = (bad) => (bad.length ? `${bad.length}: ${bad.slice(0, 3).map((x) => JSON.stringify(x)).join(' ')}` : true);

/** The installed app on an imitated phone. `KB(346)` says that a keyboard covers 346, and `KB(0, false)` closes it without saying so. */
const PHONE = `navigator.__defineGetter__('standalone',()=>true);{let height=null;const P=VisualViewport.prototype,real=(k)=>Object.getOwnPropertyDescriptor(P,k).get,H=real('height'),T=real('offsetTop');
  Object.defineProperty(P,'height',{get(){return height??H.call(this)}});Object.defineProperty(P,'offsetTop',{get(){return height===null?T.call(this):0}});
  window.KB=(covers,tell=true)=>{height=covers?innerHeight-covers:null;if(tell)visualViewport.dispatchEvent(new Event('resize'))}}`;
async function phone(port, language, { width = 440, height = 956, size } = {}) {
  const page = await open(port, language, data, { size });
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }, { name: 'display-mode', value: 'standalone' }] });
  await page.send('Emulation.setFocusEmulationEnabled', { enabled: true }); // a hidden window has no focus of its own, and then a box that loses its place says nothing
  await page.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 62, bottom: 34 } });
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: PHONE });
  await page.screen(width, height);
  await page.fresh();
  const run = (code) => page.run(`const frames=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(r,15)))),box=()=>{const r=q('#sheet').getBoundingClientRect();return [r.top,r.bottom].map(Math.round).join('-')},
    shut=async()=>{if(q('#sheet').open)q('#sheet').close();await w(30)},title=()=>q('#sheet-title').textContent,
    typed=()=>[...q('#sheet').querySelectorAll('input:not([type=radio],[type=checkbox],[type=date],[type=color],[type=file],[type=range]),textarea')].filter(e=>e.checkVisibility()&&!e.disabled);${code}`);
  return { ...page, run };
}

/** The same sheet in every way it can go wrong, and as it should be. */
const EVERY_WAY = `const seen={};seen['a report that stays wrong']=box();
  KB(346);KB(0,false);await frames();seen['one wrong report']=box();
  const at=typed()[0];at?.focus();KB(346);await frames();at?.blur();KB(346);KB(0,false);await frames();seen['a late report']=box();
  at?.focus();KB(346);await frames();at?.blur();KB(0,false);await frames();seen['no report']=box();
  KB(0);await frames();const full=box();`;

async function wrong(port, language, look) {
  const page = await phone(port, language, look);
  try {
    const bad = [];
    const covers = Math.round((look?.height ?? 956) * 0.677); // as much as in the picture of a phone that had this fault
    await page.run(`KB(${covers})`);
    const forms = await walk(page, async (where) => {
      const r = await page.run(`if(!q('#sheet').open)return null;${EVERY_WAY}KB(${covers});return {title:title(),full,end:full.endsWith('-'+innerHeight),seen}`);
      if (!r) return;
      if (!r.end) bad.push([where, r.title, 'does not reach the end of the screen', r.full]);
      for (const [how, is] of Object.entries(r.seen)) if (is !== r.full) bad.push([where, r.title, how, is, 'instead of', r.full]);
    });
    ok(`${language}: ${forms} sheets were opened`, forms > 55 || forms);
    ok(`${language}: every sheet has its full height after a wrong, late or missing report`, none(bad));
    ok(`${language}: no page errors`, page.errors.length ? page.errors : true);
  } finally { await page.close(); }
}

async function zoomed(port) {
  const page = await phone(port, 'en');
  try {
    const bad = [];
    const forms = await walk(page, async (where) => {
      if (!await page.run("return q('#sheet').open")) return;
      const full = await page.run('await frames();return box()');
      await page.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 });
      const [scale, near] = await page.run('await frames();return [visualViewport.scale,box()]');
      await page.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
      const back = await page.run('await frames();return box()');
      if (scale !== 2 || near !== full || back !== full) bad.push([where, `zoom ${scale}`, near, back, 'instead of', full]);
    });
    ok(`${forms} sheets have their full height while zoomed in, and afterwards`, forms > 55 ? none(bad) : forms);
  } finally { await page.close(); }
}

async function typing(port, look) {
  const page = await phone(port, 'en', look);
  const covers = Math.round((look?.height ?? 956) * 0.38);
  try {
    const bad = { above: [], late: [], next: [], stop: [] };
    let n = 0;
    await walk(page, async (where) => {
      const r = await page.run(`if(!q('#sheet').open)return null;KB(0);await frames();const full=box(),[at,next]=typed();if(!at)return null;const edge=()=>{const r=q('#sheet').getBoundingClientRect();return [Math.round(innerHeight-r.bottom),r.top>=60]};
        at.focus();KB(${covers});await frames();const above=edge();at.blur();KB(0);await frames();
        at.focus();KB(${covers},false);await w(440);const late=edge();next?.focus();await frames();const moved=next?edge():above;
        document.activeElement.blur();KB(0,false);await frames();const stop=box();KB(0);return {above,late,moved,stop,full}`);
      if (!r) return;
      n += 1;
      const right = JSON.stringify([covers, true]);
      if (JSON.stringify(r.above) !== right) bad.above.push([where, r.above]);
      if (JSON.stringify(r.late) !== right) bad.late.push([where, r.late]);
      if (JSON.stringify(r.moved) !== right) bad.next.push([where, r.moved]);
      if (r.stop !== r.full) bad.stop.push([where, r.stop, 'instead of', r.full]);
    });
    ok(`${n} sheets with a text box were typed in`, n > 45 || n);
    ok('each one sits right above the keyboard, with its top on the screen', none(bad.above));
    ok('also when the phone says nothing about the keyboard', none(bad.late));
    ok('and when the place moves to the next box', none(bad.next));
    ok('each one has its full height again when the typing stops', none(bad.stop));
  } finally { await page.close(); }
}

async function other(port) {
  const page = await phone(port, 'en');
  const { run } = page;
  /** Opens one sheet and tries every way it can go wrong. */
  const sheet = async (name, code) => {
    const r = await run(`KB(0);await shut();${code}KB(647);await frames();${EVERY_WAY}await shut();return [full.endsWith('-'+innerHeight),full,seen]`).catch((error) => error.message);
    ok(`full height: ${name}`, Array.isArray(r) ? (r[0] && Object.values(r[2]).every((x) => x === r[1])) || r : r);
  };
  try {
    await sheet('the question before going below zero', "await go('home');q('[data-act=purchase]').click();fill('#sheet',{amount:'99999',note:'Made up'});q('#sheet form').requestSubmit();await until(()=>q('#sheet .pair'));");
    await sheet('the question before deleting', "await go('history');q('[data-act=entry]').click();await w(100);[...q('#sheet').querySelectorAll('button')].find(b=>/^del|void/.test(b.dataset.act)).click();await until(()=>q('#sheet .pair'));");
    await sheet('opening a backup', `await go('settings/security');give('[data-restore]',new File([${JSON.stringify(JSON.stringify(backup))}],'b.json'));await until(()=>q('#sheet').open);`);
    const swap = await run("KB(0);await shut();await go('home');q('[data-act=purchase]').click();await frames();fill('#sheet',{amount:'99999',note:'Made up'});q('#sheet [name=note]').focus();KB(346);await frames();const was=box();q('#sheet form').requestSubmit();await until(()=>q('#sheet .pair'));KB(0,false);await frames();const is=box();KB(0);await frames();const full=box();await shut();return [was.endsWith('-610'),is===full,was,is,full]");
    ok('a question that takes the place of a form while someone types', (swap[0] && swap[1]) || swap);
    const again = await run("KB(0);await go('home');q('[data-act=purchase]').click();await frames();const full=box();q('#sheet [name=amount]').focus();KB(346);await frames();await shut();KB(0,false);q('[data-act=purchase]').click();await frames();const is=box();await shut();return is===full||[is,full]");
    ok('a sheet that was closed while someone typed, opened again', again);
    const away = await run("KB(0);await frames();q('[data-act=purchase]').click();await frames();const full=box();q('#sheet [name=amount]').focus();KB(346);await frames();KB(0,false);document.dispatchEvent(new Event('visibilitychange'));await frames();const is=box();await shut();return is===full||[is,full]");
    ok('a sheet after going to another app and back, with the place still in a box', away);
    // Fast taps and turning the phone, on every screen size.
    const short = [];
    for (const [width, height] of [[320, 568], [375, 667], [390, 844], [440, 956], [956, 440]]) {
      await page.screen(width, height);
      const full = await run("KB(0);await shut();await w(100);q('[data-act=purchase]').click();await frames();const b=box();await shut();return b");
      const fast = await run(`let bad=0;for(let i=0;i<20;i++){q('[data-act=purchase]').click();q('#sheet [name=amount]').focus();KB(200);q('#sheet').close();KB(0,false);q('[data-act=purchase]').click();await w(i%4*8);if(box()!=='${full}')bad++;q('#sheet').close()}await shut();return bad`);
      if (fast) short.push([width, height, 'fast taps', fast]);
      for (let i = 0; i < 3; i += 1) {
        await page.screen(height, width);
        await run("q('#main [data-act=purchase]').click();q('#sheet [name=amount]').focus();KB(200);await frames();await shut()");
        await page.screen(width, height);
        const is = await run("KB(0,false);q('[data-act=purchase]').click();await frames();await w(60);const b=box();await shut();KB(0);return b");
        if (is !== full) short.push([width, height, 'after turning', is, full]);
      }
    }
    ok('115 openings with fast taps and after turning the phone, on five screens', none(short));
    await page.screen(440, 956);

    // The outline on the title. This browser decides by itself when a title shows its place, so that is forced here, as an iPhone does.
    await page.send('DOM.enable'); await page.send('CSS.enable');
    const outline = async (how, act, wanted) => {
      await run("KB(0);await shut();await go('home');scrollTo(0,0);await frames()");
      await act();
      await run("await until(()=>q('#sheet').open)");
      const { root: { nodeId } } = await page.send('DOM.getDocument');
      const title = await page.send('DOM.querySelector', { nodeId, selector: '#sheet-title' });
      await page.send('CSS.forcePseudoState', { nodeId: title.nodeId, forcedPseudoClasses: ['focus', 'focus-visible'] });
      const is = await run("return [getComputedStyle(q('#sheet-title')).outlineStyle,document.activeElement===q('#sheet-title')]");
      ok(`the outline on the title ${wanted === 'none' ? 'is hidden' : 'stays'} ${how}, and the place is on the title`, (is[0] === wanted && is[1]) || is);
    };
    const middle = () => run("q('[data-act=purchase]').scrollIntoView({block:'center'});await frames();const r=q('[data-act=purchase]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}");
    const finger = async () => {
      await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...await middle(), radiusX: 12, radiusY: 12 }] });
      await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    await outline('after a finger', finger, 'none');
    await outline('with a keyboard', async () => { await run("q('[data-act=purchase]').focus()"); await page.press('Tab'); await page.press('Tab', true); await page.press('Enter'); }, 'solid');
    await outline('after a finger again', finger, 'none');
    await outline('with VoiceOver, when its tap has no press', () => run("q('[data-act=purchase]').click()"), 'solid');
    await outline('after a finger once more', finger, 'none');
    await outline('with VoiceOver, when its press has no size', () => run("const b=q('[data-act=purchase]');b.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'touch',width:1,height:1}));b.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1}))"), 'solid');

    // Before there is a budget.
    await page.fresh('en', null);
    await run("while(q('.story')){q('.story .btn.main').click();await w(150)}await until(()=>q('[name=level][value=none]'));q('[name=level][value=none]').click();q('#main form').requestSubmit();await until(()=>q('[data-form=setup]'))");
    await sheet('your own envelope, in the setup', "for(const e of document.querySelectorAll('#main details'))e.open=true;q('[data-act=add-own]').click();await w(150);");
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: "navigator.__defineGetter__('standalone',()=>false)" });
    await page.fresh('en', null);
    await sheet('the Home Screen guide', "while(q('.story')&&!q('[data-act=home-screen]')){q('.story .btn.main').click();await w(150)}q('[data-act=home-screen]').click();await w(100);");
    ok('no page errors', page.errors.length ? page.errors : true);
  } finally { await page.close(); }
}

const JOBS = {
  'wrong-en': (port) => wrong(port, 'en'),
  'wrong-es': (port) => wrong(port, 'es', { width: 320, height: 568, size: 34 }),
  zoomed,
  typing: (port) => typing(port),
  'typing-small': (port) => typing(port, { width: 320, height: 568, size: 34 }),
  other,
};
const PARTS = Object.keys(JOBS);
const only = process.argv[2];
if (only && !PARTS.includes(only)) throw new Error(`Choose one of ${PARTS.join(', ')}`);
for (const part of PARTS.filter((p) => !only || p === only)) {
  const port = 8700 + PARTS.indexOf(part) + (process.argv[3] ? 10 : 0);
  const server = await serve(root, port);
  console.log(`--- ${part}`);
  try { await JOBS[part](port); } catch (error) { ok(part, error.stack ?? error); } finally { await server.stop(); }
}
console.log(failed ? `${failed} failed` : 'All good');
process.exitCode = failed ? 1 : 0;
