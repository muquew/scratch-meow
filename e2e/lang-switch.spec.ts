/**
 * Moving between languages: who gets which language at first, what a switch keeps, and texts that
 * must not get stuck in the other language (gift drafts) or overflow the screen (long Latin names).
 */
import { expect, test, type Page } from '@playwright/test';
import { boot, fixture, store } from './helpers';

test.beforeEach(({ browserName }, info) => {
  void browserName;
  test.skip(info.project.name !== 'android-phone', 'language logic is the same on every screen');
});

const lang = (page: Page) => page.evaluate(() => document.documentElement.lang);

test.describe('a player from before languages existed, on an English phone', () => {
  test.use({ locale: 'en-US' });

  test('keeps Chinese and 万/亿 numbers', async ({ page }) => {
    const save = fixture('midgame');
    save.settings = { ...(save.settings ?? {}), numberFormat: 'cn' };
    await boot(page, save);
    expect(await lang(page)).toBe('zh-CN');
    await expect(page.getByTestId('tab-cats')).toContainText('猫咪');
    expect(await store<string>(page, `(s) => s.getState().settings.numberFormat`)).toBe('cn');
    // …and stays so on the next visit
    await page.reload();
    await page.waitForFunction(() => !!(window as unknown as { __store?: unknown }).__store);
    expect(await lang(page)).toBe('zh-CN');
  });

  test('a brand-new player on the same phone gets English, also after a reload', async ({ page }) => {
    await boot(page);
    expect(await lang(page)).toBe('en');
    // a save now exists; that must not pin a new English player to Chinese later
    await store(page, `(s) => s.getState().ui`);
    await page.reload();
    await page.waitForFunction(() => !!(window as unknown as { __store?: unknown }).__store);
    expect(await lang(page)).toBe('en');
  });
});

test('switching language comes back to Settings, and a chosen number style is kept', async ({ page }) => {
  await boot(page, fixture('midgame'));
  await page.getByTestId('tab-me').click();
  await page.getByTestId('me-set').click();
  // the player picks K/M/B themselves while playing in Chinese
  await page.locator('#set-format').selectOption('en');
  // picking the language already in use changes nothing
  await page.getByTestId('set-lang').selectOption('zh');
  await page.waitForTimeout(700);
  expect(await store<string>(page, `(s) => s.getState().settings.numberFormat`)).toBe('en');
  await page.getByTestId('set-lang').selectOption('en');
  await page.waitForFunction(() => document.documentElement.lang === 'en', null, { timeout: 10_000 });
  await page.waitForFunction(() => !!(window as unknown as { __store?: unknown }).__store);
  await expect(page.getByTestId('set-lang')).toBeVisible();
  await expect(page.getByTestId('me-set')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('set-lang').selectOption('zh');
  await page.waitForFunction(() => document.documentElement.lang === 'zh-CN', null, { timeout: 10_000 });
  await page.waitForFunction(() => !!(window as unknown as { __store?: unknown }).__store);
  expect(await store<string>(page, `(s) => s.getState().settings.numberFormat`)).toBe('en');
});

test('a gender-reveal draft written in Chinese reads right in English', async ({ page }) => {
  await boot(page, fixture('midgame'));
  await page.getByTestId('tab-gift').click();
  await page.getByTestId('tpl-gender').click();
  await page.getByRole('button', { name: /男孩/ }).click();
  await expect(page.locator('#g-h')).toHaveValue('是个男孩！');
  await page.evaluate(() => localStorage.setItem('guaguamiao.lang', 'en'));
  await page.reload();
  await page.waitForFunction(() => !!(window as unknown as { __store?: unknown }).__store);
  await page.getByTestId('tab-gift').click();
  await page.getByTestId('draft-continue').click();
  await expect(page.locator('#g-h')).toHaveValue("It's a boy!");
  await expect(page.getByRole('button', { name: /Boy/ })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: /Girl/ }).click();
  await expect(page.locator('#g-h')).toHaveValue("It's a girl!");
  await expect(page.locator('#g-m')).toHaveValue('Welcome, little princess 🎀');
});

test('a red-packet draft from Chinese is not offered in English', async ({ page }) => {
  await boot(page, fixture('midgame'));
  await page.getByTestId('tab-gift').click();
  await page.getByTestId('tpl-redpacket').click();
  await page.locator('#g-m').fill('支付宝口令 12345678');
  await page.evaluate(() => localStorage.setItem('guaguamiao.lang', 'en'));
  await page.reload();
  await page.waitForFunction(() => !!(window as unknown as { __store?: unknown }).__store);
  await page.getByTestId('tab-gift').click();
  await expect(page.getByTestId('tpl-redpacket')).toHaveCount(0);
  await expect(page.getByTestId('draft-banner')).toHaveCount(0);
});

test('the privacy link opens the English part in English', async ({ page }) => {
  await boot(page, fixture('midgame'));
  await page.evaluate(() => localStorage.setItem('guaguamiao.lang', 'en'));
  await page.reload();
  await page.waitForFunction(() => !!(window as unknown as { __store?: unknown }).__store);
  await page.getByTestId('tab-me').click();
  await page.getByTestId('me-set').click();
  await page.getByRole('button', { name: /About Scratch Meow/ }).click();
  await expect(page.getByTestId('privacy-link')).toHaveAttribute('href', /privacy\.html#en$/);
});

test.describe('long Latin names at 320 px', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('a 24-letter name wraps instead of running off the screen', async ({ page }) => {
    await boot(page, fixture('midgame'));
    const name = 'W'.repeat(24);
    const code = await page.evaluate(async (n) => {
      const src = '/src/gift/codec.ts'; // (a path the dev server serves, not one tsc resolves)
      const m = (await import(/* @vite-ignore */ src)) as { encodeGift(p: unknown): string };
      return m.encodeGift({ v: 1, t: 'birthday', th: 'pink', c: 'M'.repeat(32), h: 'Hi', to: n, fr: n });
    }, name);
    await page.goto('/#/g/' + code);
    await page.waitForSelector('.receiver');
    const over = await page.evaluate(() =>
      [...document.querySelectorAll('.receiver .to, .giftcard .gc-head, .giftcard .gc-foot')].map((el) => {
        const r = el.getBoundingClientRect();
        return r.left < -1 || r.right > innerWidth + 1;
      }),
    );
    expect(over.length).toBeGreaterThan(0);
    expect(over.some(Boolean)).toBe(false);
  });
});
