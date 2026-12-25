// The passcode lock and the encryption. The passcode is never stored, only used to make the key.
// Security levels: 'strong', 'short' (4 to 6 digits) and 'none'. Data from before levels existed has no level: it is
// a strong passcode made of digits. With 'none' the key is saved next to the data, so only the phone itself protects it.
// AES-GCM scrambles the data and also detects a wrong key or any tampering.

import { BudgetError } from './engine.js';

export const ITERATIONS = 1_000_000; // makes every guess slow
const SALT_BYTES = 16;
const IV_BYTES = 12;
export const MAX_PASSCODE = 128;

const toText = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
};
const toBytes = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const random = (n) => crypto.getRandomValues(new Uint8Array(n));

const EASY = /^(password|passcode|qwerty|asdfgh|zxcvbn|letmein|iloveyou|welcome|budget)\d*[!.?]*$/i;
const EASY_PINS = ['2580', '0852', '1004', '2468', '1357', '1379', '13579', '24680', '246810', '159753', '147258', '142536'];

/** Returns a message when the passcode is not acceptable, otherwise null. */
export function passcodeProblem(passcode, level = 'strong') {
  const chars = [...passcode];
  const short = level === 'short';
  if (short && !/^\d{4,6}$/.test(passcode)) return 'Use 4 to 6 digits.';
  if (!short && chars.length < 6) return 'Use at least 6 characters.';
  if (!short && chars.length > MAX_PASSCODE) return `Use at most ${MAX_PASSCODE} characters.`;
  if (!passcode.trim()) return 'Use more than just spaces.';
  const steps = new Set(chars.slice(1).map((c, i) => c.codePointAt(0) - chars[i].codePointAt(0)));
  const inARow = steps.size === 1 && [0, 1, -1].includes([...steps][0]);
  const repeats = short && /^(\d{1,3})\1+$|^(\d)\2(\d)\3$/.test(passcode);
  if (inARow || repeats || (short ? EASY_PINS.includes(passcode) : EASY.test(passcode))) {
    return `That one is too easy to guess. Avoid ones like ${short ? '0000, 1234 or 1212' : '111111, 123456 or “password”'}.`;
  }
  return null;
}

async function deriveKey(passcode, salt, iterations, uses = ['encrypt', 'decrypt']) {
  // The same letters can be stored in more than one way (é), so they are put in one standard form. Digits are unchanged.
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(passcode.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: toBytes(salt), iterations }, base,
    { name: 'AES-GCM', length: 256 }, false, uses);
  return { key, salt, iterations };
}

/** Makes a new key from a passcode, with a fresh random salt. */
export async function createKey(passcode, level = 'strong') {
  const problem = passcodeProblem(passcode, level);
  if (problem) throw new BudgetError(problem);
  return { ...await deriveKey(passcode, toText(random(SALT_BYTES)), ITERATIONS), level };
}

/** Makes the key for backup files. It can only scramble, so keeping it on the phone doesn't let anyone open a backup. */
export async function createBackupKey(password, salt = toText(random(SALT_BYTES)), iterations = ITERATIONS) {
  const problem = passcodeProblem(password);
  if (problem) throw new BudgetError(problem);
  return { ...await deriveKey(password, salt, iterations, ['encrypt']), level: 'backup' };
}

/** "No passcode": a random key that is saved on the device as is. */
export const createDeviceKey = () => deviceSession({ raw: toText(random(32)), salt: toText(random(SALT_BYTES)) });

export async function deviceSession({ raw, salt }) {
  const key = await crypto.subtle.importKey('raw', toBytes(raw), 'AES-GCM', false, ['encrypt', 'decrypt']);
  return { key, salt, iterations: 0, level: 'none', raw };
}

// The readable header is checked too, so changing it makes the data refuse to open.
const header = (b) => new TextEncoder().encode(`budget-app|${b.version}|${b.iterations}|${b.salt}`);

/** Encrypts text. The result is safe to store or export. */
export async function seal(text, { key, salt, iterations, level }) {
  const box = { app: 'budget-app', version: 1, cipher: 'AES-256-GCM', kdf: level === 'none' ? 'none' : 'PBKDF2-SHA-256', iterations, salt };
  if (level) box.level = level; // tells the lock screen which keyboard to show and how strict to be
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
  if (box.level) session.level = box.level;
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

// ---------- Staying unlocked ----------

export const STAY_MINUTES = [5, 60, 1440];

/** Whether a saved "still unlocked" record can be used. A clock turned back never helps. */
export function staysOpen(record, box, now) {
  const passed = now - record?.last;
  return !!record?.key && record.salt === box.salt && STAY_MINUTES.includes(record.minutes)
    && passed >= 0 && passed < record.minutes * 60_000;
}

// ---------- Growing delay after wrong passcodes ----------

// Seconds, by number of wrong tries. Short passcodes have few combinations, so their waits grow faster.
const DELAYS = [0, 1, 2, 5, 15, 30, 60, 300, 900];
const SHORT_DELAYS = [0, 2, 5, 30, 60, 300, 900, 3600];

export const delayMs = (count, level) => {
  const delays = level === 'short' ? SHORT_DELAYS : DELAYS;
  return delays[Math.min(count, delays.length - 1)] * 1000;
};

/** How long until the next try. Turning the clock back gives the full delay again. */
export function waitMs(attempts, now, level) {
  if (!attempts) return 0;
  const full = delayMs(attempts.count, level);
  const passed = now - attempts.at;
  return passed < 0 ? full : Math.max(0, full - passed);
}
