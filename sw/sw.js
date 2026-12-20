/* 刮刮喵 offline cache: the app shell is cached on first visit; later visits work without a network.
   Navigations are network-first (so new versions arrive), assets are cache-first (they are content-hashed).
   Only successful responses for the app's own start page are cached, so an error page can never
   replace the offline copy of the game. */
// stamped at build time (vite.config.ts): every deploy is a new worker, which is how open pages learn about it
const CACHE = 'guaguamiao-__BUILD_ID__';
const SCOPE = new URL('./', self.location).pathname;
const isStartPage = (url) => {
  const p = new URL(url).pathname;
  return p === SCOPE || p === SCOPE + 'index.html';
};

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', './manifest.webmanifest', './icons/icon-192.png'])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && isStartPage(req.url)) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put('./', copy));
          }
          return res;
        })
        .catch(() => caches.match('./')),
    );
    return;
  }
  e.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});
