/**
 * Outcome-first card generation: the prize level is decided first (see logic.ts), then a card face
 * is built that shows exactly that prize. Losing faces are drawn uniformly from all non-winning
 * arrangements — no extra "almost won" faces are manufactured (real tickets plant near-misses on
 * purpose; research ties them to a stronger urge to keep buying, so this game does not).
 *
 * Amounts on a face are stored in "units"; one unit = card price × prize multiplier, so a face
 * that pays 25 units pays 25× the price (before bonuses).
 *
 * Play styles follow real instant tickets (China's official list: 对号码, 三同, 卡通/符号, 比大小,
 * 数字相加, 九宫格…; US/UK: key number match, beat the dealer, slots, blackjack, bingo, crossword,
 * extended play with a bonus game).
 */
import { PRIZE_MULTS, type Mechanic } from './config';
import { composition, pick, randInt, shuffle, weightedIndex, type Rng } from './rng';
import { lang } from '../i18n';

/** One "我的号码" slot: a number, or (n = 0) a multiplier symbol that wins its amount × x outright. */
export interface NumberSlot {
  n: number;
  units: number;
  x?: number;
}
export interface NumbersLayout {
  kind: 'numbers';
  winning: number[];
  mine: NumberSlot[];
}
/** s: 0 = 🧧 wins the amount, 1 = 🏮 wins 5× the amount, 2+ = decoy symbols (win nothing) */
export interface SymbolLayout {
  kind: 'symbol';
  cells: { s: number; units: number }[];
}
export interface BonusLayout {
  kind: 'bonus';
  /** 「奖」 (win) or a decoy character, each with an amount */
  cells: { win: boolean; units: number; c: number }[];
}

export type Layout =
  | { kind: 'match3'; cells: number[] } // prize-level symbol index (1..7) per cell
  | NumbersLayout
  | { kind: 'treasure'; boxes: number[] } // units, 0 = empty
  | { kind: 'multiplier'; amounts: number[]; mult: number } // units, 0 = empty
  | { kind: 'lines'; paws: boolean[]; prizes: number[] } // 9 cells, 8 line prizes (units)
  | { kind: 'beat'; rows: { them: number; me: number; units: number }[] }
  | SymbolLayout
  | { kind: 'slots'; rows: { reels: number[]; units: number }[] } // reel symbol 1..6
  | { kind: 'blackjack'; dealer: number; hands: { cards: number[]; suits: number[]; units: number }[] }
  | { kind: 'bingo'; board: number[]; calls: number[] } // 25 board cells (index 12 = 0, the free cell)
  | { kind: 'words'; words: string[]; mine: string[] }
  | { kind: 'combo'; main: NumbersLayout; bonus: BonusLayout };

export const LINES: number[][] = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8], // rows
  [0, 3, 6], [1, 4, 7], [2, 5, 8], // columns
  [0, 4, 8], [2, 4, 6], // diagonals
];

export const MULTIPLIER_CHOICES = [1, 2, 3, 5, 10];
/** 三连 filler weights by prize level (index 1 = cheapest symbol … 7 = 👑) */
export const MATCH3_FILL_WEIGHT = [0, 10, 8, 6, 4, 2.5, 1, 0.4];
const NUMBER_POOL_MAX = 36;
/** Amounts printed on spots that don't win: mostly small, like on real tickets (big amounts stay rare). */
const DECOY_WEIGHTS = [0, 6, 5, 4, 3, 1.5, 0.5];
const decoy = (rng: Rng): number => PRIZE_MULTS[weightedIndex(rng, DECOY_WEIGHTS)];

/* ---------------------------------------------------------------- shared rules */

/** 比大小 / 21点 point range */
export const BEAT_MAX = 20;
export const BEAT_ROWS = 5;
/** 幸运符号: 🧧 wins its amount, 🏮 wins 5× it */
export const SYMBOL_CELLS = 12;
export const LANTERN_X = 5;
/** 老虎机 */
export const SLOT_ROWS = 3;
export const SLOT_SYMBOLS = 6;
/** 21点: A counts 11 (or 1 if two aces), J/Q/K count 10; two cards making 21 pay ×3 */
export const BJ_HANDS = 4;
export const BJ_TRIPLE = 3;
/** 宾果 */
export const BINGO_CALLS = 18;
export const BINGO_FREE = 12;
/** 集字 */
export const WORD_COUNT = 7;
export const WORD_MINE = 15;
/** 福满乾坤 (多区域): 3 winning numbers, 10 of mine, 🐉 slots pay ×10; bonus game of 3 cells */
export const COMBO_WINNING = 3;
export const COMBO_MINE = 10;
export const COMBO_X = 10;
export const BONUS_CELLS = 3;
/** 附加玩法 characters: 「奖」 wins; the others are decoys (shown with t(): WIN, LUCK, JOY, GOLD, STAR) */
export const BONUS_CHARS = ['奖', '福', '喜', '财', '禄'];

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

