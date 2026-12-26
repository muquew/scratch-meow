/**
 * Offline + update check for the service worker, against two real builds of this repository.
 * Builds v1 and v2 (they differ only in their public address, which changes index.html and the
 * bundle), serves them like GitHub Pages (10-minute HTTP cache), and replays: install, a deploy
 * while the page is open, the update pill, reloads, and going offline.
 * Run: node scripts/ci/sw-offline.cjs   (exit code 1 on any failure)
 */
const { execFileSync } = require('child_process');
const os = require('os');
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const W = fs.mkdtempSync(path.join(os.tmpdir(), 'sw-offline-'));
const PORT = 4610;
const U = `http://localhost:${PORT}/`;
for (const v of ['v1', 'v2']) {
  execFileSync('npx', ['vite', 'build', '--outDir', path.join(W, v), '--emptyOutDir'], {
    stdio: 'ignore',
    env: { ...process.env, VITE_PUBLIC_URL: `${U}?${v}` },
  });
}
let root = path.join(W, 'v1'); let up = true;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((req, res) => {
  if (!up) { req.socket.destroy(); return; }
  let p = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (p.endsWith('/')) p += 'index.html';
  fs.readFile(p, (err, data) => {
    if (err) { res.writeHead(404); res.end('nf'); return; }
    // like GitHub Pages: everything may be reused from the HTTP cache for 10 minutes
    res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream', 'Cache-Control': 'max-age=600' });
    res.end(data);
  });
}).listen(PORT);
const expectFiles = (v) => JSON.parse(fs.readFileSync(path.join(W, v, 'sw.js'), 'utf8').match(/const PRECACHE = (\[.*?\]);/)[1]).map((u) => new URL(u, U).pathname).sort();
const buildOf = (v) => fs.readFileSync(path.join(W, v, 'sw.js'), 'utf8').match(/const BUILD = '([^']+)'/)[1];
let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) fails++; };
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 400, height: 800 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  const state = () => page.evaluate(async () => ({
    build: document.documentElement.dataset.build,
    pill: !!document.querySelector('[data-testid=update-ready]'),
    caches: Object.fromEntries(await Promise.all((await caches.keys()).map(async (k) => [k, (await (await caches.open(k)).keys()).map((r) => new URL(r.url).pathname).sort()]))),
    running: (document.getElementById('root')?.childElementCount ?? 0) > 0 && !document.body.innerText.includes('开张中'),
  }));
  const settle = async () => { await page.waitForTimeout(500); await page.evaluate(() => navigator.serviceWorker.ready); await page.waitForTimeout(2500); };

  await page.goto(U); await settle(); await page.getByTestId('tutorial-ok').click({ timeout: 3000 }).catch(() => {});
  let s = await state();
  check(s.build === buildOf('v1') && !s.pill, `v1 first visit runs v1, no pill (${s.build}, pill=${s.pill})`);
  check(JSON.stringify(s.caches['guaguamiao-' + buildOf('v1')]) === JSON.stringify(expectFiles('v1')), 'v1 offline copy is complete right after install');

  // deploy v2 while the v1 page stays open, then the app comes back to the foreground (reg.update)
  root = path.join(W, 'v2');
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
  await settle();
  s = await state();
  check(s.build === buildOf('v1') && s.pill, `deploy during a session: the open v1 page offers the update (pill=${s.pill})`);
  // v1's copy is kept, one version back, for pages still running v1 (their later files live only there)
  const kept = Object.keys(s.caches).filter((k) => k !== 'guaguamiao-builds').sort();
  check(JSON.stringify(kept) === JSON.stringify(['guaguamiao-' + buildOf('v1'), 'guaguamiao-' + buildOf('v2')].sort()), `v2 cache added, v1 kept one version back (${kept})`);
  check(JSON.stringify(s.caches['guaguamiao-' + buildOf('v2')]) === JSON.stringify(expectFiles('v2')), 'v2 offline copy is complete');

  // the v1 page, still open, now loads a file that only v1 has (the QR code library): it still works —
  // also once the browser's own HTTP cache no longer has it (as after its 10 minutes)
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.clearBrowserCache');
  await cdp.detach();
  await page.getByTestId('tab-gift').click();
  await page.getByTestId('tpl-thanks').click();
  await page.getByTestId('gift-create').click();
  await page.waitForTimeout(1500);
  const qr = await page.evaluate(() => {
    const c = document.querySelector('canvas.qr');
    return { failed: !!document.querySelector('[data-testid=qr-failed]'), drawn: !!c && c.width > 0 };
  });
  check(qr.drawn && !qr.failed, `after a deploy the open v1 page still draws its QR code (drawn=${qr.drawn}, failed=${qr.failed})`);
  await page.getByTestId('tab-scratch').click();

  // tapping the pill reloads into v2 (bypassing the HTTP cache's stale index.html)
  await page.getByTestId('update-ready').click(); await page.waitForLoadState(); await settle();
  s = await state();
  check(s.build === buildOf('v2') && !s.pill, `after the pill: page runs v2, no pill (${s.build}, pill=${s.pill})`);

  // offline: the whole game still starts
  up = false;
  await page.reload().catch((e) => console.log('reload err', e.message)); await page.waitForTimeout(2500);
  s = await state();
  check(s.running && s.build === buildOf('v2'), `offline reload runs v2 (${s.build}, running=${s.running})`);

  // offline, a gift link whose "#" a chat app turned into "%23": the cached 404 page sends it on to the card
  const LZ = require('lz-string');
  const gift = LZ.compressToEncodedURIComponent(JSON.stringify({ v: 1, t: 'birthday', h: '生日快乐！' }));
  await page.goto(`${U}%23/g/${gift}`).catch((e) => console.log('goto err', e.message));
  await page.waitForTimeout(3000);
  const opened = await page.evaluate(() => ({ url: location.href, card: !!document.querySelector('[data-testid=receiver]') }));
  check(opened.card && opened.url.includes('#/g/'), `offline %23 gift link opens the card (${opened.url.slice(U.length, U.length + 12)}…, card=${opened.card})`);
  // …and one whose "/" were escaped too, or escaped twice over
  for (const form of [`%23%2Fg%2F${gift}`, `%2523/g/${gift}`]) {
    await page.goto(`${U}${form}`).catch((e) => console.log('goto err', e.message));
    await page.waitForTimeout(3000);
    const o = await page.evaluate(() => !!document.querySelector('[data-testid=receiver]'));
    check(o, `offline ${form.slice(0, 9)}… gift link opens the card (card=${o})`);
  }
  // offline, the privacy policy (never visited, so only the offline copy has it) opens as itself
  await page.goto(`${U}privacy.html`).catch((e) => console.log('goto err', e.message));
  await page.waitForTimeout(1500);
  const pp = await page.evaluate(() => ({ url: location.pathname, h1: document.querySelector('h1')?.textContent ?? '' }));
  check(pp.url.endsWith('/privacy.html') && pp.h1.includes('隐私政策'), `offline privacy.html opens the policy (${pp.url}, h1=${pp.h1})`);
  await browser.close();

  // scenario B (reviewer #1/#2): v1 visited, deploy v2, then a fresh load — no false pill, offline works afterwards
  up = true; root = path.join(W, 'v1');
  const b2 = await chromium.launch(); const c2 = await b2.newContext({ viewport: { width: 400, height: 800 } }); const p2 = await c2.newPage();
  const st2 = () => p2.evaluate(async () => ({ build: document.documentElement.dataset.build, pill: !!document.querySelector('[data-testid=update-ready]'), keys: await caches.keys(), running: (document.getElementById('root')?.childElementCount ?? 0) > 0 && !document.body.innerText.includes('开张中') }));
  await p2.goto(U); await p2.waitForTimeout(3000); await p2.reload(); await p2.waitForTimeout(3000);
  root = path.join(W, 'v2');
  // a later visit with the HTTP cache bypassed for the page itself (as after the 10 minutes)
  await c2.route('**/*', (r) => r.continue());
  await p2.goto(U + '?later'); await p2.waitForTimeout(4000);
  let t = await st2();
  console.log('   state', JSON.stringify(t));
  check(!(t.build === buildOf('v2') && t.pill), `first load after deploy: no pill if the page already runs v2 (${t.build}, pill=${t.pill})`);
  up = false;
  await p2.reload().catch(() => {}); await p2.waitForTimeout(2500);
  t = await st2();
  check(t.running, `offline afterwards: game starts (${t.build}, running=${t.running})`);
  await b2.close();

  // scenario C: the first worker that keeps a record of versions finds a copy made by an older worker
  // (which kept no record): that copy is the version open pages may still run — it is kept too
  up = true; root = path.join(W, 'v2');
  const b3 = await chromium.launch(); const c3 = await b3.newContext(); const p3 = await c3.newPage();
  await p3.goto(U + 'no-such-page');
  await p3.evaluate(async () => { const c = await caches.open('guaguamiao-olderbuild'); await c.put('./x', new Response('x')); });
  await p3.goto(U); await p3.waitForTimeout(3000);
  const left = await p3.evaluate(async () => (await caches.keys()).sort());
  check(left.includes('guaguamiao-olderbuild') && left.includes('guaguamiao-' + buildOf('v2')), `an older worker's copy is kept one version back (${left})`);
  await b3.close(); srv.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  fs.rmSync(W, { recursive: true, force: true });
  process.exit(fails ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
