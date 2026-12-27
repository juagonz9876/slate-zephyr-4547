// The welcome story: shown once before the first setup, and again from Settings. It only explains; it never reads the budget.

import { FEATURES } from './gate.js';
import { h } from './html.js';
import { textFor } from './text.js';

/** The words are in text.js, by language. */
export const welcomeText = (language) => textFor(language).welcome;
export const STEPS = welcomeText().screens.length;
const NAMES = Object.fromEntries(Object.entries(FEATURES).map(([id, [name]]) => [id, name]));

const envelope = (x, y, flap) => h`<g transform="translate(${x} ${y})"><rect class="body" width="72" height="48" rx="8"/><path class="${flap}" d="M4 3h64L36 28z"/></g>`;

// Colors come from the theme, through the classes in styles.css.
const PICTURES = [
  // A bill going into an envelope
  h`<rect class="money" x="66" y="12" width="68" height="60" rx="6"/><circle class="mark" cx="100" cy="36" r="11"/>
    <rect class="body" x="44" y="52" width="112" height="74" rx="12"/><path class="flap" d="M50 56h100l-50 38z"/>`,
  // Three envelopes, one ticked
  h`${envelope(14, 24, 'flap')}${envelope(114, 24, 'flap')}${envelope(64, 74, 'money')}
    <circle class="tick" cx="134" cy="76" r="12"/><path class="tickmark" d="m128 76 4 4 8-8"/>`,
  null, // the list of extras needs the room
  // A phone with a padlock
  h`<rect class="body" x="66" y="8" width="68" height="120" rx="13"/><path class="mark" d="M92 18h16"/>
    <path class="mark" d="M89 66V56a11 11 0 0 1 22 0v10"/><rect class="money" x="82" y="64" width="36" height="30" rx="7"/><path class="mark" d="M100 75v8"/>`,
];

/** One screen of the story, counted from 0. `names` are the features' names, by id. */
export function welcomeScreen(step, { replay = false, language, names = NAMES } = {}) {
  const t = welcomeText(language);
  const [title, body] = t.screens[step];
  const last = step === STEPS - 1;
  return h`<section class="card story" data-story="${step}" aria-label="${t.label}">
    <div class="ends">${step ? h`<button class="link" data-act="story-step" data-to="${step - 1}">${t.back}</button>` : h`<span></span>`}
      <button class="link" data-act="story-end">${t.skip}</button></div>
    ${PICTURES[step] ? h`<svg viewBox="0 0 200 136" aria-hidden="true">${PICTURES[step]}</svg>` : ''}
    <h1 tabindex="-1">${title}</h1>
    <p>${body}</p>
    ${step === t.extrasOn ? h`<ul class="extras">${t.extras.map(([name, about]) => h`<li><strong>${name(names)}</strong><span>${about(names)}</span></li>`)}</ul>
      <p class="muted small">${t.extrasEnd}</p>` : ''}
    <div class="dots" role="img" aria-label="${t.progress(step + 1, STEPS)}">${t.screens.map((_, i) => h`<i ${i === step ? h`class="on"` : ''}></i>`)}</div>
    ${last ? h`<button class="btn main" data-act="story-end">${replay ? t.done : t.start}</button>`
    : h`<button class="btn main" data-act="story-step" data-to="${step + 1}">${t.next}</button>`}</section>`;
}

/** Which way a finger moved: 1 for the next screen, -1 for the one before, 0 when it wasn't a clear sideways swipe. */
export function swipeStep(dx, dy) {
  return Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5 ? 0 : dx < 0 ? 1 : -1;
}
