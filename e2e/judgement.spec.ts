/**
 * Display layer vs judgement layer: a card opens when every key zone (symbol, number, amount…)
 * has been uncovered — not when some share of the total area has been scratched.
 */
import { expect, test, type Page } from '@playwright/test';
import { boot, dismissTutorial, store } from './helpers';

type Box = { x: number; y: number; width: number; height: number };

async function zones(page: Page): Promise<Box[]> {
  const boxes = await page.locator('[data-testid=game-card] [data-zone]').evaluateAll((els) =>
    els.map((e) => {
      const r = e.getBoundingClientRect();
      return { x: r.left, y: r.top, width: r.width, height: r.height };
    }),
  );
  return boxes;
}

/** Two horizontal strokes through a horizontal span (used for the margin test). */
async function stroke(page: Page, x0: number, x1: number, y: number) {
  await page.mouse.move(x0, y);
  await page.mouse.down();
  await page.mouse.move(x1, y, { steps: 10 });
  await page.mouse.up();
}

/** Small deterministic PRNG so the "hand" jitters the same way every run. */
function jitter(seed: number) {
  let a = seed;
  return () => {
    a = (a * 1664525 + 1013904223) >>> 0;
    return a / 4294967296 - 0.5;
  };
}

/**
 * Scratch like a person: one finger down, a quick back-and-forth scribble over an area,
 * drifting downwards, with a wobbly hand — not neat rows.
 */
async function scribble(page: Page, area: { x0: number; x1: number; y0: number; y1: number }, step: number, seed = 1) {
  const r = jitter(seed);
  await page.mouse.move(area.x0, area.y0);
  await page.mouse.down();
  let left = true;
  for (let y = area.y0; y <= area.y1; y += step) {
    const x = left ? area.x1 : area.x0;
    await page.mouse.move(x + r() * 14, y + step / 2 + r() * 10, { steps: 6 });
    left = !left;
  }
  await page.mouse.up();
}

/** Alpha (0..255) of the foil at a page point. */
function foilAlpha(page: Page, x: number, y: number) {
  return page.locator('[data-testid=game-card] canvas.cover').evaluate(
    (c: HTMLCanvasElement, p) => {
      const r = c.getBoundingClientRect();
      const px = Math.floor(((p.x - r.left) / r.width) * c.width);
      const py = Math.floor(((p.y - r.top) / r.height) * c.height);
      return c.getContext('2d')!.getImageData(px, py, 1, 1).data[3];
    },
    { x, y },
  );
}

test('the card counts as scratched only once every key box is uncovered — scribbling everything else is not enough', async ({ page }) => {
  await boot(page);
  await dismissTutorial(page);
  await page.getByTestId('buy-card').click(); // 喵喵三连: nine symbols
  await expect(page.getByTestId('game-card')).toBeVisible();
  await page.waitForTimeout(500); // entry animation
  const z = await zones(page);
  expect(z).toHaveLength(9);
  const wrap = (await page.locator('[data-testid=game-card] .scratch-wrap').boundingBox())!;
  const brush = await page.locator('[data-testid=game-card] .scratch-wrap').evaluate((el) => el.clientWidth * 0.075);
  const cellTop = (await page.locator('[data-testid=game-card] .cell').nth(6).boundingBox())!.y;

  // scribble over the top two thirds, then the bottom row — stopping short of the last symbol
  await scribble(page, { x0: wrap.x + 4, x1: wrap.x + wrap.width - 4, y0: wrap.y + 4, y1: cellTop - brush }, brush * 1.1, 7);
  await scribble(page, { x0: wrap.x + 4, x1: z[8].x - brush - 10, y0: cellTop, y1: wrap.y + wrap.height - 4 }, brush * 1.1, 11);
  await page.waitForTimeout(400);

  expect(await store<boolean>(page, '(s) => s.getState().game.current.revealed')).toBe(false);
  await expect(page.getByTestId('result')).toHaveCount(0);
  // nothing was wiped for the player: the untouched symbol is still under foil
  expect(await foilAlpha(page, z[8].x + z[8].width / 2, z[8].y + z[8].height / 2)).toBeGreaterThan(0);

  // a few rough strokes over the last symbol: now the card counts and pays out
  await scribble(page, { x0: z[8].x - 6, x1: z[8].x + z[8].width + 6, y0: z[8].y - 4, y1: z[8].y + z[8].height + 4 }, brush * 0.9, 3);
  await expect(page.getByTestId('result')).toBeVisible();
  expect(await store<boolean>(page, '(s) => s.getState().game.current.revealed')).toBe(true);
});

