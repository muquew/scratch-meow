/* 刮刮喵 offline cache.
   Install pre-caches every file of this build (the list is written in at build time), so the offline
   copy is always complete and never mixes two versions. Navigations are network-first, so a new
   deploy arrives on the next load; everything else is served from the cache (file names are hashed).
   Only a successful response for the app's own start page ever replaces the cached start page. */
// both stamped at build time (vite.config.ts); the app carries the same id, so an open page can
// tell whether a worker that takes over is really a different version
const BUILD = '__BUILD_ID__';
const PRECACHE = __PRECACHE__;
const CACHE = 'guaguamiao-' + BUILD;
const SCOPE = new URL('./', self.location).pathname;
const isStartPage = (url) => {
  const p = new URL(url).pathname;
  return p === SCOPE || p === SCOPE + 'index.html';
};

// Files under assets/ carry a content hash in their name: whatever the HTTP cache holds under that
// name is exactly this build's file, so it is reused (no second download right after the first visit).
// Every other file ('./', manifest, icons, 404.html) keeps its name across builds: 'reload' skips the
// HTTP cache for those, so the copy matches this worker's build exactly.
const hashed = (u) => u.startsWith('./assets/');

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(PRECACHE.map((u) => (hashed(u) ? u : new Request(u, { cache: 'reload' })))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('guaguamiao-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'build-id' && e.ports[0]) e.ports[0].postMessage(BUILD);
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && !res.redirected && isStartPage(req.url)) {
            const copy = res.clone();
            e.waitUntil(caches.open(CACHE).then((c) => c.put('./', copy)));
          }
          return res;
        })
        // offline: the start page for the app itself; any other address (e.g. a gift link whose "#" a
        // chat app turned into "%23") gets 404.html, which sends it on to the right place — the start
        // page served at a deeper path would look for its files in the wrong folder and never start
        .catch(() =>
          caches.open(CACHE).then((c) => (isStartPage(req.url) ? c.match('./') : c.match('./404.html').then((r) => r || c.match('./')))),
        ),
    );
    return;
  }
  e.respondWith(
    caches
      .open(CACHE)
      .then((c) => c.match(req))
      .then((hit) => hit || fetch(req)),
  );
});
