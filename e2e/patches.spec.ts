/**
 * Like a real ticket, the captions (中奖号码, 我的号码, 倍数…) are printed in the open and every
 * area has its own patch of foil.
 */
import { expect, test } from '@playwright/test';
import { TIERS } from '../src/game/config';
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
    expect(r.spots, `${def.name}: foil patches`).toBeGreaterThanOrEqual(PATCHES[def.mechanic]);
    for (const a of r.covered) expect(a, `${def.name}: a patch is covered`).toBeGreaterThan(200);
    for (const c of r.caps) expect(c.a, `${def.name}: caption 「${c.text}」 is printed in the open`).toBe(0);
  }
});
