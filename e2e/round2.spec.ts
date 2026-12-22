/** Findings of the second bug-hunt round: code review of round one, a full playthrough, gift-side QA. */
import { expect, test, type Page } from '@playwright/test';
import { encodeGift, type GiftPayload } from '../src/gift/codec';
import { boot, dismissTutorial, fixture, scratch, store } from './helpers';

const giftCode = (p: Partial<GiftPayload> = {}) => encodeGift({ v: 1, t: 'birthday', th: 'sunset', c: '刮开有惊喜', h: '生日快乐！', ...p } as GiftPayload);
const ready = (page: Page) => page.waitForFunction(() => !!(window as unknown as { __store?: unknown }).__store);
const modalKind = (page: Page) => store<string | null>(page, '(s) => s.getState().ui.modal?.kind ?? null');

test('a new player who leaves a gift preview for the game keeps the tutorial on screen', async ({ page }) => {
  // arrives through a friend's link: the tutorial waits
  await page.addInitScript(() => {
    if (sessionStorage.getItem('e2e-seeded')) return;
    sessionStorage.setItem('e2e-seeded', '1');
    localStorage.clear();
  });
  await page.goto(`/#/g/${giftCode()}`);
  await ready(page);
  await scratch(page, '[data-testid=gift-card] [data-testid=scratch-cover]');
  await page.getByTestId('make-own').click({ timeout: 10_000 });
  await page.getByTestId('tpl-thanks').click();
  await page.getByTestId('gift-create').click();
  await page.getByTestId('gift-preview').click();
  await expect(page.getByTestId('receiver')).toBeVisible();
  await page.getByRole('button', { name: /玩「刮刮喵」/ }).click();
  await expect(page.getByTestId('dialog-tutorial')).toBeVisible();
  await page.waitForTimeout(800); // the back step has landed: the dialog is still there
  await expect(page.getByTestId('dialog-tutorial')).toBeVisible();
  expect(await modalKind(page)).toBe('tutorial');
});

test('a dialog that opens right as another closes is not swept away', async ({ page }) => {
  await boot(page, fixture('midgame'));
  // the browser takes its time going back (as it may under load): the next dialog opens meanwhile
  await page.evaluate(() => {
    const back = history.back.bind(history);
    history.back = () => void setTimeout(back, 300);
  });
  await page.getByTestId('rules-btn').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await store(page, `(s) => s.getState().closeModal()`);
  await page.waitForTimeout(50);
  await store(page, `(s) => s.getState().openModal({ kind: 'about' })`);
  await page.waitForTimeout(800);
  expect(await modalKind(page)).toBe('about');
  // and back still closes it, without leaving the game
  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await page.evaluate(() => !!(window as unknown as { __store?: unknown }).__store)).toBe(true);
});

test('an opened 福袋 of another card type keeps its result on screen', async ({ page }) => {
  await boot(page, fixture('midgame'));
  await store(page, `(s) => s.setState((st) => ({ game: { ...st.game, current: null, pending: [], manualTier: 2, dailyKey: '' } }))`);
  await page.getByTestId('daily').click();
  await page.getByTestId('pending-card').click();
  await expect(page.locator('[data-testid=game-card]')).toBeVisible();
  const tier = Number(await page.getByTestId('game-card').getAttribute('data-tier'));
  expect(tier).not.toBe(2);
  await page.locator('[data-testid=game-card] [data-testid=scratch-cover]').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('result')).toBeVisible();
  await page.waitForTimeout(400);
  await expect(page.getByTestId('game-card')).toBeVisible();
  await expect(page.getByTestId('result')).toBeVisible();
});

test('the locked chip brings the card to unlock into view, even far down the cats page', async ({ page }) => {
  await boot(page, fixture('lategame'));
  await page.getByTestId('next-tier-chip').click();
  await expect(page.getByTestId('screen-cats')).toBeVisible();
  await expect(page.locator('.counter.locked')).toBeInViewport();
});

test('the browser back button: dialog first, then 送卡 steps, then back to 刮卡 — never out of the game', async ({ page }) => {
  await boot(page, fixture('midgame'));
  await page.getByTestId('tab-cats').click();
  await page.goBack();
  await expect(page.getByTestId('screen-scratch')).toBeVisible();

  await page.getByTestId('tab-gift').click();
  await page.getByTestId('tpl-thanks').click();
  await expect(page.locator('#g-h')).toBeVisible();
  await page.goBack(); // editor → template list
  await expect(page.getByTestId('tpl-thanks')).toBeVisible();
  await expect(page.getByTestId('screen-gift')).toBeVisible();
  await page.goBack(); // 送卡 → 刮卡
  await expect(page.getByTestId('screen-scratch')).toBeVisible();

  await page.getByTestId('tab-me').click();
  await store(page, `(s) => s.getState().openModal({ kind: 'about' })`);
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.goBack(); // the dialog
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByTestId('screen-me')).toBeVisible();
  await page.goBack(); // the tab
  await expect(page.getByTestId('screen-scratch')).toBeVisible();
  expect(await page.evaluate(() => !!(window as unknown as { __store?: unknown }).__store)).toBe(true);
});

