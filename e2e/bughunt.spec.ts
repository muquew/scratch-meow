/** Findings of the bug-hunt round: game playtest, code review and performance review. */
import { expect, test, type Page } from '@playwright/test';
import { encodeGift } from '../src/gift/codec';
import { boot, dismissTutorial, fixture, scratch, store } from './helpers';

const hud = (page: Page) => page.locator('header.hud').boundingBox();

for (const width of [0, 320]) {
  test(`the header never changes height when badges come and go (the card never jumps)${width ? ` · ${width}px wide` : ''}`, async ({ page }) => {
    if (width) await page.setViewportSize({ width, height: 640 });
    await boot(page, fixture('midgame'));
    const before = (await hud(page))!;
    const screenTop = (await page.locator('main.screen').boundingBox())!.y;
    await store(
      page,
      `(s) => {
        s.setState((st) => ({ game: { ...st.game, eventNextAt: Date.now() - 1, fu: 1234567, fuTotal: 1234567, combo: 9, lastRevealAt: Date.now(), frenzyUntil: Date.now() + 30000 } }));
        s.getState().setUpdateReady();
        s.getState().setSaveFailed(true);
      }`,
    );
    await expect(page.getByTestId('envelope')).toBeVisible();
    await expect(page.getByTestId('combo')).toBeVisible();
    await expect(page.getByTestId('update-ready')).toBeVisible();
    const after = (await hud(page))!;
    expect(after.height).toBe(before.height);
    expect((await page.locator('main.screen').boundingBox())!.y).toBe(screenTop);
    // everything still fits on the phone's width: nothing pushed off the edge
    const vw = page.viewportSize()!.width;
    for (const id of ['envelope', 'combo', 'update-ready', 'save-failed']) {
      const b = (await page.getByTestId(id).boundingBox())!;
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width).toBeLessThanOrEqual(vw + 0.5);
    }
  });
}

test('news covers only the coin row: the red envelope stays visible and tappable', async ({ page }) => {
  await boot(page, fixture('midgame'));
  await store(page, `(s) => s.setState((st) => ({ game: { ...st.game, eventNextAt: Date.now() - 1 } }))`);
  await expect(page.getByTestId('envelope')).toBeVisible();
  await store(page, `(s) => { for (let i = 0; i < 3; i++) s.getState().toast({ icon: '🔔', title: '一条很长很长很长很长很长很长的消息标题 ' + i, body: '还有一段很长很长很长很长很长很长的说明文字', tone: 'info' }); }`);
  await expect(page.locator('.toast')).toHaveCount(1);
  const toast = (await page.locator('.toast').boundingBox())!;
  const env = (await page.getByTestId('envelope').boundingBox())!;
  expect(toast.y + toast.height).toBeLessThanOrEqual(env.y + 1);
  // the title and the body each get their own line (nothing cut mid-way into nothing)
  const lines = await page.locator('.toast > div > *').evaluateAll((els) => els.map((e) => (e as HTMLElement).getBoundingClientRect().top));
  expect(lines.length).toBe(2);
  expect(lines[1]).toBeGreaterThan(lines[0]);
});

test('dialogs: focus moves in, Tab stays in, Esc closes, the page behind is out of reach, focus comes back', async ({ page }) => {
  await boot(page);
  // the tutorial dialog of a new player: focus is on its button, the page behind is inert
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await page.evaluate(() => !!document.activeElement?.closest('[role=dialog]'))).toBe(true);
  expect(await page.locator('.app-body').getAttribute('inert')).not.toBeNull();
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('[role=dialog]'))).toBe(true);
  }
  // named by its heading
  const label = await page.getByRole('dialog').getAttribute('aria-labelledby');
  expect(await page.locator(`[id="${label}"]`).textContent()).toBe('怎么玩');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await page.locator('.app-body').getAttribute('inert')).toBeNull();

  // a dialog opened from a button gives focus back to that button when it closes
  await page.getByTestId('rules-btn').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByTestId('rules-btn')).toBeFocused();
});

