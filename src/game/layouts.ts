/**
 * Outcome-first card generation: the prize level is decided first (see odds.ts),
 * then a card face is built that shows exactly that prize. Losing faces are drawn
 * uniformly from all non-winning arrangements — no extra "almost won" faces are
 * manufactured.
 *
 * Amounts on a face are stored in "units"; one unit = card price × prize multiplier,
 * so a face that pays 25 units pays 25× the price (before bonuses).
 */
import { PRIZE_MULTS, type Mechanic } from './config';
import { composition, pick, randInt, shuffle, type Rng } from './rng';

export type Layout =
  | { kind: 'match3'; cells: number[] } // prize-level symbol index (1..7) per cell
  | { kind: 'numbers'; winning: number[]; mine: { n: number; units: number }[] }
  | { kind: 'treasure'; boxes: number[] } // units, 0 = empty
  | { kind: 'multiplier'; amounts: number[]; mult: number } // units, 0 = empty
  | { kind: 'lines'; paws: boolean[]; prizes: number[] }; // 9 cells, 8 line prizes (units)

export const LINES: number[][] = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8], // rows
  [0, 3, 6], [1, 4, 7], [2, 5, 8], // columns
  [0, 4, 8], [2, 4, 6], // diagonals
];

export const MULTIPLIER_CHOICES = [1, 2, 3, 5, 10];
const DECOY_LEVELS = [1, 2, 3, 4, 5, 6];
const NUMBER_POOL_MAX = 36;

/** Split an amount into 1..maxParts "nice" parts (multiples of a round step when possible). */
export function niceSplit(rng: Rng, total: number, maxParts: number): number[] {
  let step = 1;
  if (total % 10 === 0 && total / 10 >= 2) step = total / 10;
  else if (total % 5 === 0 && total / 5 >= 2) step = total / 5;
  const n = total / step;
  const k = randInt(rng, 1, Math.min(maxParts, n));
  return composition(rng, n, k).map((p) => p * step);
}

function placeInto(rng: Rng, size: number, values: number[]): number[] {
  const slots = shuffle(rng, Array.from({ length: size }, (_, i) => i)).slice(0, values.length);
  const out = new Array<number>(size).fill(0);
  values.forEach((v, i) => (out[slots[i]] = v));
  return out;
}

export function generateLayout(mechanic: Mechanic, level: number, rng: Rng): Layout {
  const m = PRIZE_MULTS[level];
  switch (mechanic) {
    case 'match3': {
      if (level > 0) {
        const pool: number[] = [];
        for (let s = 1; s <= 7; s++) if (s !== level) pool.push(s, s);
        const rest = shuffle(rng, pool).slice(0, 6);
        return { kind: 'match3', cells: shuffle(rng, [level, level, level, ...rest]) };
      }
      const pool: number[] = [];
      for (let s = 1; s <= 7; s++) pool.push(s, s);
      return { kind: 'match3', cells: shuffle(rng, pool).slice(0, 9) };
    }
    case 'numbers': {
      const all = shuffle(rng, Array.from({ length: NUMBER_POOL_MAX }, (_, i) => i + 1));
      const winning = all.slice(0, 2).sort((a, b) => a - b);
      const others = all.slice(2, 8);
      const mine = others.map((n) => ({ n, units: PRIZE_MULTS[pick(rng, DECOY_LEVELS)] }));
      if (level > 0) {
        const i = randInt(rng, 0, mine.length - 1);
        mine[i] = { n: pick(rng, winning), units: m };
      }
      return { kind: 'numbers', winning, mine };
    }
    case 'treasure': {
      if (level === 0) return { kind: 'treasure', boxes: new Array(6).fill(0) };
      return { kind: 'treasure', boxes: placeInto(rng, 6, niceSplit(rng, m, 3)) };
    }
    case 'multiplier': {
      if (level === 0) return { kind: 'multiplier', amounts: [0, 0, 0], mult: pick(rng, MULTIPLIER_CHOICES) };
      const valid = MULTIPLIER_CHOICES.filter((x) => m % x === 0);
      const mult = pick(rng, valid);
      return { kind: 'multiplier', amounts: placeInto(rng, 3, niceSplit(rng, m / mult, 3)), mult };
    }
    case 'lines': {
      const prizes = LINES.map(() => PRIZE_MULTS[pick(rng, DECOY_LEVELS)]);
      for (let attempt = 0; attempt < 200; attempt++) {
        const paws = new Array<boolean>(9).fill(false);
        let winLine = -1;
        if (level > 0) {
          winLine = randInt(rng, 0, LINES.length - 1);
          LINES[winLine].forEach((c) => (paws[c] = true));
          const free = shuffle(rng, [0, 1, 2, 3, 4, 5, 6, 7, 8].filter((c) => !paws[c]));
          free.slice(0, randInt(rng, 0, 2)).forEach((c) => (paws[c] = true));
        } else {
          const count = randInt(rng, 3, 5);
          shuffle(rng, [0, 1, 2, 3, 4, 5, 6, 7, 8]).slice(0, count).forEach((c) => (paws[c] = true));
        }
        const complete = LINES.map((line, i) => (line.every((c) => paws[c]) ? i : -1)).filter((i) => i >= 0);
        const ok = level > 0 ? complete.length === 1 && complete[0] === winLine : complete.length === 0;
        if (ok) {
          if (winLine >= 0) prizes[winLine] = m;
          return { kind: 'lines', paws, prizes };
        }
      }
      // Unreachable in practice (valid arrangements are common); keep a safe deterministic face.
      const paws = [true, false, true, false, false, false, false, true, false];
      if (level > 0) {
        prizes[0] = m;
        return { kind: 'lines', paws: [true, true, true, false, false, false, false, false, false], prizes };
      }
      return { kind: 'lines', paws, prizes };
    }
  }
}