/** Positions for `count` items among `size` slots, in random order. */
function slotsFor(rng: Rng, size: number, count: number): number[] {
  return shuffle(rng, Array.from({ length: size }, (_, i) => i)).slice(0, count);
}

/** Card value of a rank 1..13 (A..K) in 21点, before the two-ace rule. */
export const bjValue = (rank: number) => (rank === 1 ? 11 : Math.min(10, rank));
export function bjTotal(cards: number[]): number {
  let t = cards.reduce((a, r) => a + bjValue(r), 0);
  let aces = cards.filter((r) => r === 1).length;
  while (t > 21 && aces > 0) {
    t -= 10;
    aces--;
  }
  return t;
}
export const isBlackjack = (cards: number[]) => cards.length === 2 && bjTotal(cards) === 21;

/* ---------------------------------------------------------------- bingo */

/** Patterns, by prize level 1..7 (only the highest completed one pays, like real bingo tickets). */
export const BINGO_PATTERNS: { level: number; name: string; shapes: number[][] }[] = (() => {
  const rows = [0, 1, 2, 3, 4].map((r) => [0, 1, 2, 3, 4].map((c) => r * 5 + c));
  const cols = [0, 1, 2, 3, 4].map((c) => [0, 1, 2, 3, 4].map((r) => r * 5 + c));
  const d1 = [0, 6, 12, 18, 24];
  const d2 = [4, 8, 12, 16, 20];
  const frame = [...new Set([...rows[0], ...rows[4], ...cols[0], ...cols[4]])];
  return [
    { level: 1, name: '横线', shapes: rows },
    { level: 2, name: '竖线', shapes: cols },
    { level: 3, name: '斜线', shapes: [d1, d2] },
    { level: 4, name: '四角', shapes: [[0, 4, 20, 24]] },
    { level: 5, name: '十字', shapes: [[...new Set([...rows[2], ...cols[2]])]] },
    { level: 6, name: 'X 形', shapes: [[...new Set([...d1, ...d2])]] },
    { level: 7, name: '外框', shapes: [frame] },
  ];
})();

export function bingoMarked(board: number[], calls: number[]): boolean[] {
  const called = new Set(calls);
  return board.map((n, i) => i === BINGO_FREE || called.has(n));
}

/** Highest completed pattern level (0 = none) and its cells. */
export function bingoResult(board: number[], calls: number[]): { level: number; cells: number[] } {
  const marked = bingoMarked(board, calls);
  for (let p = BINGO_PATTERNS.length - 1; p >= 0; p--) {
    const shape = BINGO_PATTERNS[p].shapes.find((s) => s.every((i) => marked[i]));
    if (shape) return { level: BINGO_PATTERNS[p].level, cells: shape };
  }
  return { level: 0, cells: [] };
}

function bingoBoard(rng: Rng): number[] {
  const cols = [0, 1, 2, 3, 4].map((c) => shuffle(rng, Array.from({ length: 15 }, (_, i) => c * 15 + i + 1)).slice(0, 5));
  const board: number[] = [];
  for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) board.push(r * 5 + c === BINGO_FREE ? 0 : cols[c][r]);
  return board;
}

function generateBingo(level: number, rng: Rng): Layout {
  const board = bingoBoard(rng);
  const all = Array.from({ length: 75 }, (_, i) => i + 1);
  const required = level > 0 ? pick(rng, BINGO_PATTERNS[level - 1].shapes).filter((i) => i !== BINGO_FREE).map((i) => board[i]) : [];
  const rest = all.filter((n) => !required.includes(n));
  for (let attempt = 0; attempt < 400; attempt++) {
    const calls = shuffle(rng, [...required, ...shuffle(rng, rest).slice(0, BINGO_CALLS - required.length)]);
    if (bingoResult(board, calls).level === level) return { kind: 'bingo', board, calls };
  }
  // fallback (practically never reached): filler that marks nothing on this board
  const off = shuffle(rng, all.filter((n) => !board.includes(n)));
  return { kind: 'bingo', board, calls: shuffle(rng, [...required, ...off.slice(0, BINGO_CALLS - required.length)]) };
}

