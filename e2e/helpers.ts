import { expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

/** Start with a given save (or a brand-new player when omitted). */
export async function boot(page: Page, save?: object, path = '/') {
  await page.addInitScript((s) => {
    if (sessionStorage.getItem('e2e-seeded')) return;
    sessionStorage.setItem('e2e-seeded', '1');
    localStorage.clear();
    if (s) localStorage.setItem('guaguamiao.save', s);
  }, save ? JSON.stringify(save) : null);
  await page.goto(path);
  await page.waitForFunction(() => !!(window as unknown as { __store?: unknown }).__store);
}

export function fixture(name: 'midgame' | 'lategame') {
  const save = JSON.parse(readFileSync(new URL(`../tests/fixtures/${name}.json`, import.meta.url), 'utf8'));
  save.game.lastSeen = Date.now();
  save.game.eventNextAt = Date.now() + 3600_000;
  return save;
}

/** Run a function against the live game store (dev builds expose it for tests). */
export function store<T>(page: Page, fn: string): Promise<T> {
  return page.evaluate((src) => {
    const useStore = (window as unknown as { __store: { getState(): unknown; setState(fn: unknown): void } }).__store;
    // eslint-disable-next-line no-new-func
    return new Function('useStore', `return (${src})(useStore)`)(useStore);
  }, fn);
}

export async function dismissTutorial(page: Page) {
  const ok = page.getByTestId('tutorial-ok');
  if (await ok.isVisible().catch(() => false)) await ok.click();
}

/**
 * Scratch across an element in zig-zag strokes. On touch devices this sends real touch
 * events through CDP (so touch-action / scrolling behaviour is exercised); otherwise the mouse.
 */
export async function scratch(page: Page, selector: string, rows = 9, touch = true) {
  // aim like a person would: at the card where it ends up, not mid slide-in
  await page
    .locator(selector)
    .first()
    .evaluate((el) => {
      // only the card's own, finite animations (its slide-in) — never looping ones like the hint
      const card = el.closest('.gcard, .giftcard') ?? el;
      const finite = card.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity);
      return Promise.all(finite.map((a) => a.finished.catch(() => {})));
    });
  // a tall card can put its foil below the fold: bring it on screen first, as a player would
  await page.locator(selector).first().scrollIntoViewIfNeeded();
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error('nothing to scratch');
  const isTouch = touch && (await page.evaluate(() => 'ontouchstart' in window));
  const client = isTouch ? await page.context().newCDPSession(page) : null;
  for (let r = 0; r < rows; r++) {
    const y = box.y + 8 + (r * (box.height - 16)) / (rows - 1);
    const x0 = box.x + 6;
    const x1 = box.x + box.width - 6;
    if (client) {
      await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] });
      for (let i = 1; i <= 8; i++) {
        await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + ((x1 - x0) * i) / 8, y: y + (i % 2) * 3 }] });
      }
      await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      await page.mouse.move(x0, y);
      await page.mouse.down();
      await page.mouse.move(x1, y, { steps: 8 });
      await page.mouse.up();
    }
  }
  await client?.detach();
}

export async function noHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}
