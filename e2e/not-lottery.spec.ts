/** A game card and a gift card each say plainly that they are not lottery tickets. */
import { expect, test } from '@playwright/test';
import { boot, dismissTutorial } from './helpers';
import { encodeGift } from '../src/gift/codec';

test('a game card carries the 娱乐卡 · 非彩票 mark and no lottery words', async ({ page }) => {
  await boot(page);
  await expect(page.getByTestId('no-cash')).toContainText('不能提现');
  await dismissTutorial(page);
  await page.getByTestId('buy-card').click();
  const card = page.getByTestId('game-card');
  await expect(card.getByTestId('not-lottery')).toHaveText('娱乐卡 · 非彩票');
  expect((await card.innerText()).replace('娱乐卡 · 非彩票', '')).not.toMatch(/票号|保安区|中奖号码|彩票/);
});

test('the gift editor refuses lottery words and ¥; a received card shows the mark', async ({ page }) => {
  await boot(page);
  await dismissTutorial(page);
  await page.getByTestId('tab-gift').click();
  await page.getByTestId('tpl-birthday').click();
  await page.locator('#g-h').fill('体彩头奖 ¥5000000');
  await page.getByTestId('gift-create').click();
  await expect(page.getByText('卡上不能写彩票相关的字，也不能用 ¥ 符号')).toBeVisible();
  await expect(page.getByTestId('share-panel')).toHaveCount(0);
  await page.locator('#g-h').fill('生日快乐');
  await page.getByTestId('gift-create').click();
  await expect(page.getByTestId('share-panel')).toBeVisible();
  // a link made some other way: the words are blanked, and the card says what it is
  const code = encodeGift({ v: 1, t: 'birthday', th: 'peach', c: '刮开看看', h: '福彩 ¥1000000' } as never, 'nl01');
  await page.goto(`/#/g/${code}`);
  const gift = page.getByTestId('gift-card');
  await expect(gift.getByTestId('not-lottery')).toHaveText('刮刮喵 · 娱乐卡 · 非彩票');
  await gift.locator('[data-testid=scratch-cover]').focus();
  await page.keyboard.press('Enter');
  await expect(gift).not.toContainText(/福彩|¥/);
});