test('dialogs that undo a lot start on the way out, not on the button that does it', async ({ page }) => {
  await boot(page, fixture('midgame'));
  await page.getByTestId('tab-me').click();
  await page.getByTestId('me-set').click();
  await page.getByRole('button', { name: '清空进度重新开始' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('button', { name: '取消' })).toBeFocused();
});

test('the browser back button closes a dialog instead of leaving the game', async ({ page }) => {
  await boot(page, fixture('midgame'));
  await page.getByTestId('rules-btn').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe('/');
  expect(await page.evaluate(() => !!(window as unknown as { __store?: unknown }).__store)).toBe(true);
  // a dialog closed with its own button leaves no extra history step behind
  await page.getByTestId('rules-btn').click();
  await page.getByRole('dialog').getByRole('button', { name: '知道了' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => (history.state as { dialog?: boolean } | null)?.dialog ?? false)).toBe(false);
});

/** Share of the foil that has been scratched away (transparent pixels of the cover canvas). */
function cleared(page: Page) {
  return page.locator('[data-testid=game-card] [data-testid=scratch-cover]').evaluate((c: HTMLCanvasElement) => {
    const ctx = c.getContext('2d')!;
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let clear = 0;
    for (let i = 3; i < d.length; i += 16) if (d[i] < 20) clear++;
    return clear / (d.length / 16);
  });
}

test('a half-scratched card comes back half-scratched: after another tab, and after a reload', async ({ page }) => {
  await boot(page);
  await dismissTutorial(page);
  await page.getByTestId('buy-card').click();
  // rub one corner only (a short stroke, nowhere near opening the card)
  const cover = page.locator('[data-testid=game-card] [data-testid=scratch-cover]');
  await cover.evaluate((el) => Promise.all(el.closest('.gcard')!.getAnimations().map((a) => a.finished.catch(() => {}))));
  const box = (await cover.boundingBox())!;
  await page.mouse.move(box.x + 8, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.35, box.y + 14, { steps: 8 });
  await page.mouse.up();
  const first = await cleared(page);
  expect(first).toBeGreaterThan(0.01);
  expect(await page.getByTestId('result').count()).toBe(0);

  await page.getByTestId('tab-cats').click();
  await page.getByTestId('tab-scratch').click();
  await expect(cover).toBeVisible();
  expect(Math.abs((await cleared(page)) - first)).toBeLessThan(0.01);

  await page.reload();
  await page.waitForFunction(() => !!(window as unknown as { __store?: unknown }).__store);
  await expect(cover).toBeVisible();
  expect(Math.abs((await cleared(page)) - first)).toBeLessThan(0.01);
  // and it still opens normally from there
  await scratch(page, '[data-testid=game-card] [data-testid=scratch-cover]');
  await expect(page.getByTestId('result')).toBeVisible();
});

test('picking another card type shows that card, not the old result', async ({ page }) => {
  await boot(page, fixture('midgame'));
  await store(page, `(s) => s.setState((st) => ({ game: { ...st.game, current: null, manualTier: 1 } }))`);
  await page.getByTestId('buy-card').click();
  await page.locator('[data-testid=game-card] [data-testid=scratch-cover]').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('result')).toBeVisible();
  await page.locator('.tier-chip', { hasText: '幸运号码' }).click();
  await expect(page.getByTestId('card-back')).toBeVisible();
  await expect(page.getByTestId('result')).toHaveCount(0);
  await expect(page.getByTestId('buy-card')).toContainText('买一张');
});

