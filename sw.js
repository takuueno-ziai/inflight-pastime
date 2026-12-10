// Cache-first service worker so the game runs in airplane mode after one online visit.
// Bump VERSION whenever any file in FILES changes: the browser only installs a new worker
// when this file's bytes change, and the page then offers a reload (see app.js).
const VERSION = 'inflight-v6';
const FILES = [
  './', 'index.html', 'style.css', 'manifest.webmanifest', 'icon.svg', 'icon-180.png',
  'js/klondike.js', 'js/minesweeper.js', 'js/sudoku.js', 'js/reversi.js', 'js/gomoku.js', 'js/dots.js',
  'js/daifugo.js', 'js/cosmo.js', 'js/ui-daifugo.js', 'js/ui-cosmo.js',
  'js/ui-reversi.js', 'js/ui-gomoku.js', 'js/ui-dots.js', 'js/app.js',
];
self.addEventListener('install', (e) => {
  // cache: 'reload' skips the browser's HTTP cache, so a new VERSION never stores stale files.
  e.waitUntil(caches.open(VERSION)
    .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request)));
});
