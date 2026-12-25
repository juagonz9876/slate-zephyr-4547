// Turns a chosen picture into a small background. The picture is redrawn from its pixels, so the location,
// camera and date details hidden in the original file are not in the copy. The original is never saved.

import { BudgetError } from './engine.js';

export const MAX_SIDE = 1600;            // pixels, on the longer side
export const MAX_BYTES = 600 * 1024;     // of the saved copy
export const MAX_FILE = 40 * 1024 * 1024; // of the original
const UNREADABLE = 'This device can’t open that picture. Try a JPEG or PNG.';

/** Shrinks a size to fit, keeping its shape. Small pictures stay as they are. */
export function fitWithin(width, height, max = MAX_SIDE) {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Refuses files that are clearly not usable, before opening them. */
export function checkPhotoFile({ size, type }) {
  if (type && !type.startsWith('image/')) throw new BudgetError('Choose a picture.');
  if (type === 'image/svg+xml') throw new BudgetError(UNREADABLE);
  if (size > MAX_FILE) throw new BudgetError('That picture is too big. Choose one under 40 MB.');
}

/** A saved photo is JPEG data written as text. Anything else in a backup is refused. */
export const isPhotoText = (text) => typeof text === 'string' && text.length <= Math.ceil(MAX_BYTES / 3) * 4
  && text.startsWith('/9j/') && /^[A-Za-z0-9+/]+={0,2}$/.test(text);

const jpeg = (canvas, quality) => new Promise((resolve) => { canvas.toBlob(resolve, 'image/jpeg', quality); });

async function toText(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
}

export const photoBlob = (text) => new Blob([Uint8Array.from(atob(text), (c) => c.charCodeAt(0))], { type: 'image/jpeg' });

/** Gives back the small copy as text, ready to encrypt. */
export async function shrinkPhoto(file) {
  checkPhotoFile(file);
  const url = URL.createObjectURL(file);
  const canvas = document.createElement('canvas');
  try {
    const img = new Image();
    img.src = url;
    try { await img.decode(); } catch { throw new BudgetError(UNREADABLE); }
    if (!img.naturalWidth || !img.naturalHeight) throw new BudgetError(UNREADABLE);
    for (let side = MAX_SIDE; side >= 400; side = Math.round(side * 0.8)) {
      Object.assign(canvas, fitWithin(img.naturalWidth, img.naturalHeight, side));
      const pen = canvas.getContext('2d');
      pen.fillStyle = '#ffffff'; // behind see-through pictures
      pen.fillRect(0, 0, canvas.width, canvas.height);
      pen.drawImage(img, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.82, 0.65, 0.5]) {
        const blob = await jpeg(canvas, quality);
        if (blob?.type === 'image/jpeg' && blob.size <= MAX_BYTES) return await toText(blob);
      }
    }
    throw new BudgetError(UNREADABLE);
  } finally {
    canvas.width = canvas.height = 0; // iPhones are slow to give canvas memory back
    URL.revokeObjectURL(url);
  }
}
