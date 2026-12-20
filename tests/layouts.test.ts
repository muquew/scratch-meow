import { describe, expect, it } from 'vitest';
import { PRIZE_MULTS, type Mechanic } from '../src/game/config';
import { evaluateLayout, generateLayout, LINES, niceSplit, winningCells } from '../src/game/layouts';
import { composition, seeded } from '../src/game/rng';

const MECHANICS: Mechanic[] = ['match3', 'numbers', 'treasure', 'multiplier', 'lines'];

describe('card faces show exactly the decided prize', () => {
  for (const mech of MECHANICS) {
    it(`${mech}: every level, 1500 faces each`, () => {
      const rng = seeded(mech.length * 97);
      for (let level = 0; level < PRIZE_MULTS.length; level++) {
        for (let i = 0; i < 1500; i++) {
          const layout = generateLayout(mech, level, rng);
          expect(evaluateLayout(layout)).toBe(PRIZE_MULTS[level]);
          if (level === 0) expect(winningCells(layout)).toEqual([]);
          else expect(winningCells(layout).length).toBeGreaterThan(0);
        }
      }
    });
  }

  it('match3 never shows two different triples, and losing faces never show a triple', () => {
    const rng = seeded(5);
    for (let i = 0; i < 3000; i++) {
      const level = i % 8;
      const l = generateLayout('match3', level, rng);
      if (l.kind !== 'match3') throw new Error();
      expect(l.cells).toHaveLength(9);
      const counts = new Map<number, number>();
      l.cells.forEach((c) => counts.set(c, (counts.get(c) ?? 0) + 1));
      const triples = [...counts.values()].filter((c) => c >= 3).length;
      expect(triples).toBe(level === 0 ? 0 : 1);
    }
  });

  it('lines: exactly one complete line on winning faces', () => {
    const rng = seeded(9);
    for (let i = 0; i < 3000; i++) {
      const level = 1 + (i % 7);
      const l = generateLayout('lines', level, rng);
      if (l.kind !== 'lines') throw new Error();
      const complete = LINES.filter((line) => line.every((c) => l.paws[c]));
      expect(complete).toHaveLength(1);
    }
  });

  it('numbers: winning numbers and my numbers are in range and distinct', () => {
    const rng = seeded(11);
    for (let i = 0; i < 2000; i++) {
      const l = generateLayout('numbers', i % 8, rng);
      if (l.kind !== 'numbers') throw new Error();
      expect(new Set(l.winning).size).toBe(2);
      const mine = l.mine.map((m) => m.n);
      expect(new Set(mine).size).toBe(6);
      [...l.winning, ...mine].forEach((n) => expect(n >= 1 && n <= 36).toBe(true));
    }
  });

  it('losing faces are not biased toward "almost won" high symbols', () => {
    // in losing match3 faces every symbol should appear about equally often
    const rng = seeded(21);
    const freq = new Array(8).fill(0);
    const N = 20000;
    for (let i = 0; i < N; i++) {
      const l = generateLayout('match3', 0, rng);
      if (l.kind === 'match3') l.cells.forEach((c) => freq[c]++);
    }
    const expected = (N * 9) / 7;
    for (let s = 1; s <= 7; s++) expect(Math.abs(freq[s] - expected) / expected).toBeLessThan(0.03);
  });
});

describe('helpers', () => {
  it('composition splits n into k positive parts', () => {
    const rng = seeded(3);
    for (let i = 0; i < 2000; i++) {
      const n = 1 + Math.floor(rng() * 200);
      const k = 1 + Math.floor(rng() * Math.min(3, n));
      const parts = composition(rng, n, k);
      expect(parts).toHaveLength(k);
      expect(parts.reduce((a, b) => a + b, 0)).toBe(n);
      parts.forEach((p) => expect(p).toBeGreaterThan(0));
    }
  });

  it('niceSplit keeps totals and uses round steps for big prizes', () => {
    const rng = seeded(4);
    for (const total of PRIZE_MULTS.slice(1)) {
      for (let i = 0; i < 200; i++) {
        const parts = niceSplit(rng, total, 3);
        expect(parts.reduce((a, b) => a + b, 0)).toBe(total);
        if (total >= 100) parts.forEach((p) => expect(p % (total / 10)).toBe(0));
      }
    }
  });
});
