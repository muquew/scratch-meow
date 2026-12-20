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

/** Two horizontal strokes through a horizontal span at a zone row's height. */
async function stroke(page: Page, x0: number, x1: number, y: number) {
  await page.mouse.move(x0, y);
  await page.mouse.down();
  await page.mouse.move(x1, y, { steps: 10 });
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

test('skipping one key cell keeps the card closed, even with most of the area scratched', async ({ page }) => {
  await boot(page);
  await dismissTutorial(page);
  await page.getByTestId('buy-card').click(); // 喵喵三连: nine symbol cells
  await expect(page.getByTestId('game-card')).toBeVisible();
  await page.waitForTimeout(500); // entry animation
  const z = await zones(page);
  expect(z).toHaveLength(9);
  const brush = await page.locator('[data-testid=game-card] .scratch-wrap').evaluate((el) => el.clientWidth * 0.075);
  const left = z[0].x - 6;
  const right = z[2].x + z[2].width + 6;

  // rows 1–2 completely, row 3 only up to well before the last cell
  for (const row of [0, 1, 2]) {
    const c = z[row * 3];
    const stop = row === 2 ? z[8].x - brush - 8 : right;
    for (const dy of [0.3, 0.7]) await stroke(page, left, stop, c.y + c.height * dy);
  }
  await page.waitForTimeout(400);

  expect(await store<boolean>(page, '(s) => s.getState().game.current.revealed')).toBe(false);
  await expect(page.getByTestId('result')).toHaveCount(0);
  // the eight scratched cells popped open completely — corners included
  for (const i of [0, 4, 7]) {
    const c = z[i];
    expect(await foilAlpha(page, c.x + 4, c.y + 4)).toBe(0);
    expect(await foilAlpha(page, c.x + c.width - 4, c.y + c.height - 4)).toBe(0);
  }
  // the skipped cell is still under foil
  expect(await foilAlpha(page, z[8].x + z[8].width / 2, z[8].y + z[8].height / 2)).toBeGreaterThan(0);

  // scratch the last cell: now the card opens and pays out
  for (const dy of [0.3, 0.7]) await stroke(page, z[8].x, z[8].x + z[8].width, z[8].y + z[8].height * dy);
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
