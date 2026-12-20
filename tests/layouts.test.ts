import { describe, expect, it } from 'vitest';
import { PRIZE_MULTS, type Mechanic } from '../src/game/config';
import {
  BEAT_MAX,
  BINGO_CALLS,
  bingoResult,
  bjTotal,
  completedWords,
  evaluateLayout,
  generateLayout,
  isBlackjack,
  LINES,
  niceSplit,
  winningCells,
  WORD_MINE,
} from '../src/game/layouts';
import { composition, seeded } from '../src/game/rng';

const MECHANICS: Mechanic[] = ['match3', 'numbers', 'treasure', 'multiplier', 'lines', 'beat', 'symbol', 'slots', 'blackjack', 'bingo', 'words', 'combo'];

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

  it('losing 三连 faces rarely flash a pair of big-prize symbols (no structural near-misses)', () => {
    const rng = seeded(21);
    const N = 40000;
    let crownPair = 0;
    let bigPair = 0;
    const freq = new Array(8).fill(0);
    for (let i = 0; i < N; i++) {
      const l = generateLayout('match3', 0, rng);
      if (l.kind !== 'match3') throw new Error();
      const counts = new Array(8).fill(0);
      l.cells.forEach((c) => {
        counts[c]++;
        freq[c]++;
      });
      expect(Math.max(...counts)).toBeLessThanOrEqual(2);
      if (counts[7] === 2) crownPair++;
      if (counts[6] === 2 || counts[7] === 2) bigPair++;
    }
    // with 7 symbols drawn evenly these were 39.6% and 66.4%
    expect(crownPair / N).toBeLessThan(0.03);
    expect(bigPair / N).toBeLessThan(0.12);
    // cheaper symbols show up more often than dearer ones
    for (let s = 1; s < 7; s++) expect(freq[s]).toBeGreaterThan(freq[s + 1]);
  });

  it('翻倍: a losing card never shows a multiplier above ×1', () => {
    const rng = seeded(22);
    for (let i = 0; i < 2000; i++) {
      const l = generateLayout('multiplier', 0, rng);
      if (l.kind !== 'multiplier') throw new Error();
      expect(l.mult).toBe(1);
    }
  });
});

describe('real-ticket play styles keep their own rules', () => {
  it('比大小: numbers in range; a row wins only when mine is bigger', () => {
    const rng = seeded(31);
    for (let i = 0; i < 3000; i++) {
      const level = i % 8;
      const l = generateLayout('beat', level, rng);
      if (l.kind !== 'beat') throw new Error();
      expect(l.rows).toHaveLength(5);
      l.rows.forEach((r) => [r.me, r.them].forEach((n) => expect(n >= 1 && n <= BEAT_MAX).toBe(true)));
      if (level === 0) expect(l.rows.every((r) => r.me <= r.them)).toBe(true);
    }
  });

  it('幸运符号: losing faces show no 🧧 or 🏮 at all', () => {
    const rng = seeded(32);
    for (let i = 0; i < 3000; i++) {
      const l = generateLayout('symbol', 0, rng);
      if (l.kind !== 'symbol') throw new Error();
      expect(l.cells).toHaveLength(12);
      expect(l.cells.every((c) => c.s >= 2)).toBe(true);
    }
  });

  it('老虎机: a losing row is never three of a kind', () => {
    const rng = seeded(33);
    for (let i = 0; i < 3000; i++) {
      const level = i % 8;
      const l = generateLayout('slots', level, rng);
      if (l.kind !== 'slots') throw new Error();
      const triples = l.rows.filter((r) => r.reels.every((x) => x === r.reels[0])).length;
      if (level === 0) expect(triples).toBe(0);
      else expect(triples).toBeGreaterThan(0);
    }
  });

  it('21点: dealer 16–19, losing hands never beat it, a 21 only on winning hands', () => {
    const rng = seeded(34);
    for (let i = 0; i < 4000; i++) {
      const level = i % 8;
      const l = generateLayout('blackjack', level, rng);
      if (l.kind !== 'blackjack') throw new Error();
      expect(l.dealer >= 16 && l.dealer <= 19).toBe(true);
      for (const h of l.hands) {
        expect(h.cards).toHaveLength(2);
        h.cards.forEach((c) => expect(c >= 1 && c <= 13).toBe(true));
        if (isBlackjack(h.cards)) expect(bjTotal(h.cards)).toBeGreaterThan(l.dealer);
      }
      if (level === 0) expect(l.hands.every((h) => bjTotal(h.cards) <= l.dealer)).toBe(true);
    }
    expect(bjTotal([1, 1])).toBe(12);
    expect(bjTotal([1, 13])).toBe(21);
    expect(isBlackjack([1, 10])).toBe(true);
  });

  it('宾果: a real board (B 1–15 … O 61–75, free centre), 18 distinct calls, highest pattern pays', () => {
    const rng = seeded(35);
    for (let i = 0; i < 2000; i++) {
      const level = i % 8;
      const l = generateLayout('bingo', level, rng);
      if (l.kind !== 'bingo') throw new Error();
      expect(l.board[12]).toBe(0);
      l.board.forEach((n, idx) => {
        if (idx === 12) return;
        const col = idx % 5;
        expect(n >= col * 15 + 1 && n <= col * 15 + 15).toBe(true);
      });
      expect(new Set(l.board).size).toBe(25);
      expect(new Set(l.calls).size).toBe(BINGO_CALLS);
      expect(bingoResult(l.board, l.calls).level).toBe(level);
    }
  });

  it('集字: 7 different words, 15 different characters, exactly as many words completed as the level', () => {
    const rng = seeded(36);
    for (let i = 0; i < 2000; i++) {
      const level = i % 8;
      const l = generateLayout('words', level, rng);
      if (l.kind !== 'words') throw new Error();
      expect(new Set(l.words).size).toBe(7);
      expect(new Set(l.mine).size).toBe(WORD_MINE);
      expect(completedWords(l.words, l.mine)).toHaveLength(level);
    }
  });

  it('多区域: 3 winning numbers, 10 of mine, no number repeated; bonus cells only win on 「奖」', () => {
    const rng = seeded(37);
    for (let i = 0; i < 3000; i++) {
      const level = i % 8;
      const l = generateLayout('combo', level, rng);
      if (l.kind !== 'combo') throw new Error();
      expect(new Set(l.main.winning).size).toBe(3);
      expect(l.main.mine).toHaveLength(10);
      const nums = l.main.mine.filter((m) => m.n > 0).map((m) => m.n);
      expect(new Set(nums).size).toBe(nums.length);
      l.bonus.cells.forEach((c) => expect(c.win === (c.c === 0)).toBe(true));
      if (level === 0) expect(l.main.mine.every((m) => m.n > 0)).toBe(true);
    }
  });

  it('对号码: each winning slot shows a different winning number', () => {
    const rng = seeded(38);
    for (let i = 0; i < 3000; i++) {
      const l = generateLayout('numbers', 1 + (i % 7), rng);
      if (l.kind !== 'numbers') throw new Error();
      const n = l.mine.map((m) => m.n);
      expect(new Set(n).size).toBe(6);
    }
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
