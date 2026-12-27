// Writes a PDF file by hand, with no library. It draws the parts of a statement (see statement.js) on 8.5 by 11 inch pages.
//
// Ordinary text uses Helvetica, which every PDF reader has, so its letter widths are listed here. A line with anything else in it,
// such as an emoji or Chinese, is drawn as a small picture by `painter`, with the real text attached for reading aloud and copying.

import { t } from './text.js';

const PAGE = { width: 612, height: 792, margin: 56 };
const INNER = PAGE.width - PAGE.margin * 2;
const BOTTOM = 84; // room for the note at the foot of every page

// Widths of the characters from space to ~, in thousandths of the text size
const WIDTHS = {
  regular: [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
    1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
    333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584],
  bold: [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
    975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
    333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584],
};
// Other characters Helvetica has: their code in the file, and their width in regular and bold
const EXTRA = {
  '’': [0x92, 222, 278], '‘': [0x91, 222, 278], '“': [0x93, 333, 500], '”': [0x94, 333, 500], '–': [0x96, 556, 556], '—': [0x97, 1000, 1000],
  '−': [0x96, 556, 556], '·': [0xB7, 278, 278], '•': [0x95, 350, 350], '…': [0x85, 1000, 1000], '€': [0x80, 556, 556], '¿': [0xBF, 611, 611], '¡': [0xA1, 333, 333],
  ...Object.fromEntries([...'ìíîï'].map((c) => [c, [c.codePointAt(0), 278, 278]])),
};

/** The code and width of a character, or null if Helvetica may not have it. */
function letter(char, bold) {
  const code = char.codePointAt(0);
  if (EXTRA[char]) return { code: EXTRA[char][0], width: EXTRA[char][bold ? 2 : 1] };
  const base = code >= 0xC0 && code <= 0xFF ? char.normalize('NFD') : char; // é is as wide as e
  if (code > 126 && base.length < 2) return null;
  const width = WIDTHS[bold ? 'bold' : 'regular'][base.charCodeAt(0) - 32];
  return width ? { code, width } : null;
}

/** The codes and width of a line at size 1, or null if it needs a picture. */
export function readLine(text, bold) {
  const letters = [...text].map((c) => letter(c, bold));
  if (letters.includes(null)) return null;
  return { codes: letters.map((l) => l.code), width: letters.reduce((sum, l) => sum + l.width, 0) / 1000 };
}

// Whole characters, so a family emoji is never cut in half
const characters = (text) => (globalThis.Intl?.Segmenter ? [...new Intl.Segmenter().segment(text)].map((s) => s.segment) : [...text]);

/** Splits text into lines that fit. Words too long for a line are broken. */
export function wrap(text, room, measure) {
  const lines = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      if (line && measure(`${line} ${word}`) <= room) { line += ` ${word}`; continue; }
      if (line) lines.push(line);
      line = '';
      for (const char of measure(word) <= room ? [word] : characters(word)) {
        if (line && measure(line + char) > room) { lines.push(line); line = ''; }
        line += char;
      }
    }
    lines.push(line);
  }
  return lines;
}

const clean = (text) => text.normalize('NFC').replace(/[^\S\n]/g, ' ').replace(/[^\P{Cc}\n]/gu, '');
const hex = (codes, digits) => codes.map((c) => c.toString(16).padStart(digits, '0')).join('').toUpperCase();
const utf16 = (text) => `FEFF${hex(Array.from({ length: text.length }, (_, i) => text.charCodeAt(i)), 4)}`;
const n = (value) => String(Math.round(value * 100) / 100);

/**
 * Returns the file's bytes. `painter` draws lines Helvetica can't: { width(text, bold) at size 1, picture(text, bold, size, gray) },
 * where a picture is { jpeg, pixels: [w, h], width, height, below } in points, and `below` is how much of it is under the line.
 */
