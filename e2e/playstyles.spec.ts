/**
 * Every tier plays a different real-ticket style. Each one can be scratched to the end by hand,
 * prints its rules, prize key and ticket footer, and fits a phone screen.
 */
import { expect, test, type Page } from '@playwright/test';
import { TIERS } from '../src/game/config';
import { boot, fixture, noHorizontalOverflow, scratch, store } from './helpers';

function allUnlocked() {
  const save = fixture('lategame');
  for (const t of save.game.tiers) t.unlocked = true;
  save.game.coins = 1e40;
  save.game.current = null;
  save.game.pending = [];
  return save;
}

async function closeDialogs(page: Page) {
  for (let i = 0; i < 4; i++) {
    const btn = page.locator('.modal .actions button').last();
    if (!(await btn.isVisible().catch(() => false))) return;
    await btn.click();
    await page.waitForTimeout(200);
  }
}

async function buy(page: Page, tier: number) {
  await store(page, `(s) => s.getState().setManualTier(${tier})`);
  await page.getByTestId('buy-card').click();
  await expect(page.locator(`[data-testid=game-card][data-tier="${tier}"]`)).toBeVisible();
}

for (const def of TIERS) {
  test(`${def.id} ${def.name} (${def.mechanic}): scratched by hand to the end`, async ({ page }) => {
    await boot(page, allUnlocked());
    await closeDialogs(page);
    await buy(page, def.id);
    const card = page.getByTestId('game-card');
    // a real ticket's print, kept short: area names on the face, ticket number and win rate below;
    // the full rule is one tap away (?), not printed on the card
    await expect(card.locator('.legend .rule')).toHaveCount(0);
    await expect(card.locator('.scratch-content .cap').first()).toBeVisible();
    await expect(card.locator('.ticket-foot')).toContainText('卡号');
    // every card says what it is: a game card, not a lottery ticket
    await expect(card.getByTestId('not-lottery')).toHaveText('娱乐卡 · 非彩票');
    await noHorizontalOverflow(page);
    await scratch(page, '[data-testid=game-card] .scratch-wrap', 12);
    await expect(page.getByTestId('result')).toBeVisible();
    // the result matches what the face shows
    const level = Number(await card.getAttribute('data-level'));
    if (level === 0) await expect(page.getByTestId('result')).toContainText('这张没中');
    else await expect(page.getByTestId('result')).not.toContainText('这张没中');
  });
}

test('宾果: squares get daubed as their numbers are scratched open among the calls', async ({ page }) => {
  await boot(page, allUnlocked());
  await closeDialogs(page);
  await buy(page, 10);
  const daubs = page.locator('.bingo .bc.daub');
  await expect(daubs).toHaveCount(1); // only the free centre before scratching
  const { board, calls } = await store<{ board: number[]; calls: number[] }>(page, `(s) => s.getState().game.current.layout`);
  // scratch the first row of six calls only
  const wrap = page.locator('[data-testid=game-card] .scratch-wrap');
  await wrap.scrollIntoViewIfNeeded();
  const first = await page.locator('[data-testid=game-card] .calls .call').nth(0).boundingBox();
  const last = await page.locator('[data-testid=game-card] .calls .call').nth(5).boundingBox();
  // one back-and-forth along the middle of the first row (the brush is wide: it reaches into row two
  // a little, never far enough to finish the card)
  const y = first!.y + first!.height / 2;
  await page.mouse.move(first!.x + 2, y);
  await page.mouse.down();
  await page.mouse.move(last!.x + last!.width - 2, y, { steps: 12 });
  await page.mouse.move(first!.x + 2, y + 1, { steps: 12 });
  await page.mouse.up();
  // every first-row call printed on the board is daubed…
  for (const n of calls.slice(0, 6).filter((x) => board.includes(x))) {
    await expect(page.locator('.bingo .bc.daub', { hasText: new RegExp(`^${n}$`) })).toHaveCount(1);
  }
  // …and nothing that was not called ever is (the brush may also have opened some of row two)
  const daubed = await daubs.allTextContents();
  for (const t of daubed) if (t !== '🐾') expect(calls).toContain(Number(t));
  expect(daubed.length).toBeLessThanOrEqual(1 + calls.filter((n) => board.includes(n)).length);
  await expect(page.getByTestId('result')).toHaveCount(0); // not finished yet: the other calls are still covered
});

test('集字: characters light up in the printed words as they are scratched open', async ({ page }) => {
  await boot(page, allUnlocked());
  await closeDialogs(page);
  await buy(page, 11);
  await expect(page.locator('.wordlist i.got')).toHaveCount(0);
  await scratch(page, '[data-testid=game-card] .scratch-wrap', 12);
  await expect(page.getByTestId('result')).toBeVisible();
  const { words, mine } = await store<{ words: string[]; mine: string[] }>(page, `(s) => s.getState().game.current.layout`);
  const lit = [...words.join('')].filter((ch) => mine.includes(ch)).length;
  await expect(page.locator('.wordlist i.got')).toHaveCount(lit);
});

test('the "?" on a card opens its rules and prize table', async ({ page }) => {
  await boot(page, allUnlocked());
  await closeDialogs(page);
  await buy(page, 9);
  await page.getByTestId('rules-btn').click();
  const table = page.getByTestId('rules-table');
  await expect(table).toBeVisible();
  await expect(table).toContainText('头奖');
  // no comparison with real lotteries any more: just what the coins are
  await expect(page.locator('.modal')).toContainText('不能提现');
  await expect(page.locator('.modal')).not.toContainText('彩票');
  await page.locator('.modal .actions button').click();
  await expect(table).toBeHidden();
  // the card is untouched: the button never started a stroke
  await expect(page.getByTestId('result')).toHaveCount(0);
});

test('a losing card is never celebrated, even with cats cheering', async ({ page }) => {
  const save = fixture('midgame');
  save.game.current = null;
  save.game.pending = [];
  await boot(page, save);
  await closeDialogs(page);
  // reveal cards until one loses (Enter reveals: the accessibility shortcut)
  for (let i = 0; i < 40; i++) {
    // buy through the store: a big win's dialog can open late and would block the buy button
    const level = await store<number>(page, `(s) => {
      const st = s.getState();
      while (s.getState().ui.modal) st.closeModal();
      st.buyCard();
      return s.getState().game.current.level;
    }`);
    const wrap = page.locator('[data-testid=game-card] [data-testid=scratch-cover]');
    await wrap.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('result')).toBeVisible();
    if (level === 0) {
      await expect(page.getByTestId('result')).toHaveClass(/lose/);
      await expect(page.getByTestId('result')).toContainText('这张没中');
      return;
    }
  }
  throw new Error('no losing card in 40 tries');
});
