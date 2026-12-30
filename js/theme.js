// Colors for the open budget. Pure functions, so tests can check that text stays readable for every choice.
// Text is never placed straight on a photo or on a clashing color: `backed` puts a solid panel behind it instead.

import { t } from './text.js';

export const MAX_DIM = 80;
const names = t.lookPage.themes;

/** How the app looks until someone changes it. Also what "Reset to default" goes back to. */
export const defaultLook = () => ({
  theme: 'midnight', mode: 'dark', background: null, accent: null, photo: false, dim: 30, backupPhoto: false,
});

export const MODES = t.lookPage.modes;

// Each theme fades from `bg` to `to`.
export const THEMES = {
  midnight: { name: names.midnight,
    dark: { bg: '#12141c', to: '#12141c', accent: '#f3e6cd', card: '#1c1f2a', raised: '#282c3a', line: '#343949' },
    light: { bg: '#f5f2ea', to: '#f5f2ea', accent: '#7a5618' } },
  ocean: { name: names.ocean,
    dark: { bg: '#0b1826', to: '#12394a', accent: '#8adcec' }, light: { bg: '#eef6fc', to: '#d3eaf2', accent: '#0a5f79' } },
  forest: { name: names.forest,
    dark: { bg: '#0f1a14', to: '#1c3a2a', accent: '#bfe6ab' }, light: { bg: '#f1f7ef', to: '#d9ebd6', accent: '#2a6135' } },
  sunset: { name: names.sunset,
    dark: { bg: '#24121e', to: '#4a2322', accent: '#ffc391' }, light: { bg: '#fff3ea', to: '#fbdad4', accent: '#99361a' } },
  lavender: { name: names.lavender,
    dark: { bg: '#181430', to: '#332450', accent: '#d6c7ff' }, light: { bg: '#f7f3ff', to: '#e4daf9', accent: '#5b3cab' } },
  graphite: { name: names.graphite,
    dark: { bg: '#141414', to: '#2a2a2a', accent: '#e8e8e8' }, light: { bg: '#f6f6f6', to: '#e2e2e2', accent: '#333333' } },
};

const BASE = {
  dark: { text: '#f5f3ee', muted: '#a9adba', good: '#5fd3a0', bad: '#ff8f85', notice: '#3a3222', alert: '#46262a', track: 'rgb(0 0 0 / .35)' },
  light: { text: '#1c1e26', muted: '#545968', good: '#0a6b42', bad: '#ab1f1a', notice: '#fbeecb', alert: '#fbdedb', track: 'rgb(0 0 0 / .14)' },
};

const parts = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** `amount` of b mixed into a, 0 to 1. */
export const mix = (a, b, amount) => {
  const [x, y] = [parts(a), parts(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * amount).toString(16).padStart(2, '0')).join('')}`;
};

const luminance = (hex) => {
  const [r, g, b] = parts(hex).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** The standard contrast ratio, 1 to 21. Normal text needs 4.5. */
export const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const READABLE = 4.5;
const SEEN = 3; // for the edge of a box, which only has to be noticed
const readsOn = (color, surfaces, least = READABLE) => surfaces.every((s) => contrast(color, s) >= least);

/** Everything the stylesheet needs. `deviceIsLight` only matters for "Match device". */
export function lookColors(look, deviceIsLight = false) {
  const mode = look.mode === 'auto' ? (deviceIsLight ? 'light' : 'dark') : look.mode;
  const base = BASE[mode];
  const theme = (THEMES[look.theme] ?? THEMES.midnight)[mode];
  const card = theme.card ?? (mode === 'dark' ? mix(theme.bg, '#ffffff', 0.06) : '#ffffff');
  const shade = mode === 'dark' ? '#ffffff' : '#000000';
  const raised = theme.raised ?? (mode === 'dark' ? mix(card, shade, 0.07) : mix(theme.bg, shade, 0.05));
  const line = theme.line ?? mix(card, shade, 0.14);
  const paper = look.accent ?? theme.accent;
  const ink = contrast(paper, '#221c10') >= READABLE ? '#221c10' : contrast(paper, '#ffffff') >= READABLE ? '#ffffff' : '#000000';

  const page = look.background ? [look.background] : [theme.bg, theme.to];
  const backed = look.photo || ![base.text, base.muted, base.good, base.bad].every((c) => readsOn(c, page));
  // The accent as text: nudged toward the text color until it can be read on everything it sits on.
  const under = [card, raised, theme.bg, base.notice, base.alert, ...(backed ? [] : page)];
  let link = paper;
  for (let i = 1; i <= 20 && !readsOn(link, under); i++) link = mix(paper, base.text, i / 20);

  // The edge of boxes and menus: the line color, nudged the same way until it stands out from everything around and inside a box.
  const around = [theme.bg, card, raised, ...(backed ? [] : page)];
  let edge = line;
  for (let i = 1; i <= 50 && !readsOn(edge, around, SEEN); i++) edge = mix(line, base.text, i / 50);

  return {
    mode, backed,
    top: page[0],
    vars: {
      '--page': page.length === 1 || page[0] === page[1] ? page[0] : `linear-gradient(170deg, ${page.join(', ')})`,
      '--field': theme.bg, '--card': card, '--raised': raised, '--line': line, '--edge': edge,
      '--text': base.text, '--muted': base.muted, '--good': base.good, '--bad': base.bad,
      '--notice': base.notice, '--alert': base.alert, '--track': base.track,
      '--paper': paper, '--ink': ink, '--link': link, '--dim': String(look.dim / 100),
    },
  };
}