test('scratching only the blank margins never opens the card', async ({ page }) => {
  await boot(page);
  await dismissTutorial(page);
  await page.getByTestId('buy-card').click();
  await page.waitForTimeout(500);
  const wrap = (await page.locator('[data-testid=game-card] .scratch-wrap').boundingBox())!;
  // run around the frame twice, hugging the edge
  for (let k = 0; k < 2; k++) {
    await stroke(page, wrap.x + 3, wrap.x + wrap.width - 3, wrap.y + 3);
    await stroke(page, wrap.x + 3, wrap.x + wrap.width - 3, wrap.y + wrap.height - 3);
    await page.mouse.move(wrap.x + 3, wrap.y + 3);
    await page.mouse.down();
    await page.mouse.move(wrap.x + 3, wrap.y + wrap.height - 3, { steps: 10 });
    await page.mouse.up();
    await page.mouse.move(wrap.x + wrap.width - 3, wrap.y + 3);
    await page.mouse.down();
    await page.mouse.move(wrap.x + wrap.width - 3, wrap.y + wrap.height - 3, { steps: 10 });
    await page.mouse.up();
  }
  await page.waitForTimeout(400);
  expect(await store<boolean>(page, '(s) => s.getState().game.current.revealed')).toBe(false);
});

test('the number card: every number and amount is its own key zone', async ({ page }) => {
  await boot(page);
  await dismissTutorial(page);
  await store(page, `(s) => s.setState((st) => ({ game: { ...st.game, coins: 1e5, tiers: st.game.tiers.map((t, i) => (i === 1 ? { ...t, unlocked: true } : t)) } }))`);
  await store(page, `(s) => s.getState().buyCard(2)`);
  await page.waitForTimeout(500);
  expect(await zones(page)).toHaveLength(8); // 2 lucky numbers + 6 of mine
});

test('scratching while the card is still sliding in counts too (boxes ignore the entry animation)', async ({ page }) => {
  await boot(page);
  await dismissTutorial(page);
  await page.getByTestId('buy-card').click();
  // no wait: one continuous back-and-forth stroke straight away, starting off the foil
  const wrap = (await page.locator('[data-testid=game-card] .scratch-wrap').boundingBox())!;
  // the card is still moving: the scribble overshoots above and below so it covers it wherever it
  // lands (but stays on screen, where a finger can be)
  const view = (await page.locator('main.screen').boundingBox())!;
  const top = Math.max(view.y + 4, wrap.y - 60);
  const bottom = Math.min(view.y + view.height - 4, wrap.y + wrap.height + 60);
  await page.mouse.move(wrap.x - 5, top);
  await page.mouse.down();
  for (let i = 0; i <= 36; i++) {
    const y = top + (i * (bottom - top)) / 36;
    await page.mouse.move(i % 2 ? wrap.x - 4 : wrap.x + wrap.width + 4, y, { steps: 3 });
  }
  await page.mouse.up();
  await expect(page.getByTestId('result')).toBeVisible();
});

test('tapping never scratches — only rubbing does', async ({ page }) => {
  await boot(page);
  await dismissTutorial(page);
  await page.getByTestId('buy-card').click();
  await page.waitForTimeout(600);
  const canvas = page.locator('[data-testid=game-card] canvas.cover');
  const wrap = (await page.locator('[data-testid=game-card] .scratch-wrap').boundingBox())!;
  const cleared = () =>
    canvas.evaluate((c: HTMLCanvasElement) => {
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] < 128) n++;
      return n;
    });
  const before = await cleared();
  // sixty taps all over the card, plus press-and-hold with a trembling finger
  for (let i = 0; i < 60; i++) {
    const x = wrap.x + 10 + ((i * 37) % 100) / 100 * (wrap.width - 20);
    const y = wrap.y + 10 + ((i * 53) % 100) / 100 * (wrap.height - 20);
    await page.mouse.click(x, y);
  }
  for (const [x, y] of [[wrap.x + 60, wrap.y + 60], [wrap.x + wrap.width / 2, wrap.y + wrap.height / 2]]) {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 3, y + 2, { steps: 4 });
    await page.mouse.move(x - 2, y - 3, { steps: 4 });
    await page.waitForTimeout(300);
    await page.mouse.up();
  }
  await page.waitForTimeout(300);
  expect(await cleared()).toBe(before); // not a single pixel of foil gone
  expect(await store<boolean>(page, '(s) => s.getState().game.current.revealed')).toBe(false);

  // one rub across the card does erase
  await page.mouse.move(wrap.x + 20, wrap.y + wrap.height / 2);
  await page.mouse.down();
  await page.mouse.move(wrap.x + wrap.width - 20, wrap.y + wrap.height / 2, { steps: 8 });
  await page.mouse.up();
  expect(await cleared()).toBeGreaterThan(before);
});