/** Independent judge: how many units does this face pay? Used by tests and the UI's highlight logic. */
export function evaluateLayout(layout: Layout): number {
  switch (layout.kind) {
    case 'match3': {
      const counts = new Map<number, number>();
      layout.cells.forEach((s) => counts.set(s, (counts.get(s) ?? 0) + 1));
      let total = 0;
      counts.forEach((c, s) => {
        if (c >= 3) total += PRIZE_MULTS[s];
      });
      return total;
    }
    case 'numbers':
      return layout.mine.filter((x) => layout.winning.includes(x.n)).reduce((a, x) => a + x.units, 0);
    case 'treasure':
      return layout.boxes.reduce((a, b) => a + b, 0);
    case 'multiplier':
      return layout.amounts.reduce((a, b) => a + b, 0) * layout.mult;
    case 'lines':
      return LINES.reduce((a, line, i) => a + (line.every((c) => layout.paws[c]) ? layout.prizes[i] : 0), 0);
  }
}

/** Which cells/slots to highlight after reveal (indices meaningful per layout kind). */
export function winningCells(layout: Layout): number[] {
  switch (layout.kind) {
    case 'match3': {
      const counts = new Map<number, number>();
      layout.cells.forEach((s) => counts.set(s, (counts.get(s) ?? 0) + 1));
      return layout.cells.map((s, i) => ((counts.get(s) ?? 0) >= 3 ? i : -1)).filter((i) => i >= 0);
    }
    case 'numbers':
      return layout.mine.map((x, i) => (layout.winning.includes(x.n) ? i : -1)).filter((i) => i >= 0);
    case 'treasure':
      return layout.boxes.map((b, i) => (b > 0 ? i : -1)).filter((i) => i >= 0);
    case 'multiplier':
      return layout.amounts.map((b, i) => (b > 0 ? i : -1)).filter((i) => i >= 0);
    case 'lines': {
      const cells = new Set<number>();
      LINES.forEach((line) => {
        if (line.every((c) => layout.paws[c])) line.forEach((c) => cells.add(c));
      });
      return [...cells];
    }
  }
}

export function winningLines(layout: Layout): number[] {
  if (layout.kind !== 'lines') return [];
  return LINES.map((line, i) => (line.every((c) => layout.paws[c]) ? i : -1)).filter((i) => i >= 0);
}
