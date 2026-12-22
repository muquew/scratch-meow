/** Findings from the gift-side playtest: small phones, two fingers, drafts, links, the sender's preview. */
import { expect, test, type Page } from '@playwright/test';
import { boot, dismissTutorial, scratch } from './helpers';

async function makeCard(page: Page, tpl: string, fill: (page: Page) => Promise<void> = async () => {}) {
  await page.getByTestId('tab-gift').click();
  await page.getByTestId(`tpl-${tpl}`).click();
  await fill(page);
  await page.getByTestId('gift-create').click();
  return (await page.getByTestId('share-link').textContent())!.trim();
}

test('a long card on a short phone scrolls: nothing is squeezed or cut off', async ({ page, browser }) => {
  await boot(page);
  await dismissTutorial(page);
  const message = Array.from({ length: 8 }, (_, i) => `第 ${i + 1} 行：谢谢你一直以来的照顾`).join('\n');
  const link = await makeCard(page, 'birthday', async (p) => {
    await p.locator('#g-h').fill('生日快乐呀，今年也要开开心心！');
    await p.locator('#g-m').fill(message);
    await p.locator('#g-from').fill('阿杰');
  });
  const ctx = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 375, height: 560 } });
  const r = await ctx.newPage();
  await r.goto(link);
  const card = r.getByTestId('gift-card');
  // the card keeps its full height (nothing clipped inside it)
  expect(await card.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  await scratch(r, '[data-testid=gift-card] [data-testid=scratch-cover]', 14);
  await expect(r.getByTestId('make-own')).toBeVisible();
  expect(await card.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  // the page scrolls down to the signature and the buttons
  await r.getByText('—— 阿杰').scrollIntoViewIfNeeded();
  await expect(r.getByText('—— 阿杰')).toBeInViewport();
  await r.getByTestId('make-own').scrollIntoViewIfNeeded();
  await expect(r.getByTestId('make-own')).toBeInViewport();
  await ctx.close();
});

test('三选一: two fingers on two boxes at once still open only one', async ({ page, browser }, info) => {
  test.skip(info.project.name === 'desktop', 'touch');
  await boot(page);
  await dismissTutorial(page);
  const link = await makeCard(page, 'pick3');
  const ctx = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  const r = await ctx.newPage();
  await r.goto(link);
  const a = (await r.locator('[data-testid=pick-box-0] [data-testid=scratch-cover]').boundingBox())!;
  const c = (await r.locator('[data-testid=pick-box-2] [data-testid=scratch-cover]').boundingBox())!;
  const cdp = await ctx.newCDPSession(r);
  const pts = (t: number, row: number) => [
    { x: a.x + 6 + (a.width - 12) * t, y: a.y + 10 + row * 18, id: 1 },
    { x: c.x + 6 + (c.width - 12) * t, y: c.y + 10 + row * 18, id: 2 },
  ];
  for (let row = 0; row < 6; row++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pts(0, row) });
    for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pts(i % 2 ? i / 10 : 1 - i / 10, row) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  const cleared = (slot: number) =>
    r.locator(`[data-testid=pick-box-${slot}] canvas.cover`).evaluate((cv: HTMLCanvasElement) => {
      const d = cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] < 128) n++;
      return n;
    });
  const [n0, n2] = [await cleared(0), await cleared(2)];
  expect(Math.min(n0, n2)).toBe(0); // one of the two boxes untouched
  expect(Math.max(n0, n2)).toBeGreaterThan(0);
  const chosen = n0 > 0 ? '1' : '3';
  await expect(r.getByTestId('pick-status')).toContainText(`第 ${chosen} 个`);
  await r.reload();
  await expect(r.getByTestId('pick-status')).toContainText(`第 ${chosen} 个`);
  await ctx.close();
});

test('drafts: 返回 keeps the card, the gift page offers to continue or drop it', async ({ page }) => {
  await boot(page);
  await dismissTutorial(page);
  await page.getByTestId('tab-gift').click();
  // just opening a template is not a draft
  await page.getByTestId('tpl-thanks').click();
  await page.getByText('返回').click();
  await expect(page.getByTestId('draft-banner')).toHaveCount(0);
  await page.getByTestId('tpl-love').click();
  await page.locator('#g-h').fill('一句很重要的话');
  await page.getByText('返回').click();
  await expect(page.getByTestId('draft-banner')).toContainText('心动告白');
  // other parts of the gift page are reachable while a draft waits
  await expect(page.locator('#gift-code')).toBeVisible();
  await page.getByTestId('draft-continue').click();
  await expect(page.locator('#g-h')).toHaveValue('一句很重要的话');
  // tapping 送卡 again goes to the list; the draft is still there
  await page.getByTestId('tab-gift').click();
  await expect(page.getByTestId('draft-banner')).toBeVisible();
  // starting a different template asks first (on the page); 先不换 keeps the draft
  await page.getByTestId('tpl-birthday').click();
  await page.getByTestId('draft-switch-no').click();
  await expect(page.getByTestId('draft-banner')).toBeVisible();
  await page.getByTestId('draft-discard').click();
  await expect(page.getByTestId('draft-banner')).toHaveCount(0);
});

