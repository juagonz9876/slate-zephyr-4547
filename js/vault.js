// The passcode lock and the encryption. The passcode is never stored, only used to make the key.
// AES-GCM scrambles the data and also detects a wrong key or any tampering.

import { BudgetError } from './engine.js';

export const ITERATIONS = 1_000_000; // makes every guess slow
const SALT_BYTES = 16;
const IV_BYTES = 12;

const toText = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
};
const toBytes = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const random = (n) => crypto.getRandomValues(new Uint8Array(n));

/** Returns a message when the passcode is not acceptable, otherwise null. */
export function passcodeProblem(passcode) {
  if (!/^\d{6,64}$/.test(passcode)) return 'Use at least 6 digits, numbers only.';
  const steps = new Set([...passcode].slice(1).map((d, i) => d - passcode[i]));
  if (steps.size === 1 && [0, 1, -1].includes([...steps][0])) return 'That one is too easy to guess. Avoid 111111 or 123456.';
  return null;
}

async function deriveKey(passcode, salt, iterations) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(passcode), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: toBytes(salt), iterations }, base,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return { key, salt, iterations };
}

/** Makes a new key from a passcode, with a fresh random salt. */
export async function createKey(passcode) {
  const problem = passcodeProblem(passcode);
  if (problem) throw new BudgetError(problem);
  return deriveKey(passcode, toText(random(SALT_BYTES)), ITERATIONS);
}

// The readable header is checked too, so changing it makes the data refuse to open.
const header = (b) => new TextEncoder().encode(`budget-app|${b.version}|${b.iterations}|${b.salt}`);

/** Encrypts text. The result is safe to store or export. */
export async function seal(text, { key, salt, iterations }) {
  const box = { app: 'budget-app', version: 1, cipher: 'AES-256-GCM', kdf: 'PBKDF2-SHA-256', iterations, salt };
  const iv = random(IV_BYTES);
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: header(box) }, key, new TextEncoder().encode(text));
  return { ...box, iv: toText(iv), data: toText(new Uint8Array(data)) };
}

/** Decrypts with a key that is already unlocked. */
export async function openWithKey(box, { key }) {
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: toBytes(box.iv), additionalData: header(box) }, key, toBytes(box.data));
    return new TextDecoder().decode(plain);
  } catch {
    throw new BudgetError('Wrong passcode.');
  }
}

/** Decrypts with a passcode. Gives back the text and the key, for saving later. */
export async function openWithPasscode(box, passcode) {
  const session = await deriveKey(passcode, box.salt, box.iterations);
  return { text: await openWithKey(box, session), session };
}

/** Checks that a file really is an encrypted backup before asking for its passcode. */
export function readBox(text) {
  const no = () => { throw new BudgetError('That file isn’t an encrypted Budget backup.'); };
  let b;
  try { b = JSON.parse(text); } catch { no(); }
  if (b?.app !== 'budget-app' || b.version !== 1) no();
  if (!Number.isInteger(b.iterations) || b.iterations < 600_000 || b.iterations > 10_000_000) no();
  try {
    if (toBytes(b.salt).length !== SALT_BYTES || toBytes(b.iv).length !== IV_BYTES || toBytes(b.data).length < 16) no();
  } catch { no(); }
  return b;
}

// ---------- Growing delay after wrong passcodes ----------

const DELAYS = [0, 1, 2, 5, 15, 30, 60, 300, 900]; // seconds, by number of wrong tries

export const delayMs = (count) => DELAYS[Math.min(count, DELAYS.length - 1)] * 1000;

/** How long until the next try. Turning the clock back gives the full delay again. */
export function waitMs(attempts, now) {
  if (!attempts) return 0;
  const full = delayMs(attempts.count);
  const passed = now - attempts.at;
  return passed < 0 ? full : Math.max(0, full - passed);
}