test('the locked card in the strip leads to where it is unlocked: the cats page, or the talents', async ({ page }) => {
  await boot(page);
  await dismissTutorial(page);
  await page.getByTestId('next-tier-chip').click();
  await expect(page.getByTestId('screen-cats')).toBeVisible();
  await expect(page.locator('.counter.locked')).toBeInViewport();

  // a card that needs a talent first: straight to 转运 · 天赋
  await store(page, `(s) => s.setState((st) => ({ game: { ...st.game, tiers: st.game.tiers.map((t, i) => ({ ...t, unlocked: i < 8 })) } }))`);
  await page.getByTestId('tab-scratch').click();
  await page.getByTestId('next-tier-chip').click();
  await expect(page.getByTestId('seg-prestige')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('tab-cats').click();
  await page.getByTestId('goto-talents').click();
  await expect(page.getByTestId('seg-prestige')).toHaveAttribute('aria-pressed', 'true');
});

test('a game left open with cats earning does not keep the page animating (battery)', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { rafCalls: number };
    w.rafCalls = 0;
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) => {
      w.rafCalls++;
      return raf(cb);
    };
  });
  await boot(page, fixture('midgame'));
  await page.waitForTimeout(1500); // the first glide (load) is over
  const income = await store<number>(page, `(s) => { const g = s.getState().game; return g.tiers.reduce((a, t) => a + t.cats, 0); }`);
  expect(income).toBeGreaterThan(0);
  const start = await page.evaluate(() => (window as unknown as { rafCalls: number }).rafCalls);
  await page.waitForTimeout(3000);
  const calls = (await page.evaluate(() => (window as unknown as { rafCalls: number }).rafCalls)) - start;
  // five ticks a second may each draw one frame of the counter; a never-ending glide would be ~180
  expect(calls).toBeLessThan(45);
  // the coin counter still follows the income
  const a = await page.locator('#hud-coins .amount').textContent();
  await page.waitForTimeout(1200);
  expect(await page.locator('#hud-coins .amount').textContent()).not.toBe(a);
});

test('the cats bob as whole pictures (composited), not as shapes inside one', async ({ page }) => {
  await boot(page, fixture('midgame'));
  await page.getByTestId('tab-cats').click();
  const face = page.locator('.counter .catface').first();
  await expect(face).toBeVisible();
  expect(await face.locator('svg.cat-bob').count()).toBe(1);
  expect(await face.locator('g.cat-bob, g.cat-paw').count()).toBe(0);
  expect(await face.locator('svg.cat-bob').evaluate((el) => getComputedStyle(el).animationName)).toBe('bob');
});

test('the red envelope time bar lasts as long as the envelope does', async ({ page }) => {
  await boot(page, fixture('midgame'));
  await store(page, `(s) => s.setState((st) => ({ game: { ...st.game, eventNextAt: Date.now() - 1 } }))`);
  await expect(page.getByTestId('envelope')).toBeVisible();
  const timing = () =>
    page.locator('.envelope .timer i').evaluate((el) => {
      const a = el.getAnimations()[0];
      return { duration: Number(a.effect!.getTiming().duration), t: Number(a.currentTime) };
    });
  const one = await timing();
  expect(one.duration).toBeGreaterThan(12_000);
  await page.waitForTimeout(1000);
  const two = await timing();
  expect(two.duration).toBe(one.duration); // not restarted by the game's ticks
  expect(two.t).toBeGreaterThan(one.t + 500);
});

test('two windows open side by side: the one in use is never paused by the idle one', async ({ context }) => {
  // window b was opened first and is left alone; the player opens window a later and plays there.
  // (b's autosave comes round first: before the fix, b saved its stale copy and paused a.)
  const b = await context.newPage();
  await boot(b);
  await dismissTutorial(b);
  const a = await context.newPage();
  await a.goto('/');
  await a.waitForFunction(() => !!(window as unknown as { __store?: unknown }).__store);
  await dismissTutorial(a);
  // a headless browser hides a page that isn't in front: keep both visible, as two real windows are
  for (const p of [a, b]) {
    await p.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
  }
  await a.getByTestId('tab-cats').click();
  await a.waitForTimeout(6500); // more than one autosave interval in both windows
  expect(await store<boolean>(a, '(s) => s.getState().ui.stale')).toBe(false);
  // the idle window is the one that steps aside
  await expect.poll(() => store<boolean>(b, '(s) => s.getState().ui.stale'), { timeout: 8000 }).toBe(true);
});

