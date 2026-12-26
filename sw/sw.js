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

// The previous version's copy is kept (one version back, no more): a page that was opened before a
// deploy still runs the old code, and the files it loads later (the QR code, the share poster…) have
// names only the old version knows — the site no longer has them.
const BUILDS = 'guaguamiao-builds';
self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      const meta = await caches.open(BUILDS);
      const res = await meta.match('./__builds__');
      const keys = await caches.keys();
      // no record yet (the first worker that keeps one): the newest copy there is is the previous one
      // (caches are listed in the order they were made)
      const order = res ? await res.json() : keys.filter((k) => k.startsWith('guaguamiao-') && k !== BUILDS && k !== CACHE).slice(-1);
      const keep = [...order.filter((k) => k !== CACHE), CACHE].slice(-2);
      await meta.put('./__builds__', new Response(JSON.stringify(keep)));
      await Promise.all(keys.filter((k) => k.startsWith('guaguamiao-') && k !== BUILDS && !keep.includes(k)).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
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
        // (a page of its own that is in the offline copy, like privacy.html, is served as itself)
        .catch(() =>
          caches.open(CACHE).then((c) =>
            isStartPage(req.url)
              ? c.match('./')
              : c.match(req, { ignoreSearch: true }).then((own) => own || c.match('./404.html').then((r) => r || c.match('./'))),
          ),
        ),
    );
    return;
  }
  // this version's copy first, then the previous version's (a page still running it), then the network
  e.respondWith(
    caches
      .open(CACHE)
      .then((c) => c.match(req))
      .then((hit) => hit || caches.match(req))
      .then((hit) => hit || fetch(req)),
  );
});
