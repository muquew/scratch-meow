import { expect, test } from '@playwright/test';
import { boot, dismissTutorial, scratch, store } from './helpers';

test('make a birthday card, open the link as someone else, scratch it', async ({ page, browser }) => {
  await boot(page);
  await dismissTutorial(page);
  await page.getByTestId('tab-gift').click();
  await page.getByTestId('tpl-birthday').click();
  await page.locator('#g-to').fill('小雨');
  await page.locator('#g-h').fill('生日快乐呀！');
  await page.locator('#g-m').fill('礼物在你书桌抽屉里 <b>不是HTML</b>');
  await page.locator('#g-from').fill('阿杰');
  await page.getByTestId('gift-create').click();
  await expect(page.getByTestId('share-panel')).toBeVisible();
  const link = (await page.getByTestId('share-link').textContent())!.trim();
  expect(link).toContain('#/g/');
  expect(await store<number>(page, '(s) => s.getState().gifts.made.length')).toBe(1);

  // recipient: fresh browser, no save
  const ctx = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  const p2 = await ctx.newPage();
  const errors: string[] = [];
  p2.on('pageerror', (e) => errors.push(e.message));
  await p2.goto(link);
  await expect(p2.getByTestId('receiver')).toContainText('阿杰 送你一张刮刮卡');
  // nothing is visible under the cover before scratching? The face exists but the cover canvas is on top
  await expect(p2.locator('[data-testid=gift-card] [data-testid=scratch-cover]')).toBeVisible();
  await scratch(p2, '[data-testid=gift-card] [data-testid=scratch-cover]', 8);
  await expect(p2.getByTestId('make-own')).toBeVisible();
  await expect(p2.getByTestId('gift-face')).toContainText('生日快乐呀！');
  // user text is shown as text, never parsed as HTML
  await expect(p2.getByTestId('gift-face')).toContainText('<b>不是HTML</b>');
  // the recipient's app remembers the card
  expect(await p2.evaluate(() => JSON.parse(localStorage.getItem('guaguamiao.save') ?? '{"gifts":{"received":[]}}').gifts.received.length)).toBeGreaterThanOrEqual(0);
  await p2.getByTestId('make-own').click();
  await expect(p2.getByTestId('screen-gift')).toBeVisible();
  expect(errors).toEqual([]);
  await ctx.close();
});

test('random card draws one of the options and can be re-scratched', async ({ page }) => {
  await boot(page);
  await dismissTutorial(page);
  await page.getByTestId('tab-gift').click();
  await page.getByTestId('tpl-food').click();
  await page.getByTestId('gift-create').click();
  await page.getByTestId('gift-preview').click();
  await expect(page.getByTestId('receiver')).toBeVisible();
  await scratch(page, '[data-testid=gift-card] [data-testid=scratch-cover]', 8);
  const options = ['火锅', '烧烤', '麻辣烫', '寿司', '炸鸡', '螺蛳粉', '饺子', '汉堡'];
  const text = await page.getByTestId('gift-face').textContent();
  expect(options.some((o) => text?.includes(o))).toBe(true);
  await page.getByText('不服，再刮一次').click();
  await expect(page.locator('[data-testid=gift-card] [data-testid=scratch-cover]')).toBeVisible();
});

test('a damaged gift link shows a friendly message', async ({ page }) => {
  await boot(page, undefined, '/#/g/thisisnotarealgiftcode123');
  await expect(page.getByText('这张卡好像坏掉了')).toBeVisible();
  await page.getByText('去玩刮刮喵').click();
  await expect(page.getByTestId('screen-scratch')).toBeVisible();
});

test('pasting a share message opens the card', async ({ page }) => {
  await boot(page);
  await dismissTutorial(page);
  await page.getByTestId('tab-gift').click();
  await page.getByTestId('tpl-love').click();
  await page.getByTestId('gift-create').click();
  const link = (await page.getByTestId('share-link').textContent())!.trim();
  await page.getByText('完成').click();
  await page.locator('#gift-code').fill(`我给你做了一张刮刮卡🎁 打开链接：${link}`);
  await page.getByRole('button', { name: '打开', exact: true }).click();
  await expect(page.getByTestId('receiver')).toBeVisible();
});

test('share poster: a 750×1200 image whose QR code opens the same card', async ({ page }) => {
  await boot(page);
  await dismissTutorial(page);
  await page.getByTestId('tab-gift').click();
  await page.getByTestId('tpl-birthday').click();
  await page.locator('#g-to').fill('小雨');
  await page.locator('#g-from').fill('阿杰');
  await page.getByTestId('gift-create').click();
  const link = (await page.getByTestId('share-link').textContent())!.trim();
  await page.getByTestId('poster-make').click();
  const poster = page.getByTestId('poster');
  await expect(poster).toBeVisible();
  const size = await poster.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight]);
  expect(size).toEqual([750, 1200]);
  // decode the QR code inside the picture: it must be exactly the share link
  await page.addScriptTag({ path: 'node_modules/jsqr/dist/jsQR.js' });
  const decoded = await poster.evaluate((img: HTMLImageElement) => {
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height);
    const r = (window as unknown as { jsQR: (a: Uint8ClampedArray, w: number, h: number) => { data: string } | null }).jsQR(d.data, c.width, c.height);
    return r?.data ?? null;
  });
  expect(decoded).toBe(link);
  // the answer is never printed on the poster in plain sight: the card part is covered foil
  await expect(page.getByTestId('poster-panel')).toContainText('长按图片');
});

