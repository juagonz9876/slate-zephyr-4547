// Opens the app in the language that was chosen. index.html starts here. The words have to be in place before any other file loads.
// The phone's own language is never looked at. If anything about the choice can't be read, the app opens in English, and the budget opens as always.

import { read } from './store.js';
import { speak } from './text.js';

try {
  if (await read('language') === 'es') {
    const { ES } = await import('./text-es.js');
    speak('es', ES);
    document.documentElement.lang = 'es';
    document.querySelector('#main p').textContent = ES.opening;
    document.querySelector('#tabs').setAttribute('aria-label', ES.mainMenu);
  }
} catch (error) {
  console.warn('Opening in English', error);
}
await import('./app.js');