test('a save that cannot be written is reported, with a way to back up', async ({ page }) => {
  await page.addInitScript(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k: string, v: string) {
      if (k === 'guaguamiao.save') throw new DOMException('full', 'QuotaExceededError');
      return set.call(this, k, v);
    };
  });
  await boot(page);
  await dismissTutorial(page);
  await expect(page.getByTestId('save-failed')).toBeVisible({ timeout: 9000 });
  await page.getByTestId('save-failed').click();
  await expect(page.getByTestId('export-code')).toBeVisible();
});

test('valid JSON that is not a save is kept as a backup, and the player is told', async ({ page }) => {
  await boot(page, [] as unknown as object);
  await expect(page.locator('.toast', { hasText: '存档读取失败' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('guaguamiao.save.broken'))).toBe('[]');
});

test('a 三选一 box chosen but not opened still counts as received', async ({ page }) => {
  await boot(page);
  await dismissTutorial(page);
  const code = encodeGift({ v: 1, t: 'pick3', th: 'sunset', c: '选一个', o: ['奶茶', '按摩', '家务全包'] });
  await page.goto(`/#/g/${code}`);
  await expect(page.getByTestId('receiver')).toBeVisible();
  // a short rub on box 0: chosen, not open
  const cover = page.locator('[data-testid=pick-box-0] [data-testid=scratch-cover]');
  await cover.evaluate((el) => Promise.all(el.closest('.giftcard')!.getAnimations().map((a) => a.finished.catch(() => {}))));
  const b = (await cover.boundingBox())!;
  await page.mouse.move(b.x + 5, b.y + 6);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * 0.4, b.y + 8, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByTestId('pick-box-1')).toHaveClass(/off/);
  await expect.poll(() => store<number>(page, '(s) => s.getState().gifts.received.length')).toBe(1);
});

test('the foil keeps a visible focus ring that nothing clips', async ({ page }) => {
  await boot(page);
  await dismissTutorial(page);
  await page.getByTestId('buy-card').click();
  await page.locator('[data-testid=game-card] [data-testid=scratch-cover]').focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  const style = await page.locator('[data-testid=game-card] [data-testid=scratch-cover]').evaluate((el) => {
    const cs = getComputedStyle(el);
    const wrap = getComputedStyle(el.parentElement!);
    return { outline: cs.outlineStyle, offset: parseFloat(cs.outlineOffset), focused: document.activeElement === el, clips: wrap.overflow !== 'visible' };
  });
  expect(style.focused).toBe(true);
  expect(style.outline).toBe('solid');
  // inside the edge where the play area clips, around it (off the printed captions) where it doesn't
  if (style.clips) expect(style.offset).toBeLessThan(0);
  else expect(style.offset).toBeGreaterThan(0);
});

test('a keyboard player stays on the card: after it opens, and on the next card bought with Space', async ({ page }) => {
  await boot(page);
  await dismissTutorial(page);
  await page.getByTestId('buy-card').click();
  const cover = page.locator('[data-testid=game-card] [data-testid=scratch-cover]');
  await cover.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('result')).toBeVisible();
  expect(await page.evaluate(() => !!document.activeElement?.closest('[data-testid=game-card]'))).toBe(true);
  await page.waitForTimeout(600); // a finger still on the card can't buy the next one by accident
  await page.keyboard.press(' ');
  await expect(page.getByTestId('result')).toHaveCount(0);
  await expect(cover).toBeFocused();
});

test('the rules of 宾果 and 集字 say what each prize takes: the pattern, the number of words', async ({ page }) => {
  const save = fixture('lategame');
  for (const t of save.game.tiers) t.unlocked = true;
  save.game.current = null;
  save.game.pending = [];
  await boot(page, save);
  for (const [tier, text] of [
    [10, '外框（头奖）'],
    [11, '拼成 7 个词（头奖）'],
  ] as const) {
    await store(page, `(s) => s.getState().openModal({ kind: 'rules', tier: ${tier} })`);
    await expect(page.getByTestId('rules-table')).toContainText(text);
    if (tier === 10) await expect(page.getByTestId('bingo-patterns')).toContainText('四角');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
});
