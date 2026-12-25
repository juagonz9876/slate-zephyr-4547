// Fingerprints the app's files into sw.js, which tells phones that a new version is ready.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const swUrl = new URL('sw.js', root);

export const readSw = () => readFileSync(swUrl, 'utf8');
export const cachedFiles = () => [...readSw().match(/FILES = \[([\s\S]*?)\]/)[1].matchAll(/'([^']+)'/g)]
  .map((m) => m[1]).filter((f) => f !== './');

export function fingerprint() {
  const hash = createHash('sha256');
  const add = (name, bytes) => hash.update(name).update(bytes);
  for (const file of cachedFiles()) {
    const bytes = readFileSync(new URL(file, root));
    add(file, file.endsWith('.png') ? bytes : bytes.toString('utf8').replace(/\r\n/g, '\n'));
  }
  return hash.digest('hex').slice(0, 12);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(swUrl, readSw().replace(/STAMP = '[^']*'/, `STAMP = '${fingerprint()}'`));
  console.log(`sw.js stamped ${fingerprint()}`);
}
