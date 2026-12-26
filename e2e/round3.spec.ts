/** Findings of the third bug-hunt round: code review of round two, real-world conditions. */
import { expect, test, type Page } from '@playwright/test';
import LZString from 'lz-string';
import { boot, dismissTutorial, fixture, store } from './helpers';

async function openEditor(page: Page, tpl = 'birthday') {
  await boot(page);
  await dismissTutorial(page);
  await page.getByTestId('tab-gift').click();
  await page.getByTestId(`tpl-${tpl}`).click();
}

/** Types through an input method (pinyin and the like): characters composed, then committed. */
async function imeType(page: Page, phrases: string[]) {
  const cdp = await page.context().newCDPSession(page);
  for (const ph of phrases) {
    for (let i = 1; i <= ph.length; i++) await cdp.send('Input.imeSetComposition', { text: ph.slice(0, i), selectionStart: i, selectionEnd: i });
    await cdp.send('Input.insertText', { text: ph });
  }
  await cdp.detach();
}

test.describe('editor limits', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'CDP input methods');

  test('text typed through an input method is held to the limit too', async ({ page }) => {
    await openEditor(page);
    await page.locator('#g-to').click();
    await imeType(page, ['张三李四王五', '赵六钱七孙八周']);
    await page.waitForTimeout(150);
    const v = await page.locator('#g-to').inputValue();
    expect([...v].length).toBeLessThanOrEqual(12);
    expect(v.startsWith('张三李四王五')).toBe(true); // the first phrase is kept whole
  });

  test('typing into a full field changes nothing (like a length limit), and the caret stays put', async ({ page }) => {
    await openEditor(page, 'redpacket');
    // 108 + 12 = 120: exactly the limit (Chinese characters count 1 each; digits would count ½)
    const full = '新年快乐'.repeat(27) + '口令：八八八八六六六六六';
    const ta = page.locator('#g-m');
    await ta.fill(full);
    expect(await ta.inputValue()).toBe(full);
    await ta.evaluate((el: HTMLTextAreaElement) => {
      el.focus();
      el.setSelectionRange(4, 4);
    });
    await page.keyboard.type('!');
    await page.waitForTimeout(100);
    expect(await ta.inputValue()).toBe(full); // the code at the end is not pushed out
    const caret = await ta.evaluate((el: HTMLTextAreaElement) => el.selectionStart);
    expect(caret).toBe(4);
  });
});

test('a foil whose pixels the browser dropped comes back (not a blank card)', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'CDP');
  await boot(page);
  await dismissTutorial(page);
  await page.getByTestId('buy-card').click();
  const cover = page.locator('[data-testid=game-card] [data-testid=scratch-cover]');
  await expect(cover).toBeVisible();
  await cover.evaluate((c: HTMLCanvasElement) => {
    const w = window as unknown as { ctxLog: string[] };
    w.ctxLog = [];
    c.addEventListener('contextlost', () => w.ctxLog.push('lost'));
    c.addEventListener('contextrestored', () => w.ctxLog.push('restored'));
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Browser.crashGpuProcess').catch(() => {});
  await page.waitForTimeout(3000); // the browser reports the loss, then (if it may) the restore
  const log = await page.evaluate(() => (window as unknown as { ctxLog: string[] }).ctxLog);
  if (log.length === 0) test.skip(true, 'this browser kept the canvas (no GPU process to crash)');
  expect(log).toEqual(['lost', 'restored']);
  await expect(page.locator('[data-testid=game-card] .scratch-wrap')).not.toHaveClass(/lost/);
  // the foil is painted again: opaque pixels in the middle
  const alpha = await cover.evaluate((c: HTMLCanvasElement) => c.getContext('2d')!.getImageData(c.width / 2, c.height / 2, 1, 1).data[3]);
  expect(alpha).toBeGreaterThan(200);
});

test('news raised while a dialog is open is still announced to screen readers', async ({ page }) => {
  await boot(page, fixture('midgame'));
  await page.getByTestId('tab-me').click();
  await page.getByTestId('me-set').click();
  await page.getByText('导出存档码').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await store(page, `(s) => s.getState().toast({ icon: '📋', title: '存档码已复制', tone: 'good' })`);
  const announcer = page.getByTestId('news-announcer');
  await expect(announcer).toHaveText(/存档码已复制/);
  // outside the part of the page a dialog makes inert
  expect(await announcer.evaluate((el) => !el.closest('[inert]'))).toBe(true);
});

test('a card from a newer version pasted into 收到别人的卡 opens its page, which says to update', async ({ page }) => {
  await boot(page);
  await dismissTutorial(page);
  await page.getByTestId('tab-gift').click();
  const code = LZString.compressToEncodedURIComponent(JSON.stringify({ v: 2, t: 'birthday', h: '新版' }));
  await page.locator('#gift-code').fill(`https://muquew.github.io/scratch-meow/#/g/${code}`);
  await page.getByRole('button', { name: '打开', exact: true }).click();
  await expect(page.getByTestId('gift-newer')).toBeVisible();
});

test('a friend\'s unedited template card is never taken for one of the player\'s own', async ({ page, browser }) => {
  // the player makes the default 新年祝福 card, then deletes it
  await openEditor(page, 'newyear');
  await page.getByTestId('gift-create').click();
  const mine = (await page.getByTestId('share-link').textContent())!.trim();
  // a friend (another phone) makes the very same card
  const ctx = await browser.newContext();
  const friend = await ctx.newPage();
  await boot(friend);
  await dismissTutorial(friend);
  await friend.getByTestId('tab-gift').click();
  await friend.getByTestId('tpl-newyear').click();
  await friend.getByTestId('gift-create').click();
  const theirs = (await friend.getByTestId('share-link').textContent())!.trim();
  await ctx.close();
  expect(theirs).not.toBe(mine);
  // the player opens the friend's card: it is the friend's card (not a preview of their own)
  await page.goto('/' + theirs.slice(theirs.indexOf('#')));
  await expect(page.getByTestId('receiver')).toBeVisible();
  await expect(page.getByTestId('receiver-sub')).not.toContainText('预览');
});