/* ---------------------------------------------------------------- 集字 */

/** Two-character auspicious words; a word counts once all its characters are among 「我的字」. */
export const WORD_BANK = [
  '招财', '进宝', '发财', '吉祥', '如意', '平安', '福气', '好运', '开心', '快乐', '团圆', '富贵',
  '长寿', '健康', '顺利', '美满', '欢喜', '丰收', '鸿运', '兴旺', '满堂', '万福', '大吉', '大利',
  '喜庆', '安康', '和睦', '幸福', '甜蜜', '小鱼', '猫粮', '毛球', '暖阳', '花开', '春风', '月圆',
];
const WORD_DECOYS = '喵爪尾须铃星云雪竹梅松山水灯糖茶果叶'.split('');

/**
 * The English card (same rules): three-letter words in capitals; a word counts once all its letters
 * are among "my letters", which come from the whole alphabet (every letter in none of the card's
 * words is a decoy). The words share letters a lot (most have one of five vowels), so nearly every
 * draw of 7 fits in 15 letters; the few that don't are drawn again (see wordsFit).
 */
export const WORD_BANK_EN = [
  'CAT', 'NAP', 'LAP', 'PET', 'PAL', 'MAT', 'RUG', 'BED', 'CUP', 'MUG', 'TEA', 'PIE',
  'BUN', 'SUN', 'PAD', 'HUG', 'GEM', 'BUD', 'SIP', 'JOY', 'PAW', 'MEW', 'BOW', 'OWL',
  'DEW', 'TOY', 'FUN', 'FUR', 'FIN', 'FIG', 'MAP', 'CAP', 'OAT', 'NUT', 'KIT', 'HAT',
];
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

export function completedWords(words: string[], mine: string[]): number[] {
  const have = new Set(mine);
  return words.map((w, i) => ([...w].every((ch) => have.has(ch)) ? i : -1)).filter((i) => i >= 0);
}

/**
 * Whether these words can show every result 0..7: for each count, some that many words fit in
 * 「我的字」 together without completing any of the others. (The rest of 「我的字」 can then always be
 * filled without completing another word: each other word only has to miss one of its characters,
 * and there are plenty of decoys — 18 in Chinese, at least 11 letters of the alphabet in English.)
 * Every draw from the Chinese bank can; a few English draws can't (e.g. 7 words with 16 letters).
 */
export function wordsFit(words: string[]): boolean {
  // each word as a bit mask of its letters (7 words of up to 3 letters: at most 21 different ones)
  const bit = new Map<string, number>();
  const letter = (ch: string) => {
    if (!bit.has(ch)) bit.set(ch, bit.size);
    return 1 << bit.get(ch)!;
  };
  const masks = words.map((w) => [...w].reduce((m, ch) => m | letter(ch), 0));
  const ok = new Array<boolean>(words.length + 1).fill(false);
  for (let set = 0; set < 1 << words.length; set++) {
    let have = 0;
    let count = 0;
    masks.forEach((m, i) => {
      if (set & (1 << i)) {
        have |= m;
        count++;
      }
    });
    let letters = 0;
    for (let x = have; x; x &= x - 1) letters++;
    if (letters > WORD_MINE) continue;
    // none of the other words is complete with these letters
    if (masks.every((m, i) => (set & (1 << i)) !== 0 || (m & ~have) !== 0)) ok[count] = true;
  }
  return ok.every(Boolean);
}