test('around the foil a vertical swipe scrolls the page; a sideways stroke scratches', async ({ page, browserName }, info) => {
  test.skip(info.project.name === 'desktop', 'touch gestures');
  void browserName;
  await page.setViewportSize({ width: 360, height: 640 });
  await boot(page);
  await dismissTutorial(page);
  await page.getByTestId('buy-card').click();
  await page.waitForTimeout(600);
  const client = await page.context().newCDPSession(page);
  // (the print between the foil patches is see-through from the start: count against a fresh foil)
  const clear = () =>
    page.locator('[data-testid=game-card] canvas.cover').evaluate((c: HTMLCanvasElement) => {
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] < 128) n++;
      return n;
    });
  const fresh = await clear();
  const foilPixels = async () => (await clear()) - fresh;
  const screenTop = () => page.locator('main.screen').evaluate((el) => el.scrollTop);
  const touch = async (points: [number, number][]) => {
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: points[0][0], y: points[0][1] }] });
    for (const [x, y] of points.slice(1)) await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };

  // swipe up on the legend: the page scrolls, no foil is touched
  await page.locator('main.screen').evaluate((el) => el.scrollTo({ top: 0, behavior: 'instant' }));
  await page.waitForTimeout(200);
  const legend = (await page.locator('[data-testid=game-card] .legend').boundingBox())!;
  const x = legend.x + legend.width / 2;
  const y = legend.y + legend.height / 2;
  const before = await screenTop();
  await touch(Array.from({ length: 12 }, (_, i) => [x, y - i * 12] as [number, number]));
  await page.waitForTimeout(400);
  expect(await screenTop()).toBeGreaterThan(before);
  expect(await foilPixels()).toBe(0);

  // a sideways stroke that starts beside the foil and runs across it scratches
  const wrap = (await page.locator('[data-testid=game-card] .scratch-wrap').boundingBox())!;
  const spot = (await page.locator('[data-testid=game-card] [data-foil]').first().boundingBox())!;
  const sy = spot.y + Math.min(30, spot.height / 2);
  await touch(Array.from({ length: 14 }, (_, i) => [wrap.x - 10 + i * ((wrap.width + 20) / 13), sy] as [number, number]));
  await page.waitForTimeout(200);
  expect(await foilPixels()).toBeGreaterThan(0);
});

test('a finger that lands while the card is still sliding in erases right under it, all stroke long', async ({ page }) => {
  await boot(page);
  await dismissTutorial(page);
  // Touch down in the very frame the new card appears (it is still 40px low and growing), then hold
  // the hand still — rubbing ±8px sideways — while the card settles underneath. Done in the page
  // so the timing is exact; the events bubble to the card like a real finger's.
  const finger = await page.evaluate(async () => {
    const frame = () => new Promise((r) => requestAnimationFrame(r));
    (document.querySelector('[data-testid=buy-card]') as HTMLElement).click();
    let canvas: HTMLCanvasElement | null = null;
    for (let i = 0; i < 30 && !canvas; i++) {
      await frame();
      canvas = document.querySelector('[data-testid=game-card] canvas.cover');
    }
    if (!canvas) throw new Error('no card');
    const r = canvas.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const send = (type: string, dx: number) =>
      canvas!.dispatchEvent(
        new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, buttons: 1, clientX: x + dx, clientY: y }),
      );
    send('pointerdown', 0);
    const t0 = performance.now();
    for (let i = 0; performance.now() - t0 < 700; i++) {
      send('pointermove', i % 2 ? -8 : 8);
      await frame();
    }
    send('pointerup', 0);
    return { x, y };
  });
  await page.waitForTimeout(300);
  // the card has settled: the foil under where the finger was is scratched off
  expect(await foilAlpha(page, finger.x, finger.y)).toBeLessThan(40);
});

test('rubbing the card around the foil (header, frame) scratches nothing and plays no scratch feedback', async ({ page }) => {
  await boot(page);
  await dismissTutorial(page);
  await page.getByTestId('buy-card').click();
  await page.waitForTimeout(600);
  await expect(page.locator('.hint-hand')).toHaveCount(1);
  const seeThrough = () =>
    page.locator('[data-testid=game-card] canvas.cover').evaluate((c: HTMLCanvasElement) => {
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] < 128) n++;
      return n;
    });
  const fresh = await seeThrough();
  const head = (await page.locator('[data-testid=game-card] .gcard-head').boundingBox())!;
  const y = head.y + head.height / 2;
  await page.mouse.move(head.x + 12, y);
  await page.mouse.down();
  let feedback = false;
  for (let i = 0; i < 10; i++) {
    await page.mouse.move(i % 2 ? head.x + 12 : head.x + head.width - 12, y + (i % 3) - 1, { steps: 6 });
    feedback ||= (await page.locator('.scratch-wrap.is-scratching').count()) > 0;
  }
  await page.mouse.up();
  expect(feedback).toBe(false);
  // the first-time hint is still there: nothing was scratched yet
  await expect(page.locator('.hint-hand')).toHaveCount(1);
  expect(await seeThrough()).toBe(fresh);
});

test('in tap-to-reveal mode the foil does not block scrolling', async ({ page }) => {
  await boot(page);
  await dismissTutorial(page);
  await store(page, `(s) => s.getState().setSetting('tapReveal', true)`);
  await page.getByTestId('buy-card').click();
  const canvas = page.locator('[data-testid=game-card] canvas.cover');
  await expect(canvas).toHaveCSS('touch-action', 'pan-y');
  await page.locator('[data-testid=game-card] .scratch-wrap').click();
  await expect(page.getByTestId('result')).toBeVisible();
});
