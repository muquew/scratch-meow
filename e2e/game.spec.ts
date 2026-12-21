import { expect, test } from '@playwright/test';
import { boot, dismissTutorial, fixture, noHorizontalOverflow, scratch, store } from './helpers';

test.describe('first session', () => {
  test('new player: tutorial → buy → scratch → paid out', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await boot(page);
    await expect(page.getByRole('dialog')).toContainText('怎么玩');
    await dismissTutorial(page);
    const coins0 = await store<number>(page, '(s) => s.getState().game.coins');
    await page.getByTestId('buy-card').click();
    await expect(page.getByTestId('game-card')).toBeVisible();
    await expect(page.getByTestId('buy-card')).toBeDisabled();

    // scratching must not scroll the page (the page only scrolls afterwards, on purpose, to bring
    // "再来一张" into view once the card is revealed)
    await page.locator('main.screen').evaluate((el) => {
      const w = window as unknown as { scrolledWhileCovered: boolean };
      w.scrolledWhileCovered = false;
      el.addEventListener('scroll', () => {
        if (!document.querySelector('[data-testid=result]')) w.scrolledWhileCovered = true;
      });
    });
    await scratch(page, '[data-testid=game-card] [data-testid=scratch-cover]');
    await expect(page.getByTestId('result')).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { scrolledWhileCovered: boolean }).scrolledWhileCovered)).toBe(false);

    const g = await store<{ coins: number; current: { revealed: boolean; payout: number; paid: number } }>(page, '(s) => s.getState().game');
    expect(g.current.revealed).toBe(true);
    expect(g.coins).toBeCloseTo(coins0 - g.current.paid + g.current.payout, 3);
    await expect(page.getByTestId('buy-card')).toBeEnabled();
    await expect(page.getByTestId('buy-card')).toContainText('再来一张');
    expect(errors).toEqual([]);
  });

  test('a half-scratched card stays covered; it only opens past the threshold', async ({ page }) => {
    await boot(page);
    await dismissTutorial(page);
    await page.getByTestId('buy-card').click();
    await scratch(page, '[data-testid=game-card] [data-testid=scratch-cover]', 2);
    await page.waitForTimeout(300);
    expect(await store<boolean>(page, '(s) => s.getState().game.current.revealed')).toBe(false);
    await expect(page.getByTestId('result')).toHaveCount(0);
  });

  test('tap-to-reveal accessibility mode', async ({ page }) => {
    await boot(page);
    await dismissTutorial(page);
    await page.getByTestId('tab-me').click();
    await page.getByTestId('me-set').click();
    await page.locator('label[for=set-tap]').click();
    await page.getByTestId('tab-scratch').click();
    await page.getByTestId('buy-card').click();
    await page.locator('[data-testid=game-card] .scratch-wrap').click();
    await expect(page.getByTestId('result')).toBeVisible();
  });

  test('keyboard: Enter reveals the focused card', async ({ page }) => {
    await boot(page);
    await dismissTutorial(page);
    await page.getByTestId('buy-card').click();
    await page.locator('[data-testid=game-card] [data-testid=scratch-cover]').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('result')).toBeVisible();
  });
});

