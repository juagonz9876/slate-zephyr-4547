// A small web server for trying the app on this computer only. Other devices can't connect:
// the app's encryption needs https, so it could not run on them this way anyhow.
// It only hands out the app's own files. Your budget data never passes through it.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { cachedFiles } from './stamp.mjs';

const port = Number(process.argv[2]) || 8080;
const allowed = new Set([...cachedFiles(), 'sw.js', 'robots.txt']);
const TYPES = { html: 'text/html', css: 'text/css', js: 'text/javascript', json: 'application/json', png: 'image/png', txt: 'text/plain' };

createServer(async (req, res) => {
  const file = req.url.split('?')[0].slice(1) || 'index.html';
  if (!allowed.has(file)) { res.writeHead(404).end('Not found'); return; }
  try {
    const body = await readFile(new URL(`../${file}`, import.meta.url));
    res.writeHead(200, { 'Content-Type': `${TYPES[file.split('.').pop()]}; charset=utf-8`, 'Cache-Control': 'no-cache' }).end(body);
  } catch { res.writeHead(500).end('Could not read file'); }
}).listen(port, '127.0.0.1', () => {
  console.log(`Open http://localhost:${port}`);
  console.log('Press Ctrl+C to stop.');
});
