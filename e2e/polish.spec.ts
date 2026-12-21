/** Findings from the second playtest: fixed draws, kept drafts, foil in view, toasts out of the way. */
import { expect, test } from '@playwright/test';
import { boot, dismissTutorial, fixture, scratch, store } from './helpers';

test('a 随机抽签 link draws the same answer every time it is opened', async ({ page, browser }) => {
  await boot(page);
  await dismissTutorial(page);
  await page.getByTestId('tab-gift').click();
  await page.getByTestId('tpl-lottery').click();
  await page.getByTestId('gift-create').click();
  const link = (await page.getByTestId('share-link').textContent())!.trim();
  const answers: string[] = [];
  // four different recipients (the sender's own copy is only a preview with its own draw)
  for (let i = 0; i < 4; i++) {
    const ctx = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
    const p = await ctx.newPage();
    await p.goto(link);
    await expect(p.getByTestId('receiver')).toBeVisible();
    await scratch(p, '[data-testid=gift-card] [data-testid=scratch-cover]', 8);
    answers.push((await p.getByTestId('gift-face').textContent()) ?? '');
    await expect(p.getByText('不服，再刮一次')).toHaveCount(0); // no redraw for 谁洗碗
    await ctx.close();
  }
  expect(new Set(answers).size).toBe(1);
});

test('an unsent gift card survives switching tabs and reloading', async ({ page }) => {
  await boot(page);
  await dismissTutorial(page);
  await page.getByTestId('tab-gift').click();
  await page.getByTestId('tpl-love').click();
  const headline = page.locator('input, textarea').first();
  await headline.fill('其实我一直想说……');
  await page.getByTestId('tab-cats').click();
  await page.getByTestId('tab-gift').click();
  await expect(page.locator('input, textarea').first()).toHaveValue('其实我一直想说……');
  await page.reload();
  await dismissTutorial(page); // (a brand-new player: the game hadn't saved yet — the draft is kept on its own)
  // a refresh comes back to 送卡 (where the player was); a brand-new player's starts on 刮卡
  if (!(await page.getByTestId('screen-gift').count())) await page.getByTestId('tab-gift').click();
  await expect(page.locator('input, textarea').first()).toHaveValue('其实我一直想说……');
});

test('再来一张 from further down the page brings the whole new foil into view', async ({ page }, info) => {
  test.skip(info.project.name === 'desktop', 'phone screens');
  const save = fixture('midgame');
  save.game.current = null;
  save.game.pending = [];
  save.game.hints = { ...save.game.hints, firstReveal: true };
  await boot(page, save);
  for (let i = 0; i < 3; i++) {
    const btn = page.locator('.modal .actions button').last();
    if (await btn.isVisible().catch(() => false)) await btn.click();
  }
  for (const tier of [1, 3]) {
    await store(page, `(s) => { const st = s.getState(); while (s.getState().ui.modal) st.closeModal(); st.setManualTier(${tier}); }`);
    await page.locator('main.screen').evaluate((el) => (el.scrollTop = el.scrollHeight));
    await page.getByTestId('buy-card').click();
    await page.waitForTimeout(700); // the card has settled
    const view = (await page.locator('main.screen').boundingBox())!;
    const foil = (await page.locator('[data-testid=game-card] .scratch-wrap').boundingBox())!;
    const tabTop = (await page.locator('.tabbar').boundingBox())!.y;
    expect(foil.y).toBeGreaterThanOrEqual(view.y - 1);
    expect(foil.y + foil.height).toBeLessThanOrEqual(tabTop + 1);
    await page.locator('[data-testid=game-card] [data-testid=scratch-cover]').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('result')).toBeVisible();
  }
});

test('toasts stay in the header band, never over the card', async ({ page }) => {
  await boot(page);
  await dismissTutorial(page);
  await page.getByTestId('buy-card').click();
  await store(page, `(s) => { const st = s.getState(); for (let i = 0; i < 4; i++) st.toast({ icon: '🔔', title: '测试 ' + i, body: '一条消息', tone: 'info' }); }`);
  await expect(page.locator('.toast')).toHaveCount(1); // one at a time, the rest wait their turn
  const card = (await page.getByTestId('game-card').boundingBox())!;
  for (const t of await page.locator('.toast').all()) {
    const b = (await t.boundingBox())!;
    expect(b.y + b.height).toBeLessThanOrEqual(card.y + 1);
  }
  await expect(page.locator('.toast', { hasText: '测试 3' })).toBeVisible({ timeout: 10_000 }); // queued, then shown
});

test('add to home screen: the browser offer lives in 我的 › 设置, iPhone gets instructions', async ({ page }, info) => {
  await boot(page);
  await dismissTutorial(page);
  await page.getByTestId('tab-me').click();
  await page.getByTestId('me-set').click();
  if (info.project.name === 'iphone') {
    await page.getByTestId('install-btn').click();
    await expect(page.getByTestId('install-steps')).toContainText('添加到主屏幕');
    return;
  }
  // no offer from the browser yet: nothing shown on a desktop browser
  if (info.project.name === 'desktop') await expect(page.getByTestId('install-panel')).toHaveCount(0);
  // the browser offers installing: the button shows the browser's dialog
  await page.evaluate(() => {
    const e = new Event('beforeinstallprompt', { cancelable: true }) as Event & { prompt(): Promise<void>; userChoice: Promise<unknown> };
    e.prompt = async () => {
      (window as unknown as { prompted: boolean }).prompted = true;
    };
    e.userChoice = Promise.resolve({ outcome: 'accepted' });
    window.dispatchEvent(e);
  });
  await page.getByTestId('install-btn').click();
  expect(await page.evaluate(() => (window as unknown as { prompted?: boolean }).prompted)).toBe(true);
  await expect(page.getByTestId('install-panel')).toHaveCount(0);
});