test.describe('idle loop', () => {
  test('hiring a cat produces income over time', async ({ page }) => {
    await boot(page);
    await dismissTutorial(page);
    await store(page, `(s) => s.setState((st) => ({ game: { ...st.game, coins: 5000 } }))`);
    await page.getByTestId('tab-cats').click();
    await page.getByTestId('buy-cat-1').click();
    await expect(page.getByTestId('counter-1')).toContainText('/秒');
    const a = await store<number>(page, '(s) => s.getState().game.stats.catCards');
    await page.waitForTimeout(3000);
    const b = await store<number>(page, '(s) => s.getState().game.stats.catCards');
    expect(b).toBeGreaterThan(a);
  });

  test('red envelope appears, can be caught and gives a reward', async ({ page }) => {
    await boot(page);
    await dismissTutorial(page);
    await store(page, `(s) => s.setState((st) => ({ game: { ...st.game, eventNextAt: Date.now() - 1 } }))`);
    await expect(page.getByTestId('envelope')).toBeVisible();
    // the envelope floats (never "stable" for Playwright); people tap moving targets fine
    await page.getByTestId('envelope').click({ force: true });
    await expect(page.getByRole('dialog')).toContainText('金卡');
    await page.getByTestId('golden-now').click();
    await expect(page.locator('.gcard.golden')).toBeVisible();
    await scratch(page, '[data-testid=game-card] [data-testid=scratch-cover]');
    await expect(page.getByTestId('result')).toContainText('金卡');
  });

  test('daily bag can be claimed once', async ({ page }) => {
    await boot(page);
    await dismissTutorial(page);
    await page.getByTestId('daily').click();
    await expect(page.getByTestId('daily')).toHaveCount(0);
    await expect(page.getByTestId('pending-card')).toHaveCount(1);
  });

  test('progress survives a reload, and time away is credited', async ({ page }) => {
    await boot(page, fixture('midgame'));
    const cats = await store<number>(page, '(s) => s.getState().game.tiers.reduce((a, t) => a + t.cats, 0)');
    expect(cats).toBeGreaterThan(10);
    // close the app (it saves on the way out), then come back "2 hours later"
    await page.addInitScript(() => {
      if (sessionStorage.getItem('e2e-shifted')) return;
      sessionStorage.setItem('e2e-shifted', '1');
      const save = JSON.parse(localStorage.getItem('guaguamiao.save')!);
      save.game.lastSeen = Date.now() - 2 * 3600_000;
      localStorage.setItem('guaguamiao.save', JSON.stringify(save));
    });
    await page.reload();
    await expect(page.getByRole('dialog')).toContainText('欢迎回来');
    const cats2 = await store<number>(page, '(s) => s.getState().game.tiers.reduce((a, t) => a + t.cats, 0)');
    expect(cats2).toBe(cats);
    await page.getByTestId('offline-ok').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('prestige resets the run and grants 福', async ({ page }) => {
    await boot(page, fixture('lategame'));
    await store(page, `(s) => s.setState((st) => ({ game: { ...st.game, runEarned: 2.7e10 } }))`);
    await page.getByTestId('tab-upgrades').click();
    await page.getByTestId('seg-prestige').click();
    await page.getByTestId('prestige').click();
    await page.getByTestId('prestige-confirm').click();
    const g = await store<{ fu: number; coins: number; prestiges: number }>(page, '(s) => s.getState().game');
    expect(g.fu).toBe(3);
    expect(g.prestiges).toBe(1);
    expect(g.coins).toBe(50);
    await page.getByTestId('tab-upgrades').click();
    await page.getByTestId('seg-prestige').click();
    await page.getByTestId('talent-starter').click();
    expect(await store<boolean>(page, '(s) => !!s.getState().game.talents.starter')).toBe(true);
  });
});

test.describe('saves', () => {
  test('a corrupted save is backed up and the game still starts', async ({ page }) => {
    await page.addInitScript(() => {
      if (sessionStorage.getItem('x')) return;
      sessionStorage.setItem('x', '1');
      localStorage.setItem('guaguamiao.save', '{not json');
    });
    await page.goto('/');
    await expect(page.locator('.toast')).toContainText('存档读取失败');
    expect(await page.evaluate(() => localStorage.getItem('guaguamiao.save.broken'))).toBe('{not json');
  });

  test('export then import restores progress', async ({ page }) => {
    await boot(page, fixture('midgame'));
    const coins = await store<number>(page, '(s) => s.getState().game.coins');
    await page.getByTestId('tab-me').click();
    await page.getByTestId('me-set').click();
    await page.getByText('导出存档码').click();
    const code = await page.locator('.modal textarea').inputValue();
    expect(code.startsWith('GGM1:')).toBe(true);
    await page.getByRole('button', { name: '关闭' }).click();
    await store(page, `(s) => s.getState().resetAll()`);
    expect(await store<number>(page, '(s) => s.getState().game.coins')).toBe(50);
    await dismissTutorial(page); // a fresh start shows the tutorial again
    await page.getByTestId('tab-me').click();
    await page.getByTestId('me-set').click();
    await page.getByText('导入存档码').click();
    await page.locator('#import-code').fill(code);
    await page.getByRole('button', { name: '导入', exact: true }).click();
    expect(await store<number>(page, '(s) => s.getState().game.coins')).toBeGreaterThanOrEqual(coins * 0.99);
  });
});

test.describe('layout', () => {
  for (const tab of ['scratch', 'cats', 'upgrades', 'gift', 'me'] as const) {
    test(`no sideways scrolling on the ${tab} tab`, async ({ page }) => {
      await boot(page, fixture('midgame'));
      await page.getByTestId(`tab-${tab}`).click();
      await noHorizontalOverflow(page);
      const overflowing = await page.evaluate(() =>
        [...document.querySelectorAll('.app *')].filter((el) => {
          const r = el.getBoundingClientRect();
          const app = document.querySelector('.app')!.getBoundingClientRect();
          return r.width > 0 && (r.right > app.right + 1 || r.left < app.left - 1) && !el.closest('.tier-strip') && !el.closest('.fx-layer');
        }).length,
      );
      expect(overflowing).toBe(0);
    });
  }
});
