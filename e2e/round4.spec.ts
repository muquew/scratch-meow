/** Findings of the final review: round three's touch handling, editor, tabs and news. */
import { expect, test, type Page } from '@playwright/test';
import { boot, dismissTutorial, fixture, store } from './helpers';

/** Rubs the card open with fast sideways touch strokes (as a thumb does). */
async function rubOpen(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const cover = page.locator('[data-testid=game-card] [data-testid=scratch-cover]');
  await cover.evaluate((el) => Promise.all(el.closest('.gcard')!.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
  const box = (await cover.boundingBox())!;
  for (let r = 0; r < 30 && !(await page.getByTestId('result').count()); r++) {
    const y = box.y + 10 + ((r % 10) * (box.height - 20)) / 9 + Math.floor(r / 10) * 4;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + 8, y }] });
    for (let s = 1; s <= 10; s++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: box.x + 8 + ((box.width - 16) * s) / 10, y: y + (s % 2) * 4 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  await expect(page.getByTestId('result')).toBeVisible();
  return cdp;
}

test('after a card opens, swiping on it scrolls the page again once the moment has passed — even if the player keeps swiping', async ({ page, browserName }, info) => {
  test.skip(browserName !== 'chromium' || info.project.name === 'desktop', 'touch input');
  await boot(page, fixture('midgame'));
  await store(page, `(s) => s.setState((st) => ({ game: { ...st.game, current: null, pending: [], manualTier: 1 } }))`);
  await page.getByTestId('buy-card').click();
  const cdp = await rubOpen(page);
  // a downward swipe on the card's legend (after the card opens the page has glided down to 再来一张,
  // so there is room to scroll back up)
  const swipe = async () => {
    const legend = (await page.locator('[data-testid=game-card] .legend').boundingBox())!;
    const x = legend.x + legend.width * 0.4;
    const y0 = Math.max(legend.y + 4, 140);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y0 }] });
    for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y0 + i * 12 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  await page.waitForTimeout(800); // the glide to 再来一张 is over
  expect(await page.locator('main.screen').evaluate((el) => el.scrollTop)).toBeGreaterThan(10);
  const scrollTop = () => page.locator('main.screen').evaluate((el) => el.scrollTop);
  const start = await scrollTop();
  // the player keeps swiping on the card every ~300 ms (never a 0.7 s pause): the card still lets go
  // on time, so one of these swipes scrolls the page
  for (let i = 0; i < 6; i++) {
    await swipe();
    await page.waitForTimeout(300);
  }
  expect(await scrollTop()).toBeLessThan(start);
});

test('a mouse pressed on a just-opened card and released elsewhere does not leave the card stuck', async ({ page }) => {
  await boot(page);
  await dismissTutorial(page);
  await page.getByTestId('buy-card').click();
  const cover = page.locator('[data-testid=game-card] [data-testid=scratch-cover]');
  await cover.focus();
  await page.keyboard.press('Enter');
  const box = (await cover.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(5, 5, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(1500);
  expect(await cover.evaluate((c) => c.style.pointerEvents)).toBe('none');
});

test.describe('editor', () => {
  test('a paste in the middle of a field keeps what fits of the paste, never the end of the text', async ({ page }) => {
    await boot(page);
    await dismissTutorial(page);
    await page.getByTestId('tab-gift').click();
    await page.getByTestId('tpl-birthday').click();
    const to = page.locator('#g-to');
    await to.fill('一二三四五六七八');
    await to.evaluate((el: HTMLInputElement) => {
      el.focus();
      el.setSelectionRange(3, 3);
    });
    await page.keyboard.insertText('甲乙丙丁戊己');
    await page.waitForTimeout(100);
    expect(await to.inputValue()).toBe('一二三甲乙丙丁四五六七八');
    expect(await to.evaluate((el: HTMLInputElement) => el.selectionStart)).toBe(7);
    // a full field with two characters selected: what fits of the replacement goes in
    await to.evaluate((el: HTMLInputElement) => el.setSelectionRange(0, 2));
    await page.keyboard.insertText('天地人');
    await page.waitForTimeout(100);
    expect(await to.inputValue()).toBe('天地三甲乙丙丁四五六七八');
    // Latin letters take half the room: a 12-character field holds 24 of them
    await to.fill('');
    await page.keyboard.insertText('Alexandra Montgomery-Smith');
    await page.waitForTimeout(100);
    expect(await to.inputValue()).toBe('Alexandra Montgomery-Smi');
  });
});

test('after 转运 a refresh stays where 转运 left the player (talents with 福 to spend, else 刮卡)', async ({ page }) => {
  const save = fixture('lategame');
  save.game.runEarned = 1e12;
  await boot(page, save);
  await page.getByTestId('tab-me').click();
  await store(page, `(s) => s.getState().prestige()`);
  // with fresh 福 and nothing lit yet, the talents are where the player is taken
  await expect(page.getByTestId('screen-upgrades')).toBeVisible();
  await expect(page.getByTestId('seg-prestige')).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await page.waitForFunction(() => !!(window as unknown as { __store?: unknown }).__store);
  await expect(page.getByTestId('screen-upgrades')).toBeVisible();
  // an import (which goes to 刮卡) is remembered too
  await store(page, `(s) => s.getState().replaceAll({ v: 1, savedAt: Date.now(), game: s.getState().game, settings: s.getState().settings, gifts: s.getState().gifts })`);
  await expect(page.getByTestId('screen-scratch')).toBeVisible();
  await page.reload();
  await page.waitForFunction(() => !!(window as unknown as { __store?: unknown }).__store);
  await expect(page.getByTestId('screen-scratch')).toBeVisible();
});

test('news is never cut off: beside the coin count when it fits, across the whole row when it does not', async ({ page }) => {
  for (const width of [320, 360, 375, 412]) {
    await page.setViewportSize({ width, height: 700 });
    await boot(page, fixture('midgame'));
    for (const t of [
      { icon: '🗂️', title: '新卡可以解锁了', body: '「猫咪」页底部解锁，奖金高十倍' },
      { icon: '📲', title: '可以把刮刮喵放到桌面', body: '「我的 › 设置」里添加，没网也能玩' },
      { icon: '🔄', title: '转运获得 26 点福气', body: '挑战「慢工细活」开始' },
    ]) {
      await store(page, `(s) => { const st = s.getState(); for (const x of st.ui.toasts) st.dismissToast(x.id); st.toast(${JSON.stringify({ ...t, tone: 'good' })}); }`);
      await page.waitForTimeout(250);
      const cut = await page.locator('.toast > div > *').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent));
      expect(cut, `${width}px: ${t.title}`).toEqual([]);
    }
  }
});