test('the first tap after rubbing a card open counts (再来一张 never needs a second tap)', async ({ page, browserName }, info) => {
  test.skip(browserName !== 'chromium' || info.project.name === 'desktop', 'touch input');
  await boot(page, fixture('midgame'));
  await store(page, `(s) => s.setState((st) => ({ game: { ...st.game, current: null, pending: [], manualTier: 1, eventNextAt: Date.now() + 3600000 } }))`);
  const cdp = await page.context().newCDPSession(page);
  const touchTap = async (x: number, y: number) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await page.waitForTimeout(70);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  let lost = 0;
  for (const delay of [1500, 1700, 1900, 2100]) {
    // (after a tap that worked, the next card is already in play)
    if (!(await store<boolean>(page, '(s) => !!s.getState().game.current && !s.getState().game.current.revealed'))) await page.getByTestId('buy-card').click();
    const cover = page.locator('[data-testid=game-card] [data-testid=scratch-cover]');
    await cover.evaluate((el) => Promise.all(el.closest('.gcard')!.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
    const box = (await cover.boundingBox())!;
    // fast sideways rubs, the way a thumb does, until the card opens
    for (let r = 0; r < 30 && !(await page.getByTestId('result').count()); r++) {
      const y = box.y + 10 + ((r % 10) * (box.height - 20)) / 9 + Math.floor(r / 10) * 4;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + 8, y }] });
      for (let s = 1; s <= 10; s++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: box.x + 8 + ((box.width - 16) * s) / 10, y: y + (s % 2) * 4 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
    await expect(page.getByTestId('result')).toBeVisible();
    await page.waitForTimeout(delay);
    while (await page.getByRole('dialog').count()) await page.locator('.modal .actions .btn').first().click();
    const uid = await store<string>(page, '(s) => s.getState().game.current.uid');
    const b = (await page.getByTestId('buy-card').boundingBox())!;
    await touchTap(b.x + b.width / 2, b.y + b.height / 2);
    await page.waitForTimeout(500);
    if ((await store<string>(page, '(s) => s.getState().game.current.uid')) === uid) {
      lost++;
      await page.getByTestId('buy-card').click(); // the second tap (so the next round has its card)
    }
  }
  expect(lost).toBe(0);
});

test('a friend\'s card opened in a second tab neither pauses the game tab nor gets lost', async ({ context }) => {
  const game = await context.newPage();
  await boot(game, fixture('midgame'));
  await game.getByTestId('tab-cats').click(); // the player is in this tab
  const card = await context.newPage();
  const code = (await import('../src/gift/codec')).encodeGift({ v: 1, t: 'thanks', th: 'mint', c: '刮开有惊喜', h: '谢谢你' } as never, 'tab2');
  await card.goto(`/#/g/${code}`);
  await card.waitForFunction(() => !!(window as unknown as { __store?: unknown }).__store);
  await card.locator('[data-testid=gift-card] [data-testid=scratch-cover]').focus();
  await card.keyboard.press('Enter'); // opened (and touched) in the second tab
  for (const p of [game, card]) {
    await p.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
  }
  await game.waitForTimeout(6500); // more than one autosave in each tab
  expect(await store<boolean>(game, '(s) => s.getState().ui.stale')).toBe(false);
  // the card opened in the other tab reaches the game's 收到的卡
  await expect.poll(() => store<number>(game, `(s) => s.getState().gifts.received.filter((r) => r.code === '${code}').length`), { timeout: 8000 }).toBe(1);
});

test('large text or a narrow screen: the cats page buy-amount buttons and the odds table stay usable', async ({ page }) => {
  await page.setViewportSize({ width: 300, height: 640 });
  await boot(page, fixture('midgame'));
  await page.getByTestId('tab-cats').click();
  const seg = (await page.locator('[role=group][aria-label=购买数量]').boundingBox())!;
  const panel = (await page.locator('[role=group][aria-label=购买数量]').locator('xpath=ancestor::div[contains(@class,"panel")][1]').boundingBox())!;
  expect(seg.x + seg.width).toBeLessThanOrEqual(panel.x + panel.width + 0.5);
  await page.setViewportSize({ width: 240, height: 640 });
  await page.getByTestId('tab-me').click();
  await page.getByText('图鉴', { exact: true }).click();
  const scroller = page.locator('.table-scroll');
  await scroller.scrollIntoViewIfNeeded();
  // the last column can be reached (scrolled to) instead of being cut off
  await scroller.evaluate((el) => (el.scrollLeft = el.scrollWidth));
  const last = (await page.locator('[data-testid=odds] th').last().boundingBox())!;
  const box = (await scroller.boundingBox())!;
  expect(last.x + last.width).toBeLessThanOrEqual(box.x + box.width + 1);
});

test('a page refresh comes back to the tab the player was on', async ({ page }) => {
  await boot(page, fixture('midgame'));
  await page.getByTestId('tab-upgrades').click();
  await page.reload();
  await page.waitForFunction(() => !!(window as unknown as { __store?: unknown }).__store);
  await expect(page.getByTestId('screen-upgrades')).toBeVisible();
  await page.goBack(); // and back still returns to 刮卡 first
  await expect(page.getByTestId('screen-scratch')).toBeVisible();
});
