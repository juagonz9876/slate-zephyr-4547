// The welcome story: shown once before the first setup, and again from Settings. It only explains; it never reads the budget.

import { h } from './html.js';

/** Every word of the story, by language. To add one, copy the whole `en` block and translate it. A test checks nothing is missing. */
export const WELCOME_TEXT = {
  en: {
    label: 'Welcome',
    skip: 'Skip',
    back: 'Back',
    next: 'Next',
    start: 'Let’s set it up',
    done: 'Back to Settings',
    replay: 'Replay welcome',
    progress: (step, count) => `Screen ${step} of ${count}`,
    screens: [
      ['Your money, in envelopes', 'You already know the trick: put money in an envelope, and that’s what you can spend. This app is that, on your phone.'],
      ['Where did it all go?', 'Most of us keep our money plan in our heads, and it slips away. Envelopes give every dollar a job, so you can see what’s left to save, for bills and for fun.'],
      ['Pick your envelopes', 'Choose a few, like Savings, Food and Spending Power. Add money when you get paid, spend from an envelope, and watch the balance change. Start small and add more any time.'],
      ['Yours alone', 'No accounts, no sign-up, no one watching. Your numbers are stored on this phone. Save a backup now and then, because nobody else can recover them for you.'],
    ],
  },
};

export const welcomeText = (language) => WELCOME_TEXT[String(language).slice(0, 2)] ?? WELCOME_TEXT.en;
export const STEPS = WELCOME_TEXT.en.screens.length;

const envelope = (x, y, flap) => h`<g transform="translate(${x} ${y})"><rect class="body" width="72" height="48" rx="8"/><path class="${flap}" d="M4 3h64L36 28z"/></g>`;
const coin = (x, y) => h`<circle class="money" cx="${x}" cy="${y}" r="9"/><path class="mark" d="M${x} ${y - 4}v8"/>`;

// Colors come from the theme, through the classes in styles.css.
const PICTURES = [
  // A bill going into an envelope
  h`<rect class="money" x="66" y="12" width="68" height="60" rx="6"/><circle class="mark" cx="100" cy="36" r="11"/>
    <rect class="body" x="44" y="52" width="112" height="74" rx="12"/><path class="flap" d="M50 56h100l-50 38z"/>`,
  // Coins slipping away on one side, sorted into an envelope on the other
  h`<path class="trail" d="M42 22c-14 22 12 34-2 56M74 18c12 24-10 40 4 66"/>${coin(40, 92)}${coin(79, 100)}${coin(58, 50)}
    <path class="mark" d="M100 74h16m-6-6 6 6-6 6"/>${coin(158, 38)}${envelope(122, 54, 'flap')}`,
  // Three envelopes, one ticked
  h`${envelope(14, 24, 'flap')}${envelope(114, 24, 'flap')}${envelope(64, 74, 'money')}
    <circle class="tick" cx="134" cy="76" r="12"/><path class="tickmark" d="m128 76 4 4 8-8"/>`,
  // A phone with a padlock
  h`<rect class="body" x="66" y="8" width="68" height="120" rx="13"/><path class="mark" d="M92 18h16"/>
    <path class="mark" d="M89 66V56a11 11 0 0 1 22 0v10"/><rect class="money" x="82" y="64" width="36" height="30" rx="7"/><path class="mark" d="M100 75v8"/>`,
];

/** One screen of the story, counted from 0. */
export function welcomeScreen(step, { replay = false, language } = {}) {
  const t = welcomeText(language);
  const [title, body] = t.screens[step];
  const last = step === STEPS - 1;
  return h`<section class="card story" data-story="${step}" aria-label="${t.label}">
    <div class="ends">${step ? h`<button class="link" data-act="story-step" data-to="${step - 1}">${t.back}</button>` : h`<span></span>`}
      <button class="link" data-act="story-end">${t.skip}</button></div>
    <svg viewBox="0 0 200 136" aria-hidden="true">${PICTURES[step]}</svg>
    <h1 tabindex="-1">${title}</h1>
    <p>${body}</p>
    <div class="dots" role="img" aria-label="${t.progress(step + 1, STEPS)}">${t.screens.map((_, i) => h`<i ${i === step ? h`class="on"` : ''}></i>`)}</div>
    ${last ? h`<button class="btn main" data-act="story-end">${replay ? t.done : t.start}</button>`
    : h`<button class="btn main" data-act="story-step" data-to="${step + 1}">${t.next}</button>`}</section>`;
}

/** Which way a finger moved: 1 for the next screen, -1 for the one before, 0 when it wasn't a clear sideways swipe. */
export function swipeStep(dx, dy) {
  return Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5 ? 0 : dx < 0 ? 1 : -1;
}
