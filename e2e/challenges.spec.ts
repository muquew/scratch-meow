/** Challenges: start from 转运, see the rule enforced and the banner, give up without losing anything. */
import { expect, test } from '@playwright/test';
import { boot, fixture, store } from './helpers';

test('start 徒手开店, cats can’t be hired, then give up and carry on', async ({ page }) => {
  const save = fixture('lategame');
  save.game.prestiges = 1; // challenges open after the first 转运
  save.game.fuTotal = 6;
  await boot(page, save);
  for (let i = 0; i < 3; i++) {
    const btn = page.locator('.modal .actions button').last();
    if (await btn.isVisible().catch(() => false)) await btn.click();
  }
  await page.getByTestId('tab-upgrades').click();
  await page.getByTestId('seg-prestige').click();
  await expect(page.getByTestId('challenge-nocats')).toBeVisible();
  await page.getByTestId('start-nocats').click();
  await expect(page.locator('.modal')).toContainText('随时可以放弃');
  await page.getByTestId('confirm-challenge').click();

  // a fresh run under the rule, with a banner on the scratch screen
  await expect(page.getByTestId('challenge-banner')).toContainText('徒手开店');
  expect(await store<string>(page, '(s) => s.getState().game.challenge')).toBe('nocats');
  await page.getByTestId('tab-cats').click();
  await expect(page.getByTestId('challenge-rule-cats')).toBeVisible();
  await expect(page.getByTestId('buy-cat-1')).toBeDisabled();
  // the 猫咪 tab's dot doesn't point at hiring, which the rule forbids
  await store(page, `(s) => s.setState((st) => ({ game: { ...st.game, coins: 400 } }))`);
  await expect(page.getByTestId('tab-cats').locator('.dot')).toHaveCount(0);

  // giving up lifts the rule straight away; coins stay as they are
  await store(page, `(s) => s.setState((st) => ({ game: { ...st.game, coins: 1e6 } }))`);
  await page.getByTestId('tab-scratch').click();
  await page.getByTestId('abandon-challenge').click();
  await expect(page.locator('.modal')).toContainText('放弃挑战');
  await page.getByTestId('confirm-abandon').click();
  await expect(page.getByTestId('challenge-banner')).toHaveCount(0);
  await expect(page.locator('.toast', { hasText: '已放弃挑战' })).toBeVisible();
  expect(await store<number>(page, '(s) => s.getState().game.coins')).toBeGreaterThanOrEqual(1e6);
  await page.getByTestId('tab-cats').click();
  await expect(page.getByTestId('buy-cat-1')).toBeEnabled();
});

test('the ending appears once every prize of every card has been collected', async ({ page }) => {
  const save = fixture('lategame');
  save.game.hints = { ...save.game.hints, firstReveal: true };
  save.game.tiers = save.game.tiers.map((t: { found: number }) => ({ ...t, found: 0b11111110 }));
  // (it never interrupts a card being scratched, so start with none in hand)
  save.game.current = null;
  save.game.pending = [];
  await boot(page, save);
  // the game opens the ending on its own (once)…
  await expect.poll(() => store<boolean>(page, '(s) => !!s.getState().game.hints.ending'), { timeout: 15_000 }).toBe(true);
  // …and it waits its turn behind any other dialog: close those until it shows
  for (let i = 0; i < 20; i++) {
    if (await page.getByTestId('ending-ok').isVisible().catch(() => false)) break;
    await store(page, `(s) => { const m = s.getState().ui.modal; if (m && m.kind !== 'ending') s.getState().closeModal(); }`);
    await page.waitForTimeout(250);
  }
  await expect(page.locator('.modal')).toContainText('大结局');
  await page.getByTestId('ending-ok').click();
  await expect(page.locator('.modal')).toHaveCount(0);
});

test('session summary and break reminder setting live in 我的', async ({ page }) => {
  await boot(page, fixture('midgame'));
  for (let i = 0; i < 3; i++) {
    const btn = page.locator('.modal .actions button').last();
    if (await btn.isVisible().catch(() => false)) await btn.click();
  }
  await page.getByTestId('tab-me').click();
  await page.getByTestId('me-stats').click();
  await expect(page.getByTestId('session-stats')).toContainText('这次玩了');
  await page.getByTestId('me-set').click();
  await page.locator('#set-break').selectOption('30');
  expect(await store<number>(page, '(s) => s.getState().settings.breakReminder')).toBe(30);
  // reminders are an app-only, opt-in setting: not offered in the browser
  await expect(page.locator('#set-notify')).toHaveCount(0);
});