function generateWords(level: number, rng: Rng): Layout {
  const en = lang() === 'en';
  const bank = en ? WORD_BANK_EN : WORD_BANK;
  const decoys = en ? ALPHABET : WORD_DECOYS;
  // rejection sampling: the chosen words' characters, then uniformly random others, kept only when
  // exactly `level` words are complete — so losing faces are uniform among all losing faces
  let words: string[] = [];
  let pool: string[] = [];
  for (let attempt = 0; attempt < 5000; attempt++) {
    if (attempt % 100 === 0) {
      // the words are drawn the same way whatever the result (the face prints them in the open)
      for (let draw = 0; draw < 100; draw++) {
        words = shuffle(rng, [...bank]).slice(0, WORD_COUNT);
        if (wordsFit(words)) break;
      }
      pool = [...new Set([...words.join(''), ...decoys])];
    }
    const need = [...new Set(slotsFor(rng, WORD_COUNT, level).flatMap((i) => [...words[i]]))];
    if (need.length > WORD_MINE) continue;
    const filler = shuffle(rng, pool.filter((ch) => !need.includes(ch))).slice(0, WORD_MINE - need.length);
    const mine = shuffle(rng, [...need, ...filler]);
    if (mine.length === WORD_MINE && completedWords(words, mine).length === level) return { kind: 'words', words, mine };
  }
  throw new Error('words: no face found'); // unreachable with the banks above (tested in both languages)
}

/* ---------------------------------------------------------------- amount-based faces */

/** 对号码, optionally with multiplier-symbol slots (n = 0) that win their amount × x outright. */
function generateNumbers(rng: Rng, total: number, winCount: number, mineCount: number, symbolX?: number): NumbersLayout {
  const all = shuffle(rng, Array.from({ length: NUMBER_POOL_MAX }, (_, i) => i + 1));
  const winning = all.slice(0, winCount).sort((a, b) => a - b);
  const others = all.slice(winCount, winCount + mineCount);
  const mine: NumberSlot[] = others.map((n) => ({ n, units: decoy(rng) }));
  if (total > 0) {
    // each winning slot shows a different winning number
    const parts = niceSplit(rng, total, Math.min(3, winCount));
    const nums = shuffle(rng, [...winning]);
    slotsFor(rng, mineCount, parts.length).forEach((slot, i) => {
      const p = parts[i];
      if (symbolX && p % symbolX === 0 && rng() < 0.4) mine[slot] = { n: 0, units: p / symbolX, x: symbolX };
      else mine[slot] = { n: nums[i], units: p };
    });
  }
  return { kind: 'numbers', winning, mine };
}

function generateSymbol(rng: Rng, total: number): SymbolLayout {
  const cells = Array.from({ length: SYMBOL_CELLS }, () => ({ s: randInt(rng, 2, 7), units: decoy(rng) }));
  if (total > 0) {
    const parts = niceSplit(rng, total, 3);
    slotsFor(rng, SYMBOL_CELLS, parts.length).forEach((slot, i) => {
      const p = parts[i];
      cells[slot] = p % LANTERN_X === 0 && rng() < 0.4 ? { s: 1, units: p / LANTERN_X } : { s: 0, units: p };
    });
  }
  return { kind: 'symbol', cells };
}

function generateBonus(rng: Rng, total: number): BonusLayout {
  const cells = Array.from({ length: BONUS_CELLS }, () => ({ win: false, units: decoy(rng), c: randInt(rng, 1, BONUS_CHARS.length - 1) }));
  if (total > 0) {
    const parts = niceSplit(rng, total, BONUS_CELLS);
    slotsFor(rng, BONUS_CELLS, parts.length).forEach((slot, i) => (cells[slot] = { win: true, units: parts[i], c: 0 }));
  }
  return { kind: 'bonus', cells };
}

/** Uniformly random pair (them, me) with me > them when `win`, else me ≤ them. */
function beatPair(rng: Rng, win: boolean): { them: number; me: number } {
  for (;;) {
    const them = randInt(rng, 1, BEAT_MAX);
    const me = randInt(rng, 1, BEAT_MAX);
    if (me > them === win) return { them, me };
  }
}

function slotRow(rng: Rng, win: boolean): number[] {
  if (win) {
    const s = randInt(rng, 1, SLOT_SYMBOLS);
    return [s, s, s];
  }
  for (;;) {
    const r = [randInt(rng, 1, SLOT_SYMBOLS), randInt(rng, 1, SLOT_SYMBOLS), randInt(rng, 1, SLOT_SYMBOLS)];
    if (!(r[0] === r[1] && r[1] === r[2])) return r;
  }
}

