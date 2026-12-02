// Service worker: app funciona offline (shell em cache); dados vêm do Supabase/cache local.
const VERSION = 'fin-v4';
const SHELL = ['./', './index.html', './css/styles.css', './js/app.js', './js/db.js', './js/engine.js', './js/ui.js',
  './js/views.js', './js/schema.js', './js/bankmap.js', './js/bank-ui.js', './manifest.webmanifest', './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png', './demo-data.json'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.hostname.endsWith('supabase.co')) return; // API: sempre rede
  if (url.origin === location.origin) {
    // rede primeiro (atualizações aparecem logo), cache se offline
    e.respondWith(fetch(req, { cache: 'no-cache' }).then((res) => { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); return res; })
      .catch(() => caches.match(req).then((r) => r || caches.match('./index.html'))));
  } else if (url.hostname === 'esm.sh') {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); return res; })));
  }
});
