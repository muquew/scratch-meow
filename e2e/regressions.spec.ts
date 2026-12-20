/** End-to-end regression tests for issues found in the independent review. */
import { expect, test } from '@playwright/test';
import { boot, dismissTutorial, fixture, store } from './helpers';
import { encodeGift } from '../src/gift/codec';

const giftCode = encodeGift({ v: 1, t: 'love', th: 'rose', c: '只给你看的秘密', h: '我喜欢你', fr: '阿杰' });

test('opening the game through a gift link still credits time away, and shows it after the card', async ({ page }) => {
  const save = fixture('midgame');
  save.game.lastSeen = Date.now() - 2 * 3600_000;
  const coinsBefore = save.game.coins;
  await boot(page, save, `/#/g/${giftCode}`);
  await expect(page.getByTestId('receiver')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0); // the card comes first
  expect(await store<number>(page, '(s) => s.getState().game.coins')).toBeGreaterThan(coinsBefore * 10);
  await page.getByText('玩「刮刮喵」刮卡小游戏').click();
  await expect(page.getByRole('dialog')).toContainText('欢迎回来');
});

test('a brand-new player arriving through a gift link gets the tutorial after the card', async ({ page }) => {
  await boot(page, undefined, `/#/g/${giftCode}`);
  await expect(page.getByTestId('receiver')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByText('玩「刮刮喵」刮卡小游戏').click();
  await expect(page.getByRole('dialog')).toContainText('怎么玩');
});

/** Pretend the user switched to another tab (headless pages are always "visible"). */
async function setVisible(page: import('@playwright/test').Page, visible: boolean) {
  await page.evaluate((v) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (v ? 'visible' : 'hidden') });
    document.dispatchEvent(new Event('visibilitychange'));
  }, visible);
}

test('two tabs never overwrite each other: the out-of-date one pauses', async ({ context }) => {
  const a = await context.newPage();
  await boot(a);
  await dismissTutorial(a);
  await store(a, `(s) => s.setState((st) => ({ game: { ...st.game, coins: 777777 } }))`);
  await setVisible(a, false); // user switches to a new tab: a saves once and goes quiet

  const b = await context.newPage();
  await b.goto('/');
  await b.waitForFunction(() => !!(window as unknown as { __store?: unknown }).__store);
  expect(await store<number>(b, '(s) => s.getState().game.coins')).toBeGreaterThanOrEqual(777777);
  await store(b, `(s) => s.setState((st) => ({ game: { ...st.game, coins: 999999 } }))`);

  // b autosaves; the hidden, now out-of-date tab a must stop instead of overwriting it later
  await expect.poll(() => a.evaluate(() => (window as unknown as { __store: { getState(): { ui: { stale: boolean } } } }).__store.getState().ui.stale), { timeout: 12_000 }).toBe(true);
  await setVisible(b, false);
  await setVisible(a, true);
  await expect(a.getByTestId('stale-reload')).toBeVisible();
  const stored = JSON.parse((await a.evaluate(() => localStorage.getItem('guaguamiao.save')))!);
  expect(stored.game.coins).toBeGreaterThanOrEqual(999999); // b's progress survived
  await a.getByTestId('stale-reload').click();
  await a.waitForFunction(() => !!(window as unknown as { __store?: unknown }).__store);
  expect(await store<number>(a, '(s) => s.getState().game.coins')).toBeGreaterThanOrEqual(999999);
});

test('auto-next keeps going after a big-win dialog', async ({ page }) => {
  await boot(page);
  await dismissTutorial(page);
  await store(page, `(s) => s.setState((st) => ({ game: { ...st.game, coins: 1e6, talents: { autonext: true } } }))`);
  await page.getByTestId('daily').click();
  await page.getByTestId('pending-card').click();
  await page.locator('[data-testid=game-card] [data-testid=scratch-cover]').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('bigwin-ok')).toBeVisible();
  await page.getByTestId('bigwin-ok').click();
  await expect
    .poll(() => store<boolean>(page, '(s) => !!s.getState().game.current && !s.getState().game.current.revealed && s.getState().game.current.kind === "normal"'), { timeout: 5000 })
    .toBe(true);
});

test('the export code holds still so it can be selected by hand', async ({ page }) => {
  await boot(page, fixture('midgame'));
  await page.getByTestId('tab-me').click();
  await page.getByTestId('me-set').click();
  await page.getByText('导出存档码').click();
  const a = await page.getByTestId('export-code').inputValue();
  await page.waitForTimeout(800);
  expect(await page.getByTestId('export-code').inputValue()).toBe(a);
});

test('the gift editor preview updates its cover as you type', async ({ page }) => {
  await boot(page);
  await dismissTutorial(page);
  await page.getByTestId('tab-gift').click();
  await page.getByTestId('tpl-custom').click();
  const pixels = () => page.locator('[data-testid=gift-card] [data-testid=scratch-cover]').evaluate((c: HTMLCanvasElement) => c.toDataURL().length + ':' + c.toDataURL().slice(-200));
  const before = await pixels();
  await page.locator('#g-cover').fill('猜猜这是什么');
  await page.waitForTimeout(200);
  expect(await pixels()).not.toBe(before);
});

test('a save broken in a way the UI cannot render is repaired on load, not a white screen', async ({ page }) => {
  const save = fixture('midgame');
  save.game.feed = [{ id: 1, at: Date.now(), tier: 13, level: 6, amount: 5, by: 'cat' }];
  save.game.current = { ...save.game.current, layout: { kind: 'numbers' } };
  await boot(page, save);
  await expect(page.getByTestId('screen-scratch')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByTestId('tab-gift').click();
  await expect(page.getByTestId('screen-gift')).toBeVisible();
});