test('with reduced motion the red envelope time bar still runs out over the envelope life', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await boot(page, fixture('midgame'));
  await store(page, `(s) => s.setState((st) => ({ game: { ...st.game, eventNextAt: Date.now() - 1 } }))`);
  await expect(page.getByTestId('envelope')).toBeVisible();
  await page.waitForTimeout(1500);
  const share = await page.locator('.envelope .timer i').evaluate((el) => el.getBoundingClientRect().width / (el.parentElement as HTMLElement).getBoundingClientRect().width);
  expect(share).toBeGreaterThan(0.6);
  expect(share).toBeLessThan(0.99);
});

test('a crowded header on a 320 px phone: badges show whole or not at all, and news never hides the coins', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await boot(page, fixture('midgame'));
  await store(
    page,
    `(s) => {
      s.setState((st) => ({ game: { ...st.game, eventNextAt: Date.now() - 1, fu: 1234567, fuTotal: 1234567, combo: 9, lastRevealAt: Date.now(), frenzyUntil: Date.now() + 30000 } }));
      s.getState().setUpdateReady();
      s.getState().setSaveFailed(true);
    }`,
  );
  await expect(page.getByTestId('envelope')).toBeVisible();
  const rows = await page.locator('header.hud .hud-row').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ top: r.top, bottom: r.bottom })));
  for (const sel of ['.hud-pills .pill', '.hud-rate > span']) {
    for (const el of await page.locator(`header.hud ${sel}`).all()) {
      const b = (await el.boundingBox())!;
      const row = rows.find((r) => b.y >= r.top - 2 && b.y < r.bottom);
      if (!row) continue; // dropped onto the hidden line: not shown at all
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width).toBeLessThanOrEqual(320.5);
    }
  }
  await expect(page.getByTestId('envelope')).toBeInViewport();
  // (a short piece of news, which fits beside the coin count; one that doesn't fit takes the whole row
  // instead of being cut off — see round4.spec.ts)
  await store(page, `(s) => { const st = s.getState(); for (let i = 0; i < 12 && s.getState().ui.toasts.length; i++) st.dismissToast(s.getState().ui.toasts[0].id); st.toast({ icon: '🏆', title: '成就达成', body: '奖金 +2%', tone: 'gold' }); }`);
  await expect(page.locator('.toast')).toContainText('奖金 +2%');
  await expect(page.locator('.toast')).toBeVisible();
  // both measured at the same instant (the coin count may still be gliding to a new width)
  const { coinsRight, toastLeft } = await page.evaluate(() => ({
    coinsRight: document.querySelector('#hud-coins .amount')!.getBoundingClientRect().right,
    toastLeft: document.querySelector('.toast')!.getBoundingClientRect().left,
  }));
  expect(toastLeft).toBeGreaterThanOrEqual(coinsRight - 0.5);
});

test('news raised while a gift card is open waits until the player is back in the game', async ({ page }) => {
  await boot(page, fixture('midgame'));
  await page.goto(`/#/g/${giftCode()}`);
  await expect(page.getByTestId('receiver')).toBeVisible();
  await store(page, `(s) => s.getState().toast({ icon: '🎁', title: '等你回来的消息', tone: 'gold' })`);
  await page.waitForTimeout(3500); // longer than a piece of news stays up
  await page.getByRole('button', { name: /玩「刮刮喵」/ }).click();
  await expect(page.locator('.toast', { hasText: '等你回来的消息' })).toBeVisible();
});

test('someone who only opens cards sees the game tutorial once, not on every visit', async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('e2e-seeded')) return;
    sessionStorage.setItem('e2e-seeded', '1');
    localStorage.clear();
  });
  await page.goto(`/#/g/${giftCode()}`);
  await ready(page);
  await page.getByRole('button', { name: /玩「刮刮喵」/ }).click();
  await page.getByTestId('tutorial-ok').click();
  await page.waitForTimeout(5600); // the game saves
  await page.goto(`/#/g/${giftCode({ h: '又一张' })}`);
  await page.reload();
  await ready(page);
  await page.getByRole('button', { name: /玩「刮刮喵」/ }).click();
  await page.waitForTimeout(500);
  await expect(page.getByTestId('dialog-tutorial')).toHaveCount(0);
});

