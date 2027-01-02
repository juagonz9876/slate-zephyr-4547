// Saves the app's own files on the phone so it opens with no internet.
// STAMP changes whenever a file changes: run "npm run stamp" after editing. A test checks it.
const STAMP = '0b0d7f3da4dc';
const FILES = [
  './', 'index.html', 'manifest.json', 'css/styles.css',
  'js/app.js', 'js/cash-actions.js', 'js/cash-views.js', 'js/cash.js', 'js/dates.js', 'js/debt-actions.js', 'js/debt-views.js', 'js/debts.js', 'js/engine.js', 'js/gate.js', 'js/help.js', 'js/html.js', 'js/in-out.js', 'js/interest-views.js', 'js/interest.js', 'js/money.js', 'js/pdf.js', 'js/photo.js', 'js/plan-actions.js', 'js/plan-views.js', 'js/plans.js', 'js/search.js', 'js/seed.js', 'js/start.js', 'js/statement-views.js', 'js/statement.js', 'js/store.js', 'js/tab-actions.js', 'js/tab-views.js', 'js/tabs.js', 'js/text-es.js', 'js/text.js', 'js/theme.js', 'js/vault.js', 'js/views.js', 'js/welcome.js', 'js/words.js',
  'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png',
];
const PREFIX = 'budget-app-';
const CACHE = PREFIX + STAMP;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE)
    .then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  event.respondWith(caches.open(CACHE).then(async (cache) =>
    (await cache.match(request, { ignoreSearch: true }))
      ?? (request.mode === 'navigate' ? cache.match('./') : null)
      ?? fetch(request)));
});