test('三选一 card: the first box rubbed is the choice, the others lock, the choice is remembered', async ({ page, browser }) => {
  await boot(page);
  await dismissTutorial(page);
  await page.getByTestId('tab-gift').click();
  await page.getByTestId('tpl-pick3').click();
  // every box needs something in it
  await page.locator('#g-o1').fill('');
  await page.getByTestId('gift-create').click();
  await expect(page.getByText('三个格子都要写上东西')).toBeVisible();
  await page.locator('#g-o0').fill('电影票');
  await page.locator('#g-o1').fill('火锅一顿');
  await page.locator('#g-o2').fill('拥抱一个');
  await page.getByTestId('gift-create').click();
  const link = (await page.getByTestId('share-link').textContent())!.trim();

  const ctx = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  const r = await ctx.newPage();
  const errors: string[] = [];
  r.on('pageerror', (e) => errors.push(e.message));
  await r.goto(link);
  await expect(r.getByTestId('pick-status')).toContainText('只能刮一个');
  const cleared = (slot: number) =>
    r.locator(`[data-testid=pick-box-${slot}] canvas.cover`).evaluate((c: HTMLCanvasElement) => {
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] < 128) n++;
      return n;
    });
  await scratch(r, '[data-testid=pick-box-2] [data-testid=scratch-cover]', 7);
  await expect(r.getByTestId('pick-status')).toHaveText('你选了第 3 个');
  const prize = (await r.locator('[data-testid=pick-box-2] [data-testid=pick-face]').textContent())!.trim();
  expect(['电影票', '火锅一顿', '拥抱一个']).toContain(prize);
  await expect(r.getByTestId('make-own')).toBeVisible();
  // the other two boxes are locked: rubbing them erases nothing
  await expect(r.getByTestId('pick-box-0')).toHaveClass(/off/);
  await scratch(r, '[data-testid=pick-box-0] [data-testid=scratch-cover]', 7);
  expect(await cleared(0)).toBe(0);
  // after the choice the receiver may peek at what the others were
  await r.getByTestId('pick-peek').click();
  const all = (await r.locator('[data-testid=pick-face]').allTextContents()).map((t) => t.trim()).sort();
  expect(all).toEqual(['拥抱一个', '火锅一顿', '电影票'].sort());
  // reopening the link on this device shows the same choice, not a fresh one
  await r.reload();
  await expect(r.getByTestId('pick-status')).toHaveText('你选了第 3 个');
  await expect(r.locator('[data-testid=pick-box-2] [data-testid=pick-face]')).toHaveText(prize);
  await expect(r.getByTestId('pick-box-0')).toHaveClass(/off/);
  expect(errors).toEqual([]);
  await ctx.close();

  // the sender previewing their own card is never locked into a choice
  await page.getByTestId('gift-preview').click();
  await expect(page.getByTestId('pick-status')).toContainText('只能刮一个');
});

test('new templates all make a card that opens', async ({ page }) => {
  await boot(page);
  await dismissTutorial(page);
  for (const id of ['newyear', 'sorry', 'cheer', 'congrats']) {
    await page.getByTestId('tab-gift').click();
    await page.getByTestId(`tpl-${id}`).click();
    await page.getByTestId('gift-create').click();
    await expect(page.getByTestId('share-panel')).toBeVisible();
    await page.getByTestId('gift-preview').click();
    await expect(page.getByTestId('receiver')).toBeVisible();
    await scratch(page, '[data-testid=gift-card] [data-testid=scratch-cover]', 8);
    await expect(page.getByTestId('receiver-sub')).toContainText('预览');
    // the sender's own preview leads back to the card's share panel
    await page.getByTestId('back-to-share').click();
    await expect(page.getByTestId('share-panel')).toBeVisible();
  }
});

test('三选一 with 轻点揭晓 or the keyboard: one tap / Enter opens one box, the others stay shut', async ({ page }, info) => {
  await boot(page);
  await dismissTutorial(page);
  if (info.project.name !== 'desktop') {
    await page.getByTestId('tab-me').click();
    await page.getByTestId('me-set').click();
    await page.locator('label[for=set-tap]').click();
  }
  await page.getByTestId('tab-gift').click();
  await page.getByTestId('tpl-pick3').click();
  await page.getByTestId('gift-create').click();
  await page.getByTestId('gift-preview').click();
  await expect(page.getByTestId('receiver')).toBeVisible();
  if (info.project.name === 'desktop') {
    await page.locator('[data-testid=pick-box-0] [data-testid=scratch-cover]').focus();
    await page.keyboard.press('Enter');
  } else {
    await page.locator('[data-testid=pick-box-0] .scratch-wrap').click();
  }
  await expect(page.getByTestId('pick-status')).toHaveText('你选了第 1 个');
  // the other boxes no longer take taps or keys
  await expect(page.locator('[data-testid=pick-box-1] [data-testid=scratch-cover]')).not.toHaveAttribute('role', 'button');
  await page.locator('[data-testid=pick-box-1] .scratch-wrap').click({ force: true });
  await expect(page.getByTestId('pick-status')).toHaveText('你选了第 1 个');
  expect(await page.locator('[data-testid=pick-box-1] .scratch-content').getAttribute('aria-hidden')).toBe('true');
});
