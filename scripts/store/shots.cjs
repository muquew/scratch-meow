/**
 * Store screenshots and the Google Play feature graphic, in English and Chinese, from a running build.
 *
 *   node scripts/store/shots.cjs <base url>      e.g. http://localhost:5174/
 *
 * docs/store/screenshots/<lang>/
 *   phone-N.png    1080×1920 (Google Play phone)
 *   iphone-N.png   1320×2868 (App Store, 6.9" display)
 *   feature.png    1024×500  (Google Play feature graphic)
 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '../..');
const BASE = process.argv[2] || 'http://localhost:5174/';
const SIZES = [
  { name: 'phone', width: 360, height: 640, scale: 3 },
  { name: 'iphone', width: 440, height: 956, scale: 3 },
];

async function closeDialogs(page) {
  for (let i = 0; i < 6 && (await page.getByRole('dialog').count()); i++) {
    await page.locator('.modal .actions .btn').first().click();
    await page.waitForTimeout(250);
  }
}

async function scenes(browser, lang, size, dir) {
  const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: size.scale, isMobile: true, hasTouch: true });
  const save = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/midgame.json'), 'utf8'));
  save.game.lastSeen = Date.now();
  save.game.current = null;
  save.game.pending = [];
  save.settings = { ...(save.settings ?? {}), numberFormat: lang === 'en' ? 'en' : 'cn' };
  const page = await ctx.newPage();
  await page.addInitScript(
    ([s, l]) => {
      if (!sessionStorage.getItem('seeded')) {
        localStorage.setItem('guaguamiao.save', s);
        sessionStorage.setItem('seeded', '1');
      }
      localStorage.setItem('guaguamiao.lang', l);
    },
    [JSON.stringify(save), lang],
  );
  await page.goto(BASE);
  await page.waitForFunction(() => !!window.__store);
  await page.waitForTimeout(1200);
  await closeDialogs(page);
  const shot = async (n) => page.screenshot({ path: path.join(dir, `${size.name}-${n}.png`) });

  // 1. a winning 幸运号码 card, scratched just enough to show the win (WIN seal)
  for (let i = 0; i < 80; i++) {
    const ok = await page.evaluate(() => {
      const s = window.__store;
      s.setState((x) => ({ game: { ...x.game, current: null, pending: [], coins: Math.max(x.game.coins, 1e6) } }));
      s.getState().setManualTier(2);
      s.getState().buyCard(2);
      const c = s.getState().game.current;
      return c && c.level >= 2 && c.layout.mine.some((m) => m.n > 0 && c.layout.winning.includes(m.n));
    });
    if (ok) break;
  }
  await page.waitForTimeout(900);
  const card = page.getByTestId('game-card');
  await card.scrollIntoViewIfNeeded();
  const [mi, nj] = await page.evaluate(() => {
    const l = window.__store.getState().game.current.layout;
    const i = l.mine.findIndex((m) => m.n > 0 && l.winning.includes(m.n));
    return [i, l.winning.indexOf(l.mine[i].n)];
  });
  const cdp = await ctx.newCDPSession(page);
  for (const sel of [`[data-zone="n${nj}"]`, `[data-zone="m${mi}"]`]) {
    const b = await card.locator(sel).boundingBox();
    for (let k = 0; k < 4; k++) {
      const y = b.y + b.height * (0.2 + 0.2 * k);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x - 8, y }] });
      for (let s = 1; s <= 8; s++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: b.x - 8 + ((b.width + 16) * s) / 8, y: y + (s % 2) * 2 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
  }
  await page.waitForTimeout(900);
  await page.locator('main.screen').evaluate((el) => el.scrollTo(0, 0));
  await page.waitForTimeout(300);
  await shot(1);

  // 2. a fully scratched card of another type
  await page.evaluate(() => {
    const s = window.__store;
    s.getState().setManualTier(4);
    // a card that wins (a store picture of "No prize this time" sells nothing); the outcome is
    // decided at purchase, so buy until one does
    for (let i = 0; i < 40; i++) {
      s.setState((x) => ({ game: { ...x.game, current: null, pending: [] } }));
      s.getState().buyCard(4);
      if ((s.getState().game.current?.level ?? 0) >= 2) break;
    }
  });
  await page.waitForTimeout(800);
  await page.locator('[data-testid=game-card] [data-testid=scratch-cover]').focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
  await closeDialogs(page);
  await page.locator('main.screen').evaluate((el) => el.scrollTo(0, 0));
  await shot(2);

  // 3. cats  4. upgrades  5. collection
  for (const [n, tab] of [[3, 'cats'], [4, 'upgrades'], [5, 'me']]) {
    await page.getByTestId(`tab-${tab}`).click();
    await page.waitForTimeout(600);
    await page.locator('main.screen').evaluate((el) => el.scrollTo(0, 0));
    await shot(n);
  }

  // 6. a gift card as the friend sees it, just scratched open
  await page.getByTestId('tab-gift').click();
  await page.getByTestId('tpl-birthday').click();
  await page.locator('#g-to').fill(lang === 'en' ? 'Mia' : '小美');
  await page.getByTestId('gift-create').click();
  await page.waitForTimeout(700);
  const link = (await page.getByTestId('share-link').innerText()).trim();
  const friend = await ctx.newPage();
  await friend.goto(link.replace(/^https?:\/\/[^/]+\/(scratch-meow\/)?/, BASE));
  await friend.waitForTimeout(1500);
  const cover = await friend.locator('[data-testid=gift-card] [data-testid=scratch-cover]').boundingBox();
  const cdp2 = await ctx.newCDPSession(friend);
  // rubbed across the words (both languages' texts end up uncovered, so the card opens)
  for (const fy of [0.28, 0.4, 0.52, 0.64, 0.76]) {
    const y = cover.y + cover.height * fy;
    await cdp2.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cover.x + cover.width * 0.06, y }] });
    for (let s = 1; s <= 12; s++) await cdp2.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cover.x + cover.width * (0.06 + 0.074 * s), y: y + (s % 2) * 6 }] });
    await cdp2.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  await friend.waitForTimeout(1200);
  await friend.screenshot({ path: path.join(dir, `${size.name}-6.png`) });
  await ctx.close();
}

async function feature(browser, lang, dir) {
  const page = await browser.newPage({ viewport: { width: 1024, height: 500 }, deviceScaleFactor: 1 });
  const icon = fs.readFileSync(path.join(ROOT, 'public/icons/icon-512.png')).toString('base64');
  const title = lang === 'en' ? 'Scratch Meow' : '刮刮喵';
  const line1 = lang === 'en' ? 'Scratch cards run by cats' : '猫咪开的刮卡小铺';
  const line2 = lang === 'en' ? 'Rub off the foil · send a surprise' : '亲手刮开 · 送朋友一份惊喜';
  await page.setContent(`<!doctype html><html><body style="margin:0;width:1024px;height:500px;display:flex;align-items:center;gap:56px;padding:0 70px;box-sizing:border-box;
    background:linear-gradient(135deg,#e8483a,#b3261e);font-family:'Noto Sans CJK SC','Noto Sans',sans-serif;color:#fff8ee">
    <img src="data:image/png;base64,${icon}" style="width:300px;height:300px;border-radius:64px;box-shadow:0 10px 0 rgba(0,0,0,.25)">
    <div><div style="font-size:${lang === 'en' ? 76 : 96}px;font-weight:900;line-height:1.05;text-shadow:0 5px 0 rgba(0,0,0,.25)">${title}</div>
    <div style="font-size:34px;font-weight:800;margin-top:18px">${line1}</div>
    <div style="display:inline-block;margin-top:22px;background:#ffd84d;color:#3a2000;font-size:26px;font-weight:900;padding:10px 22px;border-radius:999px">${line2}</div></div>
  </body></html>`);
  await page.screenshot({ path: path.join(dir, 'feature.png') });
  await page.close();
}

(async () => {
  const browser = await chromium.launch();
  for (const lang of ['en', 'zh']) {
    const dir = path.join(ROOT, 'docs/store/screenshots', lang);
    fs.mkdirSync(dir, { recursive: true });
    for (const size of SIZES) await scenes(browser, lang, size, dir);
    await feature(browser, lang, dir);
    console.log(`${lang}: done`);
  }
  await browser.close();
})();
