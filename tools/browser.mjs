// Opens the app in this computer's Chrome, hidden and with a throwaway profile, for checks that need a real browser.
// Files the app saves, such as backups, go to `downloads` inside that profile, never to the person's Downloads folder.
// The whole folder is deleted by close(), or when the script stops with an error.
// Set CHROME to its path if it is installed somewhere unusual.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const chromePath = () => [process.env.CHROME, join(process.env.ProgramFiles ?? '', 'Google/Chrome/Application/chrome.exe'),
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome'].find((p) => p && existsSync(p));

// Small helpers available to every script run in the page.
const PAGE = `const q=s=>document.querySelector(s),w=ms=>new Promise(r=>setTimeout(r,ms)),txt=()=>document.body.innerText;
  const until=async(f,ms=15000)=>{const t=Date.now();for(;;){const v=await f();if(v)return v;if(Date.now()-t>ms)throw new Error('waited too long for '+f);await w(40)}};
  const fill=(root,values)=>{for(const [n,v] of Object.entries(values)){const all=[...q(root).querySelectorAll('[name="'+n+'"]')];const el=all.find(e=>e.type==='radio'&&e.value===v)??all[0];if(!el)throw new Error('no field '+n);if(el.type==='radio'||el.type==='checkbox')el.checked=!!v;else el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}))}};
  const submit=async(f)=>{const el=q(f);el.requestSubmit();await until(()=>!el.isConnected||!el.dataset.busy)};
  const go=async(to)=>{location.hash=to;await w(150)};
  const give=(sel,file)=>{const d=new DataTransfer();d.items.add(file);const i=q(sel);i.files=d.files;i.dispatchEvent(new Event('change',{bubbles:true}))};
  const dbDo=(mode,f)=>new Promise((res,rej)=>{const o=indexedDB.open('budget-app',1);o.onupgradeneeded=()=>o.result.createObjectStore('kv');o.onsuccess=()=>{const t=o.result.transaction('kv',mode);const r=f(t.objectStore('kv'));t.oncomplete=()=>{o.result.close();res(r?.result)};t.onabort=()=>rej(t.error)}});
  const get=(k)=>dbDo('readonly',s=>s.get(k)),put=(k,v)=>dbDo('readwrite',s=>s.put(v,k)),wipe=()=>dbDo('readwrite',s=>s.clear());`;

/** A day on which nothing in the saved data is due. Once its payout comes due, opening an old backup adds an entry and shows another message, so checks that compare a restored backup use this day. */
export const QUIET_DAY = '2026-12-30';

/** With `day`, the app believes it is that day. Its clock keeps running from noon. */
export async function openBrowser(url, { day } = {}) {
  const path = chromePath();
  if (!path) throw new Error('Chrome was not found. Set CHROME to its path.');
  const profile = mkdtempSync(join(tmpdir(), 'budget-check-'));
  const downloads = join(profile, 'downloads');
  mkdirSync(downloads);
  const chrome = spawn(path, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const closed = new Promise((r) => { chrome.once('exit', r); });
  const remove = () => rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); // Windows frees files late
  const abandoned = () => { chrome.kill(); try { remove(); } catch (error) { console.error(`Delete this folder by hand: ${profile}`, error.message); } };
  process.once('exit', abandoned);
  const port = await new Promise((resolve, reject) => {
    let said = '';
    chrome.stderr.on('data', (d) => { said += d; const m = said.match(/ws:\/\/[^:]+:(\d+)/); if (m) resolve(m[1]); });
    setTimeout(() => reject(new Error('Chrome did not start')), 20_000);
  });
  const target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  let n = 0;
  const waiting = new Map();
  const errors = [];
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) { const [ok, no] = waiting.get(m.id); waiting.delete(m.id); if (m.error) no(new Error(m.error.message)); else ok(m.result); return; }
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) errors.push(m.params.args.map((a) => a.description ?? a.value).join(' '));
  };
  ws.onclose = () => { for (const [, no] of waiting.values()) no(new Error('Chrome closed too early')); waiting.clear(); };
  const send = (method, params = {}) => new Promise((ok, no) => { waiting.set(++n, [ok, no]); ws.send(JSON.stringify({ id: n, method, params })); });
  await Promise.all(['Runtime.enable', 'Page.enable'].map((m) => send(m)));
  if (day) await send('Page.addScriptToEvaluateOnNewDocument', { source: `{const Real=Date,shift=${Date.parse(`${day}T12:00:00`) - Date.now()};Date=class extends Real{constructor(...x){if(x.length)super(...x);else super(Real.now()+shift)}static now(){return Real.now()+shift}}}` });
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads }); // if this fails, no check runs
  await send('Emulation.setDeviceMetricsOverride', { width: 440, height: 956, deviceScaleFactor: 1, mobile: true });

  const run = async (code) => {
    const r = await send('Runtime.evaluate', { expression: `(async()=>{${PAGE}${code}})()`, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const load = async () => {
    await send('Page.navigate', { url });
    for (let i = 0; ; i++) {
      await wait(100);
      try { if (await run("return document.readyState==='complete'&&!!q('#main h1')")) return; } catch { /* still loading */ }
      if (i > 150) throw new Error('The page did not load');
    }
  };
  const close = async () => {
    await send('Browser.close').catch(() => {});
    await Promise.race([closed, wait(10_000)]);
    chrome.kill();
    remove();
    process.off('exit', abandoned);
  };
  /** Waits for a file the page saved and gives its name. */
  const savedFile = async (pattern) => {
    for (let i = 0; i < 100; i++) {
      const name = readdirSync(downloads).find((f) => pattern.test(f));
      if (name) return name;
      await wait(100);
    }
    throw new Error(`No file like ${pattern} was saved in the temporary folder`);
  };
  return { run, load, send, close, errors, savedFile };
}

export async function serve(folder, port) {
  const server = spawn(process.execPath, [join(folder, 'tools/serve.mjs'), String(port)], { stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    await wait(100);
    try { await fetch(`http://localhost:${port}/sw.js`); return { stop: async () => { server.kill(); await wait(300); } }; } catch { /* not up yet */ }
  }
  throw new Error('The test server did not start');
}