test('editor: errors clear as you fix them; 男孩/女孩 keeps your own words; a red packet needs a real code', async ({ page }) => {
  await boot(page);
  await dismissTutorial(page);
  await page.getByTestId('tab-gift').click();
  await page.getByTestId('tpl-gender').click();
  await page.getByTestId('gift-create').click();
  await expect(page.getByTestId('gift-error')).toBeInViewport();
  await page.locator('#g-m').fill('我们自己写的欢迎词');
  await expect(page.getByTestId('gift-error')).toHaveCount(0);
  await page.getByRole('button', { name: '👦 男孩' }).click();
  await expect(page.locator('#g-m')).toHaveValue('我们自己写的欢迎词');
  await expect(page.locator('#g-h')).toHaveValue('是个男孩！');
  await page.getByText('返回').click();
  await page.getByTestId('draft-discard').click();

  await page.getByTestId('tpl-redpacket').click();
  for (const bad of ['口令：口令', '红包口令：', '密码：。']) {
    await page.locator('#g-m').fill(bad);
    await page.getByTestId('gift-create').click();
    await expect(page.getByTestId('gift-error')).toContainText('口令');
  }
  await page.locator('#g-m').fill('口令：8888 发财');
  await page.getByTestId('gift-create').click();
  await expect(page.getByTestId('share-panel')).toBeVisible();
});

test('my cards: the same card made twice is one entry; deleting asks once more', async ({ page }) => {
  await boot(page);
  await dismissTutorial(page);
  for (let i = 0; i < 2; i++) {
    await makeCard(page, 'custom', async (p) => p.locator('#g-h').fill('W'.repeat(24)));
    await page.getByText('完成').click();
  }
  await expect(page.locator('.gift-list .gift-item')).toHaveCount(1);
  // a long unbroken line stays inside its row
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await page.getByTestId('gift-delete').click();
  await expect(page.locator('.gift-list .gift-item')).toHaveCount(1);
  await page.getByTestId('gift-delete-confirm').click();
  await expect(page.locator('.gift-list .gift-item')).toHaveCount(0);
});

test('broken gift routes show the broken-card page; a "%23" link still opens', async ({ page }) => {
  await boot(page, undefined, '/#/g/');
  await expect(page.getByText('这张卡好像坏掉了')).toBeVisible();
  await boot(page, undefined, '/#/g/!!!!');
  await expect(page.getByText('这张卡好像坏掉了')).toBeVisible();
  await boot(page);
  await dismissTutorial(page);
  const link = await makeCard(page, 'thanks');
  const code = link.split('#/g/')[1];
  await page.goto(`/%23/g/${code}`);
  await expect(page.getByTestId('receiver')).toBeVisible();
  await expect(page.getByTestId('receiver-sub')).toContainText('预览');
});

test('the sender previewing a random card sees a preview, and 回到分享页 / back return to the share panel', async ({ page }) => {
  await boot(page);
  await dismissTutorial(page);
  await makeCard(page, 'lottery');
  await page.getByTestId('gift-preview').click();
  await expect(page.getByTestId('receiver-sub')).toContainText('预览');
  await expect(page.getByTestId('make-own')).toHaveCount(0);
  await page.getByTestId('back-to-share').click();
  await expect(page.getByTestId('share-panel')).toBeVisible();
  // the browser's back button does the same
  await page.getByTestId('gift-preview').click();
  await expect(page.getByTestId('receiver')).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId('share-panel')).toBeVisible();
});

test('a new player who goes from a card to making their own is not stopped by the game tutorial', async ({ browser }) => {
  // sender
  const s = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  const sp = await s.newPage();
  await boot(sp);
  await dismissTutorial(sp);
  const link = await makeCard(sp, 'thanks');
  // brand-new recipient
  const ctx = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  const r = await ctx.newPage();
  await r.goto(link);
  await scratch(r, '[data-testid=gift-card] [data-testid=scratch-cover]', 8);
  await r.getByTestId('make-own').click();
  await expect(r.getByTestId('tpl-birthday')).toBeVisible();
  await expect(r.getByTestId('tutorial-ok')).toHaveCount(0);
  // the tutorial waits for the game itself
  await r.getByTestId('tab-scratch').click();
  await expect(r.getByTestId('tutorial-ok')).toBeVisible();
  await ctx.close();
  await s.close();
});