/** Two random cards (uniform over ranks) whose 21点 total beats the dealer or not, as asked. */
function bjHand(rng: Rng, dealer: number, outcome: 'lose' | 'win' | 'blackjack'): number[] {
  for (;;) {
    const cards = [randInt(rng, 1, 13), randInt(rng, 1, 13)];
    const t = bjTotal(cards);
    if (outcome === 'blackjack' ? isBlackjack(cards) : outcome === 'win' ? t > dealer && !isBlackjack(cards) : t <= dealer) return cards;
  }
}

/* ---------------------------------------------------------------- dispatch */

export function generateLayout(mechanic: Mechanic, level: number, rng: Rng): Layout {
  const m = PRIZE_MULTS[level];
  switch (mechanic) {
    case 'match3': {
      // filler symbols are drawn mostly from the cheap prizes (each at most twice): big-prize symbols
      // stay as rare on the face as their prizes are, so losing cards don't routinely flash a pair of 👑
      const fill = (count: number, exclude: number) => {
        const left = [0, 2, 2, 2, 2, 2, 2, 2];
        if (exclude) left[exclude] = 0;
        const out: number[] = [];
        while (out.length < count) {
          const s = weightedIndex(rng, left.map((n, i) => (n > 0 ? MATCH3_FILL_WEIGHT[i] : 0)));
          left[s]--;
          out.push(s);
        }
        return out;
      };
      if (level > 0) return { kind: 'match3', cells: shuffle(rng, [level, level, level, ...fill(6, level)]) };
      return { kind: 'match3', cells: shuffle(rng, fill(9, 0)) };
    }
    case 'numbers':
      return generateNumbers(rng, m, 2, 6);
    case 'treasure': {
      if (level === 0) return { kind: 'treasure', boxes: new Array(6).fill(0) };
      return { kind: 'treasure', boxes: placeInto(rng, 6, niceSplit(rng, m, 3)) };
    }
    case 'multiplier': {
      // like real tickets, a losing card never shows a multiplier above ×1
      if (level === 0) return { kind: 'multiplier', amounts: [0, 0, 0], mult: 1 };
      const valid = MULTIPLIER_CHOICES.filter((x) => m % x === 0);
      const mult = pick(rng, valid);
      return { kind: 'multiplier', amounts: placeInto(rng, 3, niceSplit(rng, m / mult, 3)), mult };
    }
    case 'lines': {
      const prizes = LINES.map(() => decoy(rng));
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
      if (level > 0) {
        prizes[0] = m;
        return { kind: 'lines', paws: [true, true, true, false, false, false, false, false, false], prizes };
      }
      return { kind: 'lines', paws: [true, false, true, false, false, false, false, true, false], prizes };
    }
    case 'beat': {
      const rows = Array.from({ length: BEAT_ROWS }, () => ({ ...beatPair(rng, false), units: decoy(rng) }));
      if (m > 0) {
        const parts = niceSplit(rng, m, 3);
        slotsFor(rng, BEAT_ROWS, parts.length).forEach((r, i) => (rows[r] = { ...beatPair(rng, true), units: parts[i] }));
      }
      return { kind: 'beat', rows };
    }
    case 'symbol':
      return generateSymbol(rng, m);
    case 'slots': {
      const rows = Array.from({ length: SLOT_ROWS }, () => ({ reels: slotRow(rng, false), units: decoy(rng) }));
      if (m > 0) {
        const parts = niceSplit(rng, m, SLOT_ROWS);
        slotsFor(rng, SLOT_ROWS, parts.length).forEach((r, i) => (rows[r] = { reels: slotRow(rng, true), units: parts[i] }));
      }
      return { kind: 'slots', rows };
    }
    case 'blackjack': {
      // dealer 16..19: a hand can always beat it without needing a 21
      const dealer = randInt(rng, 16, 19);
      const suits = () => [randInt(rng, 0, 3), randInt(rng, 0, 3)];
      const hands = Array.from({ length: BJ_HANDS }, () => ({ cards: bjHand(rng, dealer, 'lose'), suits: suits(), units: decoy(rng) }));
      if (m > 0) {
        const parts = niceSplit(rng, m, 3);
        slotsFor(rng, BJ_HANDS, parts.length).forEach((h, i) => {
          const p = parts[i];
          hands[h] =
            p % BJ_TRIPLE === 0 && rng() < 0.5
              ? { cards: bjHand(rng, dealer, 'blackjack'), suits: suits(), units: p / BJ_TRIPLE }
              : { cards: bjHand(rng, dealer, 'win'), suits: suits(), units: p };
        });
      }
      return { kind: 'blackjack', dealer, hands };
    }
    case 'bingo':
      return generateBingo(level, rng);
    case 'words':
      return generateWords(level, rng);
    case 'combo': {
      // 主玩法 and 附加玩法 are won independently (兼中兼得): the prize is split between them
      let main = 0;
      let bonus = 0;
      if (m > 0) {
        for (const p of niceSplit(rng, m, 2)) {
          if (rng() < 0.35) bonus += p;
          else main += p;
        }
      }
      return { kind: 'combo', main: generateNumbers(rng, main, COMBO_WINNING, COMBO_MINE, COMBO_X), bonus: generateBonus(rng, bonus) };
    }
  }
}