test('the paste box reads a real-site link whose "#" became %23, and other mangled forms', async ({ page }) => {
  await boot(page);
  await dismissTutorial(page);
  await page.getByTestId('tab-gift').click();
  const code = giftCode({ h: '粘贴来的' });
  for (const text of [`https://muquew.github.io/scratch-meow/%23/g/${code}`, `看这个 https://muquew.github.io/scratch-meow/%23%2Fg%2F${code}`]) {
    await page.locator('#gift-code').fill(text);
    await page.getByRole('button', { name: '打开', exact: true }).click();
    await expect(page.getByTestId('receiver')).toBeVisible();
    await expect(page.getByTestId('gift-face')).toContainText('粘贴来的');
    await page.getByRole('button', { name: /玩「刮刮喵」/ }).click();
    await page.getByTestId('tab-gift').click();
  }
});

test('a gift card stays usable when another window takes over the game', async ({ page }) => {
  await boot(page, fixture('midgame'));
  await page.goto(`/#/g/${giftCode()}`);
  await expect(page.getByTestId('receiver')).toBeVisible();
  await store(page, `(s) => s.getState().setStale()`);
  await expect(page.getByTestId('stale-reload')).toHaveCount(0);
  await scratch(page, '[data-testid=gift-card] [data-testid=scratch-cover]');
  await expect(page.getByTestId('gift-face')).toBeVisible();
  // back in the game, the notice is there
  await page.getByRole('button', { name: /玩「刮刮喵」/ }).click({ timeout: 10_000 });
  await expect(page.getByTestId('stale-reload')).toBeVisible();
});

test('the editor: a name holds 12 emoji, and a message can not become a column of empty lines', async ({ page }) => {
  await boot(page);
  await dismissTutorial(page);
  await page.getByTestId('tab-gift').click();
  await page.getByTestId('tpl-birthday').click();
  await page.locator('#g-to').fill('🎉'.repeat(15));
  expect(await page.locator('#g-to').inputValue()).toBe('🎉'.repeat(12));
  await page.locator('#g-m').fill('第一行' + '\n'.repeat(30) + '二\n三\n四\n五\n六\n七\n八');
  const lines = (await page.locator('#g-m').inputValue()).split('\n').length;
  expect(lines).toBeLessThanOrEqual(6);
});

test('a ?g= link opens its card; a link from a newer version says to update', async ({ page }) => {
  await boot(page);
  await page.goto(`/?g=${giftCode({ h: '查询参数' })}`);
  await expect(page.getByTestId('gift-face')).toContainText('查询参数');
  const LZ = (await import('lz-string')).default;
  await page.goto(`/#/g/${LZ.compressToEncodedURIComponent(JSON.stringify({ v: 2, t: 'birthday', h: '新版' }))}`);
  await expect(page.getByTestId('gift-newer')).toBeVisible();
});

test('转运 and challenges say what really happens: talents that keep things, rules that bar things', async ({ page }) => {
  const save = fixture('lategame');
  save.game.talents = { keeper: true, starter: true };
  save.game.runEarned = 1e12;
  await boot(page, save);
  await page.getByTestId('tab-upgrades').click();
  await page.getByTestId('seg-prestige').click();
  await page.getByTestId('prestige').click();
  await expect(page.getByRole('dialog')).toContainText('金刚刮片、红包雷达、午睡软垫保留');
  await expect(page.getByRole('dialog')).toContainText('之后自带 2000');
  await page.keyboard.press('Escape');
  // (a run that has earned little: the challenge's goal isn't met the moment it starts)
  await store(page, `(s) => s.setState((st) => ({ game: { ...st.game, challenge: 'noluck', runEarned: 0, challengeElapsedMs: 0 } }))`);
  await page.getByTestId('tab-upgrades').click();
  await page.getByRole('button', { name: '升级', exact: true }).click();
  await expect(page.getByTestId('upg-luck').getByTestId('upg-barred')).toContainText('不信运气');
  await expect(page.getByTestId('upg-paw').getByTestId('upg-barred')).toHaveCount(0);
});

test('a phone turned sideways: the first card\'s whole foil fits between the header and the tab bar', async ({ page }, info) => {
  test.skip(info.project.name === 'desktop', 'phones');
  await page.setViewportSize({ width: 915, height: 412 });
  await boot(page);
  await dismissTutorial(page);
  await page.getByTestId('buy-card').click();
  await page.waitForTimeout(700);
  const foil = (await page.locator('[data-testid=game-card] .scratch-wrap').boundingBox())!;
  const top = (await page.locator('main.screen').boundingBox())!.y;
  const bar = (await page.locator('.tabbar').boundingBox())!.y;
  expect(foil.y).toBeGreaterThanOrEqual(top - 1);
  expect(foil.y + foil.height).toBeLessThanOrEqual(bar + 1);
});
