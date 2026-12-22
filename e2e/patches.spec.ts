/**
 * Like a real ticket, the captions (中奖号码, 我的号码, 倍数…) are printed in the open and every
 * area has its own patch of foil.
 */
import { expect, test } from '@playwright/test';
import { TIERS } from '../src/game/config';
import { provenWins, winningCells, type Layout } from '../src/game/layouts';
import { boot, fixture, store } from './helpers';

/** How many separate foil patches each play style has (at least). */
const PATCHES: Record<string, number> = {
  match3: 1,
  numbers: 2,
  treasure: 6,
  multiplier: 2,
  lines: 1,
  beat: 2,
  symbol: 1,
  slots: 6,
  blackjack: 5,
  bingo: 1,
  words: 1,
  combo: 3,
};

test('every card type: captions printed in the open, each area under its own foil', async ({ page }, info) => {
  test.skip(info.project.name !== 'android-phone', 'one phone is enough: the layout is the same');
  const save = fixture('lategame');
  for (const t of save.game.tiers) t.unlocked = true;
  save.game.coins = 1e40;
  save.game.current = null;
  save.game.pending = [];
  await boot(page, save);
  for (const def of TIERS) {
    await store(page, `(s) => { s.setState((x) => ({ game: { ...x.game, current: null, pending: [] } })); s.getState().setManualTier(${def.id}); s.getState().buyCard(${def.id}); }`);
    const card = page.locator(`[data-testid=game-card][data-tier="${def.id}"]`);
    await expect(card).toBeVisible();
    await page.waitForTimeout(500);
    const r = await card.evaluate((el) => {
      const canvas = el.querySelector('canvas.cover') as HTMLCanvasElement;
      const cb = canvas.getBoundingClientRect();
      const ctx = canvas.getContext('2d')!;
      const alpha = (x: number, y: number) => {
        const px = Math.round(((x - cb.left) / cb.width) * canvas.width);
        const py = Math.round(((y - cb.top) / cb.height) * canvas.height);
        return ctx.getImageData(px, py, 1, 1).data[3];
      };
      const centre = (e: Element) => {
        const b = e.getBoundingClientRect();
        return [b.left + b.width / 2, b.top + b.height / 2] as const;
      };
      const spots = [...el.querySelectorAll('[data-foil]')];
      const caps = [...el.querySelectorAll('.scratch-content .cap')];
      return {
        spots: spots.length,
        covered: spots.map((s) => alpha(...centre(s))),
        caps: caps.map((c) => ({ text: c.textContent, a: alpha(...centre(c)) })),
      };
    });
    // every judgement box is named, and the names are the ones the early win check reads
    const keys = await card.locator('[data-zone]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.zone ?? ''));
    expect(keys.every((k) => k.length > 0), `${def.name}: zones named`).toBe(true);
    expect(new Set(keys).size, `${def.name}: zone names unique`).toBe(keys.length);
    const layout = await store<Layout>(page, '(s) => s.getState().game.current.layout');
    const sorted = (a: number[]) => [...a].sort((x, y) => x - y);
    expect(sorted(provenWins(layout, new Set(keys)).cells), `${def.name}: all open proves exactly the wins`).toEqual(sorted(winningCells(layout)));
    expect(r.spots, `${def.name}: foil patches`).toBeGreaterThanOrEqual(PATCHES[def.mechanic]);
    for (const a of r.covered) expect(a, `${def.name}: a patch is covered`).toBeGreaterThan(200);
    for (const c of r.caps) expect(c.a, `${def.name}: caption 「${c.text}」 is printed in the open`).toBe(0);
  }
});

test('a win shows as soon as it is scratched into view: the matching number and its winning number are enough', async ({ page, browserName }, info) => {
  test.skip(browserName !== 'chromium' || info.project.name === 'desktop', 'touch input');
  const save = fixture('lategame');
  for (const t of save.game.tiers) t.unlocked = true;
  save.game.coins = 1e40;
  save.game.current = null;
  save.game.pending = [];
  await boot(page, save);
  // a winning 幸运号码 card
  let found = false;
  for (let i = 0; i < 60 && !found; i++) {
    await store(page, `(s) => { s.setState((x) => ({ game: { ...x.game, current: null, pending: [] } })); s.getState().setManualTier(2); s.getState().buyCard(2); }`);
    found = await store<boolean>(page, '(s) => { const c = s.getState().game.current; return !!c && c.level > 0 && c.layout.mine.some((m) => m.n > 0 && c.layout.winning.includes(m.n)); }');
  }
  expect(found).toBe(true);
  const card = page.locator('[data-testid=game-card][data-tier="2"]');
  await expect(card).toBeVisible();
  await page.waitForTimeout(700);
  const [mi, nj] = await store<[number, number]>(page, '(s) => { const l = s.getState().game.current.layout; const i = l.mine.findIndex((m) => m.n > 0 && l.winning.includes(m.n)); return [i, l.winning.indexOf(l.mine[i].n)]; }');
  await expect(page.locator('.seal')).toHaveCount(0);
  const cdp = await page.context().newCDPSession(page);
  const rub = async (sel: string) => {
    const b = (await card.locator(sel).boundingBox())!;
    for (let k = 0; k < 4; k++) {
      const y = b.y + b.height * (0.2 + 0.2 * k);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x - 4, y }] });
      for (let s = 1; s <= 8; s++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: b.x - 4 + ((b.width + 8) * s) / 8, y: y + (s % 2) * 2 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
  };
  await rub(`[data-zone="m${mi}"]`);
  await page.waitForTimeout(200);
  // my number alone proves nothing yet
  await expect(page.locator('.seal')).toHaveCount(0);
  await rub(`[data-zone="n${nj}"]`);
  await expect(page.locator('.seal')).toBeVisible();
  await expect(card.locator('.mine .slot').nth(mi)).toHaveClass(/win/);
  // the card isn't done: the rest is still to be scratched
  await expect(page.getByTestId('result')).toHaveCount(0);
});
