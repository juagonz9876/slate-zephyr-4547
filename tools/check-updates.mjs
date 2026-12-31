// The data safety rule, checked in a real browser: installs every released version, saves made-up data with it, and updates
// it to the files in this folder. Run it before every upload: node tools/check-updates.mjs
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SCHEMA_VERSION, openSaved } from '../js/engine.js';
import { QUIET_DAY, openBrowser, serve } from './browser.mjs';
import { releases } from './releases.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const versionIn = (folder) => readFileSync(join(folder, 'js/app.js'), 'utf8').match(/VERSION = '([^']+)'/)[1];
const stampIn = (folder) => readFileSync(join(folder, 'sw.js'), 'utf8').match(/STAMP = '([^']+)'/)[1];
const git = (...args) => execFileSync('git', ['-C', root, ...args], { maxBuffer: 1e8 });

// Data that makes one update step stop with an error, by the data version it leads to. Add a line for every new step.
const FORCED = [[7, "s.tabEntries=[{id:'unexpected'}]"], [8, "s.settings.features.statements='unexpected'"], [9, "s.settings.features.interest='unexpected'"], [10, "s.debts=[{id:'unexpected'}]"], [11, "s.plans=[{id:'unexpected'}]"], [12, "s.cash={unexpected:true}"], [13, "s.settings.features.protect='unexpected'"], [14, "s.settings.quickAmounts='unexpected'"]];