export function makePdf({ parts, note }, painter) {
  const pages = [];
  const pictures = [];
  let page;
  let y;
  const measure = (size, bold) => (text) => (readLine(text, bold)?.width ?? painter.width(text, bold)) * size;
  const newPage = () => { page = { ops: [], pictures: [] }; pages.push(page); y = PAGE.height - PAGE.margin; };
  const need = (height) => { if (y - height < BOTTOM) newPage(); };

  function draw(text, x, at, { size, bold = false, gray = 0.1 }) {
    if (!text) return;
    const line = readLine(text, bold);
    if (line) {
      page.ops.push(`BT ${gray} g /${bold ? 'F2' : 'F1'} ${size} Tf ${n(x)} ${n(at)} Td <${hex(line.codes, 2)}> Tj ET`);
      return;
    }
    const picture = painter.picture(text, bold, size, gray);
    const name = `P${pictures.push(picture)}`;
    page.pictures.push(name);
    page.ops.push(`/Span <</ActualText <${utf16(text)}>>> BDC q ${n(picture.width)} 0 0 ${n(picture.height)} ${n(x)} ${n(at - picture.below)} cm /${name} Do Q EMC`);
  }
  const drawRight = (text, at, style) => draw(text, PAGE.width - PAGE.margin - measure(style.size, style.bold)(text), at, style);
  const rule = (gray) => page.ops.push(`${gray} G 0.75 w ${PAGE.margin} ${n(y)} m ${PAGE.width - PAGE.margin} ${n(y)} l S`);

  /** Lines of text going down the page. */
  function text(value, { size, bold, gray, room = INNER, gap = 1.4 }) {
    for (const line of wrap(clean(value), room, measure(size, bold))) {
      need(size * gap);
      y -= size * gap;
      draw(line, PAGE.margin, y, { size, bold, gray });
    }
  }
  function row({ left, sub, right }, total) {
    const size = total ? 14 : 11;
    const amount = measure(size, true)(right);
    const room = INNER - amount - 18;
    const lines = wrap(clean(left), room, measure(size, total)).length * size * 1.4 + (sub ? 14 : 0);
    need(Math.min(lines + 14, 300)); // keeps an entry on one page
    rule(total ? 0.4 : 0.85);
    y -= 5;
    drawRight(right, y - size * 1.4, { size, bold: true });
    text(left, { size, bold: total, room });
    if (sub) text(sub, { size: 9, gray: 0.35, room });
    y -= 7;
  }

  newPage();
  for (const part of parts) {
    if (part.kind === 'title') text(part.text, { size: 22, bold: true });
    else if (part.kind === 'heading') { need(90); y -= 18; text(part.text, { size: 14, bold: true }); y -= 6; } // never alone at the foot of a page
    else if (part.kind === 'text') { text(part.text, { size: 11 }); y -= 6; } else row(part, part.kind === 'total');
  }
  pages.forEach((p, i) => {
    page = p;
    const small = { size: 9, gray: 0.35 };
    draw(note, PAGE.margin, 50, small);
    drawRight(t.statement.page(i + 1, pages.length), 50, small);
  });
  return assemble(pages, pictures);
}

/** Puts the numbered objects in a file, with the list of where each one starts. */
function assemble(pages, pictures) {
  const objects = [];
  const add = (...chunks) => objects.push(chunks); // returns the new object's number
  const stream = (dict, body) => [`<<${dict}/Length ${body.length}>>\nstream\n`, body, '\nendstream'];
  add('<</Type/Catalog/Pages 2 0 R>>');
  add(''); // the list of pages, filled in below
  for (const font of ['Helvetica', 'Helvetica-Bold']) add(`<</Type/Font/Subtype/Type1/BaseFont/${font}/Encoding/WinAnsiEncoding>>`);
  const numbers = pictures.map(({ jpeg, pixels: [w, h] }) =>
    add(...stream(`/Type/XObject/Subtype/Image/Width ${w}/Height ${h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode`, jpeg)));
  const kids = pages.map((page) => {
    const content = add(...stream('', page.ops.join('\n')));
    const used = page.pictures.map((name) => `/${name} ${numbers[name.slice(1) - 1]} 0 R`).join('');
    return add(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${PAGE.width} ${PAGE.height}]/Contents ${content} 0 R/Resources<</Font<</F1 3 0 R/F2 4 0 R>>/XObject<<${used}>>>>>>`);
  });
  objects[1] = [`<</Type/Pages/Count ${kids.length}/Kids[${kids.map((k) => `${k} 0 R`).join(' ')}]>>`];

  const bytes = [];
  let size = 0;
  const put = (chunk) => {
    const part = typeof chunk === 'string' ? Uint8Array.from(chunk, (c) => c.charCodeAt(0)) : chunk;
    bytes.push(part);
    size += part.length;
  };
  put('%PDF-1.5\n%\xE2\xE3\xCF\xD3\n');
  const starts = objects.map((chunks, i) => {
    const at = size;
    put(`${i + 1} 0 obj\n`);
    chunks.forEach(put);
    put('\nendobj\n');
    return at;
  });
  const table = size;
  put(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${starts.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}`);
  put(`trailer\n<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${table}\n%%EOF\n`);
  const file = new Uint8Array(size);
  let at = 0;
  for (const part of bytes) { file.set(part, at); at += part.length; }
  return file;
}

/** Draws lines with the device's own letters and emoji. */
export function canvasPainter() {
  const SHARP = 4; // pixels per point
  const canvas = document.createElement('canvas');
  const pen = canvas.getContext('2d');
  const font = (bold, size) => `${bold ? 'bold ' : ''}${size}px -apple-system, "Segoe UI", system-ui, sans-serif`;
  const width = (text, bold) => { pen.font = font(bold, 100); return pen.measureText(text).width / 100; };
  return {
    width,
    picture(text, bold, size, gray) {
      const below = size * 0.45;
      const pixels = [Math.ceil((width(text, bold) + 0.1) * size * SHARP), Math.ceil(size * 1.6 * SHARP)];
      [canvas.width, canvas.height] = pixels;
      pen.fillStyle = '#ffffff';
      pen.fillRect(0, 0, ...pixels);
      const shade = Math.round(gray * 255);
      pen.fillStyle = `rgb(${shade} ${shade} ${shade})`;
      pen.font = font(bold, size * SHARP);
      pen.fillText(text, 0, pixels[1] - below * SHARP);
      const jpeg = Uint8Array.from(atob(canvas.toDataURL('image/jpeg', 0.92).split(',')[1]), (c) => c.charCodeAt(0));
      return { jpeg, pixels, width: pixels[0] / SHARP, height: pixels[1] / SHARP, below };
    },
  };
}