/* ---------------------------------------------------------------- judging */

function numbersPay(l: NumbersLayout): number {
  return l.mine.reduce((a, x) => a + (x.n === 0 ? x.units * (x.x ?? 1) : l.winning.includes(x.n) ? x.units : 0), 0);
}
const numberWins = (l: NumbersLayout) => l.mine.map((x, i) => (x.n === 0 || l.winning.includes(x.n) ? i : -1)).filter((i) => i >= 0);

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
      return numbersPay(layout);
    case 'treasure':
      return layout.boxes.reduce((a, b) => a + b, 0);
    case 'multiplier':
      return layout.amounts.reduce((a, b) => a + b, 0) * layout.mult;
    case 'lines':
      return LINES.reduce((a, line, i) => a + (line.every((c) => layout.paws[c]) ? layout.prizes[i] : 0), 0);
    case 'beat':
      return layout.rows.reduce((a, r) => a + (r.me > r.them ? r.units : 0), 0);
    case 'symbol':
      return layout.cells.reduce((a, c) => a + (c.s === 0 ? c.units : c.s === 1 ? c.units * LANTERN_X : 0), 0);
    case 'slots':
      return layout.rows.reduce((a, r) => a + (r.reels.every((s) => s === r.reels[0]) ? r.units : 0), 0);
    case 'blackjack':
      return layout.hands.reduce((a, h) => a + (bjTotal(h.cards) > layout.dealer ? h.units * (isBlackjack(h.cards) ? BJ_TRIPLE : 1) : 0), 0);
    case 'bingo':
      return PRIZE_MULTS[bingoResult(layout.board, layout.calls).level];
    case 'words':
      return PRIZE_MULTS[completedWords(layout.words, layout.mine).length];
    case 'combo':
      return numbersPay(layout.main) + layout.bonus.cells.reduce((a, c) => a + (c.win ? c.units : 0), 0);
  }
}

/** Which cells/slots to highlight after reveal (indices meaningful per layout kind). */
export function winningCells(layout: Layout): number[] {
  const idx = <T,>(arr: T[], f: (x: T) => boolean) => arr.map((x, i) => (f(x) ? i : -1)).filter((i) => i >= 0);
  switch (layout.kind) {
    case 'match3': {
      const counts = new Map<number, number>();
      layout.cells.forEach((s) => counts.set(s, (counts.get(s) ?? 0) + 1));
      return idx(layout.cells, (s) => (counts.get(s) ?? 0) >= 3);
    }
    case 'numbers':
      return numberWins(layout);
    case 'treasure':
      return idx(layout.boxes, (b) => b > 0);
    case 'multiplier':
      return idx(layout.amounts, (b) => b > 0);
    case 'lines': {
      const cells = new Set<number>();
      LINES.forEach((line) => {
        if (line.every((c) => layout.paws[c])) line.forEach((c) => cells.add(c));
      });
      return [...cells];
    }
    case 'beat':
      return idx(layout.rows, (r) => r.me > r.them);
    case 'symbol':
      return idx(layout.cells, (c) => c.s <= 1);
    case 'slots':
      return idx(layout.rows, (r) => r.reels.every((s) => s === r.reels[0]));
    case 'blackjack':
      return idx(layout.hands, (h) => bjTotal(h.cards) > layout.dealer);
    case 'bingo':
      return bingoResult(layout.board, layout.calls).cells;
    case 'words':
      return completedWords(layout.words, layout.mine);
    case 'combo':
      // main-game slots first, then bonus cells offset by the main slot count
      return [...numberWins(layout.main), ...idx(layout.bonus.cells, (c) => c.win).map((i) => i + layout.main.mine.length)];
  }
}