// Old versions are unpacked before any browser opens: this blocks the script, and a waiting browser would seem not to start.
const temporary = mkdtempSync(join(tmpdir(), 'budget-old-'));
process.once('exit', () => rmSync(temporary, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
function checkout(commit) {
  const folder = join(temporary, commit);
  mkdirSync(folder);
  execFileSync('tar', ['-xf', '-'], { cwd: folder, input: git('-c', 'core.autocrlf=false', 'archive', '--format=tar', commit), maxBuffer: 1e8 });
  return folder;
}

async function check({ version, state, backup, passcode }, old, port) {
  const results = [];
  const ok = (name, value) => results.push([value === true, `${version}: ${name}`, value]);
  const page = await openBrowser(`http://localhost:${port}/`, { day: QUIET_DAY });
  const { run, load } = page;
  let server = await serve(old, port);
  try {
    const hasPhotos = state.settings.appearance !== undefined;
    const readAll = `const V=await import('/js/vault.js');const all=async()=>{const {text,session}=await V.openWithPasscode(await get('vault'),'${passcode}');const p=await get('photo');return {state:JSON.parse(text),photo:p?await V.openWithKey(p,session):null}};`;
    const unlock = `await until(()=>q('[data-unlock]')&&!q('[data-unlock]').disabled);q('#main [name=passcode]').value='${passcode}';await submit('#main form');await until(()=>q('#tabs button'));await w(300);if(q('#sheet').open)q('#sheet [data-act=close]').click();await w(100);`;
    const buy = (note) => `await go('home');q('[data-act=purchase]').click();await until(()=>q('#sheet [name=amount]'));fill('#sheet',{amount:'0.01',note:'${note}'});q('#sheet form').requestSubmit();await until(()=>q('#sheet').open&&q('#sheet .pair [data-act=close]')||/^Purchase saved/.test(q('#toast').textContent));if(q('#sheet').open)q('#sheet form').requestSubmit();await until(()=>/^Purchase saved/.test(q('#toast').textContent));`;

    await load();
    // The old version's own code writes the data, with a made-up picture where it can have one.
    await run(`const V=await import('/js/vault.js');const s=${JSON.stringify(state)};const key=await V.createKey('${passcode}');
      if(${hasPhotos}){const c=document.createElement('canvas');c.width=600;c.height=900;const x=c.getContext('2d');for(let i=0;i<300;i++){x.fillStyle='hsl('+i*37%360+' 80% 50%)';x.fillRect(i*91%600,i*57%900,60,60)}
        s.settings.appearance.photo=true;await put('photo',await V.seal(c.toDataURL('image/jpeg',.8).split(',')[1],key))}
      await put('vault',await V.seal(JSON.stringify(s),key));`);
    await load();
    await run(unlock);
    ok('the old version is running and saves a purchase', await run(`${buy('Bought before the update')}await go('settings');return /Version ${version.replaceAll('.', '\\.')}/.test(txt())`));
    await run(`await navigator.serviceWorker.ready`);
    const before = await run(`${readAll}return {...await all(),raw:JSON.stringify(await get('vault'))}`);

    await server.stop();
    server = await serve(root, port);
    await load();
    await run(`await until(async()=>(await caches.keys()).join()==='budget-app-${stampIn(root)}',30000);await w(300)`);
    await load();
    ok('after the update it still asks for the same passcode, with no welcome story', await run(`return q('h1').textContent==='Budget is locked'&&!q('.story')`));
    await run(unlock);
    ok('unlocking opens Home, with no welcome story', await run(`return !q('.story')&&/Left to spend/.test(q('h1').textContent)`));
    ok('the new version is running', await run(`await go('settings');return /Version ${versionIn(root).replaceAll('.', '\\.')}/.test(txt())`));
    const shown = `await go('home');return [...document.querySelectorAll('.envelope .amount')].map(e=>e.textContent).join()`;
    const money = (cents) => `${cents < 0 ? '−' : ''}$${(Math.abs(cents) / 100).toFixed(2).replace(/\B(?=(\d{3})+\.)/g, ',')}`;
    const expected = before.state.envelopes.filter((e) => !e.archived).map((e) => money(e.balanceCents)).join();
    const now = await run(shown);
    ok('every balance is the same on screen', now === expected || [expected, now]);
    ok('looking around did not rewrite the saved data', await run(`return JSON.stringify(await get('vault'))===${JSON.stringify(before.raw)}`));
    if (hasPhotos) ok('the photo and theme are back', await run(`await until(()=>q('#backdrop').classList.contains('photo'));return document.documentElement.classList.contains('light')`));

    ok('the welcome can be replayed from Settings, and saves nothing', await run(`const seen=[];await go('home');q('#tabs [data-to=settings]').click();await w(150);q('[data-to="settings/start-over"]').click();await w(150);q('[data-act=story-replay]').click();await w(150);
      for(;;){seen.push(q('.story').dataset.story);const next=q('.story .btn.main');next.click();await w(150);if(!q('.story'))break}
      return seen.join()==='0,1,2,3'&&location.hash==='#settings/start-over'&&JSON.stringify(await get('vault'))===${JSON.stringify(before.raw)}`));

    ok('Help opens from Settings, searches, goes back, and saves nothing', await run(`const db=async()=>JSON.stringify([await dbDo('readonly',s=>s.getAllKeys()),await get('vault')]);const was=await db();
      const tap=async(s)=>{q(s).click();await w(120)};q('#tabs [data-to=settings]').click();await w(120);await tap('[data-to=help]');const all=()=>document.querySelectorAll('#help-results .row').length;const n=all();
      const box=q('[data-help]');box.value='rent';box.dispatchEvent(new Event('input',{bubbles:true}));const few=all();await tap('[data-to="help/bill"]');const page=q('ol.steps').children.length;
      await tap('[data-to=help]');const kept=q('[data-help]').value==='rent'&&all()===few;await tap('[data-to=settings].link');await tap('[data-to=help]');
      return n===33&&few>0&&few<9&&page===6&&kept&&all()===33&&await db()===was`));

    // The same data opened in Spanish and back, with nothing in it changed.
    const speak = async (to) => { await run(`await put('language','${to}')`); await load(); await run(unlock); };
    await speak('es');
    ok('it opens in Spanish with the same balances, and the saved data is not touched', await run(`const same=await (async()=>{${shown}})();if(same!==${JSON.stringify(now)}||!/Disponible para gastar/.test(txt()))return same;for(const p of ['payday','spending','history','settings','settings/features','help'])await go(p);return document.documentElement.lang==='es'&&JSON.stringify(await get('vault'))===${JSON.stringify(before.raw)}`));
    await speak('en');
    ok('and back in English, still the same', await run(`return JSON.stringify(await get('vault'))===${JSON.stringify(before.raw)}&&/Left to spend/.test(txt())`));

    await run(buy('Bought after the update'));
    const after = await run(`${readAll}return all()`);
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const added = after.state.history.at(-1);
    ok('all earlier history is untouched', same(after.state.history.slice(0, -1), before.state.history) && added.note === 'Bought after the update');
    ok('tabs are untouched, or start off and empty', same([after.state.people, after.state.tabEntries], [before.state.people ?? [], before.state.tabEntries ?? []]) && (before.state.settings.features.lending !== undefined || after.state.settings.features.lending === false));
    ok('statements are as they were, or start off', after.state.settings.features.statements === (before.state.settings.features.statements ?? false));
    ok('interest is as it was, or starts off', after.state.settings.features.interest === (before.state.settings.features.interest ?? false));
    ok('I owe is as it was, or starts off and empty', same([after.state.debts, after.state.settings.features.owing], [before.state.debts ?? [], before.state.settings.features.owing ?? false]));
    ok('payoff plans are as they were, or start off and empty', same([after.state.plans, after.state.settings.features.payoff], [before.state.plans ?? [], before.state.settings.features.payoff ?? false]));
    const cashOf = ({ cash, settings: { features: f } }) => [cash ?? { start: 'bank', moves: [], checklists: [] }, ...['cash', 'checklist', 'totals'].map((k) => f[k] ?? false)];
    ok('cash and bank is as it was, or starts off and empty', same(cashOf(after.state), cashOf(before.state)));
    ok('protected envelopes are as they were, or start off', after.state.settings.features.protect === (before.state.settings.features.protect ?? false));
    ok('add or take out money is as it was, or starts off with its own quick amounts', same([after.state.settings.features.inout, after.state.settings.quickAmounts], [before.state.settings.features.inout ?? false, before.state.settings.quickAmounts ?? [500, 1000, 2000, 5000, 10000]]));
    ok('envelopes, payouts and categories are untouched', same(after.state.envelopes.map((e) => ({ ...e, balanceCents: e.balanceCents - (e.id === added.envelopeId ? added.amountCents : 0) })), before.state.envelopes)
      && same([after.state.scheduledPayouts, after.state.categories, after.state.quickAdds], [before.state.scheduledPayouts, before.state.categories, before.state.quickAdds ?? []]));
    const lost = Object.entries(before.state.settings).filter(([k, v]) => !['reset', 'features'].includes(k) && !same(after.state.settings[k], v)).map(([k]) => k);
    for (const group of ['reset', 'features']) for (const [k, v] of Object.entries(before.state.settings[group] ?? {})) if (!same(after.state.settings[group][k], v)) lost.push(`${group}.${k}`);
    ok('every setting is kept', lost.length === 0 || lost);
    ok('the photo is kept', after.photo === before.photo && !!after.photo === hasPhotos);
    await load();
    await run(unlock);
    ok('it opens again after saving in the new format', await run(`await go('history');return /Bought before the update/.test(txt())&&/Bought after the update/.test(txt())`));

    await run(`await go('settings/security');q('[data-act=backup]').click()`);
    ok('a new backup is saved, in the temporary folder', /^budget-backup-.*\.json$/.test(await page.savedFile(/^budget-backup-.*\.json$/)));

    const restore = (then) => `give('[data-restore]',new File([${JSON.stringify(JSON.stringify(backup))}],'backup.json'));await until(()=>q('#sheet [name=passcode]'));q('#sheet [name=passcode]').value='${passcode}';await submit('#sheet form');${then}`;
    const matches = `const n=(await all()).state,o=${JSON.stringify(state)};return JSON.stringify([n.history,n.scheduledPayouts])===JSON.stringify([o.history,o.scheduledPayouts])&&n.envelopes.every((e,i)=>e.balanceCents===o.envelopes[i].balanceCents)`;
    ok('its old backup file replaces the budget', await run(`await go('settings/security');${restore("await until(()=>/Replace everything/.test(q('#sheet-title').textContent));q('#sheet form').requestSubmit();await until(()=>q('#toast').textContent==='Backup restored');")}${readAll}${matches}`));
    await run('await wipe()');
    await load();
    ok('its old backup file opens on a new phone', await run(`q('[data-act=story-end]')?.click();await until(()=>q('[data-restore]'));${restore("await until(()=>q('#toast').textContent==='Backup restored');")}${readAll}${matches}`));
    ok('no page errors', page.errors.length === 0 || page.errors);

    // An update that can't work must leave everything as it is.
    const problems = [['data from a newer version', 's.schemaVersion=99']];
    if (state.schemaVersion < SCHEMA_VERSION) problems.push(['an update that finds a wrong balance', 's.envelopes[0].balanceCents+=1'], ...FORCED.filter(([before]) => state.schemaVersion < before).map(([before, damage]) => [`the update step to data version ${before}, forced to fail`, damage]));
    for (const language of ['en', 'es']) for (const [what, damage] of problems) {
      const says = { en: ['data is safe', 'Nothing was changed or deleted'], es: ['datos están a salvo', 'No se cambió ni se borró nada'] }[language];
      const kept = await run(`const V=await import('/js/vault.js');const s=${JSON.stringify(state)};${damage};await wipe();const b=await V.seal(JSON.stringify(s),await V.createKey('${passcode}'));await put('vault',b);await put('language','${language}');return JSON.stringify(b)`);
      await load();
      ok(`${what}${language === 'es' ? ', in Spanish' : ''}: a clear message, and nothing is overwritten`, await run(`q('#main [name=passcode]').value='${passcode}';await submit('#main form');await until(()=>/${says[0]}/.test(q('h1').textContent));await w(200);
        return JSON.stringify(await get('vault'))===${JSON.stringify(kept)}&&/${says[1]}/.test(txt())&&!!q('[data-act=save-original]')`));
    }
  } catch (error) { ok('finished', String(error.stack).slice(0, 700)); } finally {
    await server.stop();
    await page.close();
  }
  return results;
}

/** A new person, from the welcome to Home, with each kind of lock. Counts every tap in the app, also the ones into a passcode field. */
async function newPerson(port) {
  const results = [];
  const ok = (name, value) => results.push([value === true, `new user: ${name}`, value]);
  const server = await serve(root, port);
  const page = await openBrowser(`http://localhost:${port}/`);
  const { run, load } = page;
  const taps = {};
  try {
    for (const [level, skip] of ['strong', 'short', 'none'].flatMap((l) => [[l, false], [l, true]])) {
      await load();
      await run('await wipe()');
      await load();
      const secret = { strong: 'made up words here', short: '482915' }[level];
      const name = `${level}${skip ? ', skipping the welcome' : ''}`;
      const [count, screens] = await run(`let n=0;const tap=async(s)=>{const el=q(s);if(!el)throw new Error('nothing to tap at '+s);n++;el.click();await w(80)};const seen=[];
        if(${skip})await tap('.story [data-act=story-end]');else while(q('.story')){seen.push(q('.story').dataset.story);await tap('.story .btn.main')}
        await until(()=>q('[data-form=first-passcode]'));
        if('${level}'!=='strong')await tap('[name=level][value=${level}]');
        if('${level}'!=='none'){await tap('[name=passcode]');fill('#main',{passcode:'${secret}'});await tap('[name=again]');fill('#main',{again:'${secret}'});await tap('[name=understood]')}
        await tap('[data-form=first-passcode] .btn.main');await until(()=>q('[data-form=setup]'));
        await tap('[data-act=preset][data-id=simple]');await tap('[data-form=setup] .btn.main');
        if('${level}'==='strong'){await until(()=>q('[data-act=first-export]'));await tap('[data-act=first-export]');await until(()=>q('[data-act=first-finish]')&&!q('[data-act=first-finish]').disabled);await tap('[data-act=first-finish]')}
        await until(()=>q('#tabs button'));await w(200);if(!/Left to spend/.test(q('h1').textContent))throw new Error('not on Home');return [n,seen.join()]`);
      taps[name] = count;
      ok(`${name}: reaches Home`, screens === (skip ? '' : '0,1,2,3') || screens);
      await load();
      ok(`${name}: opening the app again shows no welcome`, await run("await w(200);return !q('.story')"));
    }
    ok('the same number of taps as before 1.17.0', JSON.stringify(Object.values(taps)) === '[12,9,11,8,8,5]' || taps);
    ok('no page errors', page.errors.length === 0 || page.errors);
  } catch (error) { ok('finished', String(error.stack).slice(0, 700)); } finally {
    await server.stop();
    await page.close();
  }
  console.table(taps);
  return results;
}

/** The way back: what this version saves opens in the version before it, if both have the same data version. */
async function wayBack(before, old, port) {
  const results = [];
  const ok = (name, value) => results.push([value === true, `back to ${before.version}: ${name}`, value]);
  const { openSaved: openOld, SCHEMA_VERSION: oldSchema } = await import(pathToFileURL(join(old, 'js/engine.js')));
  if (oldSchema !== SCHEMA_VERSION) return [[true, `back to ${before.version}: not possible, because the data version changed`]];
  for (const { version, state } of releases) {
    const text = JSON.stringify(openSaved(JSON.stringify(state)));
    let got;
    try { got = JSON.stringify(openOld(text)); } catch (error) { got = String(error); }
    ok(`the data of ${version}, saved by this version, is the same there`, got === text || got.slice(0, 200));
  }
  let server = await serve(root, port);
  const page = await openBrowser(`http://localhost:${port}/`);
  const { run, load } = page;
  try {
    const { state, passcode } = before;
    const unlock = `await until(()=>q('[data-unlock]')&&!q('[data-unlock]').disabled);q('#main [name=passcode]').value='${passcode}';await submit('#main form');await until(()=>q('#tabs button'));await w(300);if(q('#sheet').open)q('#sheet [data-act=close]').click();await w(100);`;
    const buy = (note) => `await go('home');q('[data-act=purchase]').click();await until(()=>q('#sheet [name=amount]'));fill('#sheet',{amount:'0.01',note:'${note}'});q('#sheet form').requestSubmit();await until(()=>q('#sheet').open&&q('#sheet .pair [data-act=close]')||/^Purchase saved/.test(q('#toast').textContent));if(q('#sheet').open)q('#sheet form').requestSubmit();await until(()=>/^Purchase saved/.test(q('#toast').textContent));`;
    const saved = `const V=await import('/js/vault.js');const all=async()=>(await V.openWithPasscode(await get('vault'),'${passcode}')).text;const shown=()=>[...document.querySelectorAll('.envelope .amount')].map(e=>e.textContent).join();`;
    await load();
    await run(`const V=await import('/js/vault.js');await put('vault',await V.seal(${JSON.stringify(JSON.stringify(state))},await V.createKey('${passcode}')))`);
    await load();
    await run(unlock);
    await run(`${buy('Bought in this version')}await go('home')`);
    const [text, amounts, ours] = await run(`${saved}await go('settings');const v=txt().match(/Version ([\\d.]+)/)[1];await go('home');return [await all(),shown(),v]`);
    ok('this version saved it', ours === versionIn(root) && /Bought in this version/.test(text));
    await run('await navigator.serviceWorker.ready');
    await server.stop();
    server = await serve(old, port);
    await load();
    await run(`await until(async()=>(await caches.keys()).join()==='budget-app-${stampIn(old)}',30000);await w(300)`);
    await load();
    await run(unlock);
    const back = await run(`${saved}await go('settings');const v=txt().match(/Version ([\\d.]+)/)[1];await go('home');return [await all(),shown(),v]`);
    ok('the older version is running', back[2] === before.version || back[2]);
    ok('every balance is the same on screen, and the saved data is not touched', (back[1] === amounts && back[0] === text) || [amounts, back[1]]);
    ok('it goes on working', await run(`${buy('Bought in the older one')}await go('history');return /Bought in this version/.test(txt())&&/Bought in the older one/.test(txt())`));
    ok('no page errors', page.errors.length === 0 || page.errors);
  } catch (error) { ok('finished', String(error.stack).slice(0, 700)); } finally { await server.stop(); await page.close(); }
  return results;
}

const folders = releases.map((r) => checkout(r.commit));
// Six browsers at a time. All at once overloads the computer, and then a check fails only because it waited too long.
const previous = releases.findLastIndex((r) => r.version !== versionIn(root));
const jobs = [() => newPerson(8109), () => wayBack(releases[previous], folders[previous], 8108), ...releases.map((r, i) => () => check(r, folders[i], 8110 + i))];
const done = [];
let next = 0;
await Promise.all(Array.from({ length: 6 }, async () => { while (next < jobs.length) { const i = next++; done[i] = await jobs[i](); } }));
const results = done.flat();
for (const [good, name, value] of results) console.log(good ? 'ok  ' : 'FAIL', name, good ? '' : value);
const failed = results.filter(([good]) => !good).length;
console.log(`${results.length - failed} passed, ${failed} failed. Updated to ${versionIn(root)} from ${releases.map((r) => r.version).join(', ')}.`);
process.exitCode = failed ? 1 : 0;