test('a tab that only showed a friend\'s card goes on into the game with the latest progress, not a "paused" notice', async ({ context, browserName }) => {
  test.skip(browserName !== 'chromium', 'two windows');
  const game = await context.newPage();
  await boot(game, fixture('midgame'));
  const card = await context.newPage();
  const code = (await import('../src/gift/codec')).encodeGift({ v: 1, t: 'thanks', th: 'mint', c: '刮开有惊喜', h: '谢谢你' } as never, 'tab4');
  await card.goto(`/#/g/${code}`);
  await card.waitForFunction(() => !!(window as unknown as { __store?: unknown }).__store);
  // the game tab saves meanwhile (with progress the card tab hasn't seen)
  await store(game, `(s) => s.setState((st) => ({ game: { ...st.game, coins: 777777 } }))`);
  await game.evaluate(() => window.dispatchEvent(new Event('beforeunload')));
  await card.waitForTimeout(500);
  expect(await store<boolean>(card, '(s) => s.getState().ui.stale')).toBe(false);
  // the friend goes on into the game from the card tab
  await card.evaluate(() => (location.hash = '#/'));
  await card.waitForFunction(() => !!(window as unknown as { __store?: { getState: () => { ui: { ready: boolean } } } }).__store?.getState().ui.ready);
  expect(await store<boolean>(card, '(s) => s.getState().ui.stale')).toBe(false);
  expect(await store<number>(card, '(s) => s.getState().game.coins')).toBeGreaterThanOrEqual(777777);
});

test('switching templates with a half-written card asks on the page (not a browser box), and can be undone', async ({ page }) => {
  await boot(page);
  await dismissTutorial(page);
  let browserBox = false;
  page.on('dialog', (d) => {
    browserBox = true;
    void d.dismiss();
  });
  await page.getByTestId('tab-gift').click();
  await page.getByTestId('tpl-birthday').click();
  await page.locator('#g-to').fill('小明');
  await page.getByRole('button', { name: /返回/ }).first().click();
  await expect(page.getByTestId('draft-banner')).toBeVisible();
  await page.getByTestId('tpl-thanks').click();
  await expect(page.getByTestId('draft-switch')).toBeVisible();
  await page.getByTestId('draft-switch-no').click();
  await expect(page.getByTestId('draft-banner')).toBeVisible(); // the draft is still there
  await page.getByTestId('tpl-thanks').click();
  await page.getByTestId('draft-switch-yes').click();
  await expect(page.locator('#g-to')).toHaveValue('');
  expect(browserBox).toBe(false);
});

test('the tab bar moves with the arrow keys', async ({ page }) => {
  await boot(page);
  await dismissTutorial(page);
  await page.getByTestId('tab-scratch').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('tab-cats')).toBeFocused();
  await expect(page.getByTestId('tab-cats')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByTestId('tab-me')).toHaveAttribute('aria-selected', 'true');
});

test('at 200% zoom on a phone (about 180 px wide) rows reflow instead of one character per line', async ({ page }) => {
  await page.setViewportSize({ width: 180, height: 400 });
  await boot(page, fixture('midgame'));
  await page.getByTestId('tab-upgrades').click();
  // no word squeezed to a column one character wide: every upgrade name stays on few lines
  const worst = await page.locator('.upg .t').evaluateAll((els) => Math.max(...els.map((e) => e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight || '20'))));
  expect(worst).toBeLessThanOrEqual(3);
  const segs = await page.locator('.seg button').evaluateAll((els) => Math.max(...els.map((e) => e.getBoundingClientRect().height)));
  expect(segs).toBeLessThan(70);
});

test('a long piece of news across the whole header row stays inside it while the coin count changes width', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await boot(page, fixture('midgame'));
  await store(page, `(s) => s.setState((st) => ({ game: { ...st.game, coins: 123456789012 } }))`);
  await page.waitForTimeout(700);
  await store(page, `(s) => { const st = s.getState(); for (const x of st.ui.toasts) st.dismissToast(x.id); st.toast({ icon: '📲', title: '可以把刮刮喵放到桌面', body: '「我的 › 设置」里添加，没网也能玩', tone: 'info' }); }`);
  await page.waitForTimeout(200);
  // the coin count narrows (spending) while the news is up
  await store(page, `(s) => s.setState((st) => ({ game: { ...st.game, coins: 5 } }))`);
  await page.waitForTimeout(800);
  const [news, row] = await page.evaluate(() => {
    const t = document.querySelector('.toasts')!.getBoundingClientRect();
    const r = document.querySelector('.toasts')!.closest('.hud-row')!.getBoundingClientRect();
    return [
      { l: t.left, r: t.right },
      { l: r.left, r: r.right },
    ];
  });
  expect(news.l).toBeGreaterThanOrEqual(row.l - 0.5);
  expect(news.r).toBeLessThanOrEqual(row.r + 0.5);
});
