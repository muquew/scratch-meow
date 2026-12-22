/** A win shows as soon as the zones scratched open prove it — and never before. */
import { describe, expect, it } from 'vitest';
import type { Mechanic } from '../src/game/config';
import { generateLayout, provenWins, winningCells, winningLines, type Layout } from '../src/game/layouts';
import { seeded } from '../src/game/rng';

const MECHANICS: Mechanic[] = ['match3', 'numbers', 'treasure', 'multiplier', 'lines', 'beat', 'symbol', 'slots', 'blackjack', 'bingo', 'words', 'combo'];

/** Every zone key the face of this layout prints (mirrors Faces.tsx). */
function allKeys(l: Layout): string[] {
  const n = (count: number, p: string) => Array.from({ length: count }, (_, i) => `${p}${i}`);
  switch (l.kind) {
    case 'match3':
      return n(l.cells.length, 's');
    case 'numbers':
      return [...n(l.winning.length, 'n'), ...n(l.mine.length, 'm')];
    case 'treasure':
      return n(l.boxes.length, 't');
    case 'multiplier':
      return [...n(l.amounts.length, 'a'), 'x'];
    case 'lines':
      return n(l.paws.length, 'p');
    case 'beat':
      return [...n(l.rows.length, 'h'), ...n(l.rows.length, 'm')];
    case 'symbol':
      return n(l.cells.length, 's');
    case 'slots':
      return l.rows.flatMap((r, i) => [...r.reels.map((_, j) => `r${i}-${j}`), `rp${i}`]);
    case 'blackjack':
      return ['d', ...l.hands.flatMap((h, i) => [...h.cards.map((_, j) => `k${i}-${j}`), `kp${i}`])];
    case 'bingo':
      return n(l.calls.length, 'c');
    case 'words':
      return n(l.mine.length, 'w');
    case 'combo':
      return [...n(l.main.winning.length, 'n'), ...n(l.main.mine.length, 'm'), ...n(l.bonus.cells.length, 'b')];
  }
}

const sorted = (a: number[]) => [...a].sort((x, y) => x - y);

describe('wins proven by the scratched-open part of a card', () => {
  for (const m of MECHANICS) {
    it(`${m}: nothing before scratching, everything once all is open, never a win that isn't there`, () => {
      const rng = seeded(m.length * 7919);
      for (let k = 0; k < 400; k++) {
        const level = k % 3 === 0 ? 0 : 1 + (k % 7);
        const l = generateLayout(m, level, rng);
        const keys = allKeys(l);
        expect(provenWins(l, new Set()).cells).toEqual([]);
        const all = provenWins(l, new Set(keys));
        expect(sorted(all.cells)).toEqual(sorted(winningCells(l)));
        if (l.kind === 'lines') expect(sorted(all.lines)).toEqual(sorted(winningLines(l)));
        // any part of the card: only real wins, and opening more never takes one away
        const winners = new Set(winningCells(l));
        const order = [...keys].sort(() => rng() - 0.5);
        let before: number[] = [];
        for (let i = 1; i <= order.length; i++) {
          const now = provenWins(l, new Set(order.slice(0, i))).cells;
          if (l.kind === 'bingo') {
            // a lower pattern may be complete first (the card later pays only its highest one):
            // still a win for sure, and it stays a win
            if (now.length) expect(winners.size).toBeGreaterThan(0);
            if (before.length) expect(now.length).toBeGreaterThan(0);
          } else {
            for (const c of now) expect(winners.has(c)).toBe(true);
            for (const c of before) expect(now).toContain(c);
          }
          before = now;
        }
      }
    });
  }

  it('幸运号码: a matching number counts once its winning number is open too', () => {
    const l: Layout = { kind: 'numbers', winning: [7, 21], mine: [{ n: 21, units: 5 }, { n: 3, units: 1 }, { n: 9, units: 2 }] } as Layout;
    expect(provenWins(l, new Set(['m0'])).cells).toEqual([]);
    expect(provenWins(l, new Set(['m0', 'n0'])).cells).toEqual([]);
    expect(provenWins(l, new Set(['m0', 'n1'])).cells).toEqual([0]);
  });
});