export function winningLines(layout: Layout): number[] {
  if (layout.kind !== 'lines') return [];
  return LINES.map((line, i) => (line.every((c) => layout.paws[c]) ? i : -1)).filter((i) => i >= 0);
}

/** "N 次中奖机会", as printed on real tickets: how many separate ways this card can win. */
export function chancesToWin(mechanic: Mechanic): number {
  switch (mechanic) {
    case 'match3':
      return 1; // one 3×3 game: three alike wins
    case 'numbers':
      return 6;
    case 'treasure':
      return 6;
    case 'multiplier':
      return 3;
    case 'lines':
      return 8;
    case 'beat':
      return BEAT_ROWS;
    case 'symbol':
      return SYMBOL_CELLS;
    case 'slots':
      return SLOT_ROWS;
    case 'blackjack':
      return BJ_HANDS;
    case 'bingo':
      return 1; // only the highest pattern pays
    case 'words':
      return 1; // one prize, by how many words are made
    case 'combo':
      return COMBO_MINE + BONUS_CELLS;
  }
}

/**
 * Wins the player can already see: what the zones scratched open so far prove (a matching number
 * whose winning number is also open, three alike, a full line…). Nothing still under the foil is
 * used, so this never gives away more than the ticket shows.
 *
 * `opened` holds the zone keys printed on the face (see Faces.tsx): match3/symbol `s#`, numbers
 * `n#` (winning) and `m#` (mine), treasure `t#`, multiplier `a#`, lines `p#`, beat `h#` (theirs) and
 * `m#`, slots `r#-#`, blackjack `d` and `k#-#`, bingo `c#`, words `w#`, the combo's bonus `b#`.
 * `cells` uses the indices of winningCells (words: completed word indices); `lines` the lines of a
 * 连线 card.
 */
export function provenWins(layout: Layout, opened: ReadonlySet<string>): { cells: number[]; lines: number[] } {
  const has = (k: string) => opened.has(k);
  const nums = (l: NumbersLayout, offset = 0) =>
    numberWins(l)
      .filter((i) => has(`m${i}`) && (l.mine[i].n === 0 || l.winning.some((w, j) => w === l.mine[i].n && has(`n${j}`))))
      .map((i) => i + offset);
  switch (layout.kind) {
    case 'match3': {
      const seen = new Map<number, number[]>();
      layout.cells.forEach((s, i) => {
        if (has(`s${i}`)) seen.set(s, [...(seen.get(s) ?? []), i]);
      });
      return { cells: [...seen.values()].filter((c) => c.length >= 3).flat(), lines: [] };
    }
    case 'numbers':
      return { cells: nums(layout), lines: [] };
    case 'treasure':
      return { cells: winningCells(layout).filter((i) => has(`t${i}`)), lines: [] };
    case 'multiplier':
      return { cells: winningCells(layout).filter((i) => has(`a${i}`)), lines: [] };
    case 'lines': {
      const lines = winningLines(layout).filter((li) => LINES[li].every((c) => has(`p${c}`)));
      return { cells: [...new Set(lines.flatMap((li) => LINES[li]))], lines };
    }
    case 'beat':
      return { cells: winningCells(layout).filter((i) => has(`h${i}`) && has(`m${i}`)), lines: [] };
    case 'symbol':
      return { cells: winningCells(layout).filter((i) => has(`s${i}`)), lines: [] };
    case 'slots':
      return { cells: winningCells(layout).filter((i) => layout.rows[i].reels.every((_, j) => has(`r${i}-${j}`))), lines: [] };
    case 'blackjack':
      return { cells: has('d') ? winningCells(layout).filter((i) => layout.hands[i].cards.every((_, j) => has(`k${i}-${j}`))) : [], lines: [] };
    case 'bingo': {
      const seen = layout.calls.filter((_, i) => has(`c${i}`));
      return { cells: bingoResult(layout.board, seen).cells, lines: [] };
    }
    case 'words':
      return { cells: completedWords(layout.words, layout.mine.filter((_, i) => has(`w${i}`))), lines: [] };
    case 'combo': {
      const bonus = layout.bonus.cells.map((c, i) => (c.win && has(`b${i}`) ? i + layout.main.mine.length : -1)).filter((i) => i >= 0);
      return { cells: [...nums(layout.main), ...bonus], lines: [] };
    }
  }
}
