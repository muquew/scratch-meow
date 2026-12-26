/** Save format, migration and validation. */
import LZString from 'lz-string';
import { ACHIEVEMENTS, CHALLENGES, PRIZE_LEVELS, TALENTS, TIERS, UPGRADES, type ChallengeId } from './config';
import { upgradeLevelCap } from './economy';
import { emptyStats, initialState, SAVE_VERSION, type CardInstance, type FeedItem, type GameState } from './state';
import {
  BEAT_ROWS,
  BINGO_CALLS,
  BJ_HANDS,
  BONUS_CELLS,
  BONUS_CHARS,
  COMBO_MINE,
  COMBO_WINNING,
  SLOT_ROWS,
  SLOT_SYMBOLS,
  SYMBOL_CELLS,
  WORD_COUNT,
  WORD_MINE,
  type Layout,
} from './layouts';
import type { NumberFormat } from './format';
import { lang } from '../i18n';
import { sanitizePayload, seedFromCode, type GiftRecord } from '../gift/codec';

export interface Settings {
  sound: boolean;
  haptics: boolean;
  reduceMotion: boolean;
  numberFormat: NumberFormat;
  /** accessibility: tap the card to reveal it instead of scratching */
  tapReveal: boolean;
  buyMode: 1 | 10 | 'max';
  /** apps only, opt-in: a reminder when the offline earnings are full / the daily gift is ready */
  notify: boolean;
  /** minutes of continuous play before a gentle "take a break" note (0 = off) */
  breakReminder: 0 | 30 | 60;
}

export const defaultSettings = (): Settings => ({
  sound: true,
  haptics: true,
  reduceMotion: typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches,
  // 万/亿 for Chinese, K/M/B for English (a new player's first language; changeable in 设置)
  numberFormat: lang() === 'en' ? 'en' : 'cn',
  tapReveal: false,
  buyMode: 1,
  notify: false,
  // a gentle note after an hour of continuous play (can be turned off in 设置)
  breakReminder: 60,
});

export interface GiftBook {
  made: GiftRecord[];
  received: GiftRecord[];
  /** every card this device ever made (its link's seed): one that dropped off the list or was deleted
   *  is still recognised as the player's own when its link is opened here */
  mine: string[];
}

/** How many of the player's own cards are remembered (the list itself keeps 50). */
export const MINE_KEPT = 500;

export interface SaveFile {
  v: number;
  savedAt: number;
  game: GameState;
  settings: Settings;
  gifts: GiftBook;
}

export const SAVE_KEY = 'guaguamiao.save';
export const BACKUP_KEY = 'guaguamiao.save.broken';

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isInt = (x: unknown, lo: number, hi: number): x is number => Number.isInteger(x) && (x as number) >= lo && (x as number) <= hi;
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const numArr = (x: unknown, len: number, ok: (n: unknown) => boolean = isNum): x is number[] =>
  Array.isArray(x) && x.length === len && x.every(ok);

/** A card face must have exactly the shape its renderer expects. */
function validLayout(l: unknown): l is Layout {
  if (!isObj(l)) return false;
  switch (l.kind) {
    case 'match3':
      return numArr(l.cells, 9, (c) => isInt(c, 1, 7));
    case 'numbers':
      return validNumbers(l, 2, 6);
    case 'treasure':
      return numArr(l.boxes, 6, (b) => isNum(b) && (b as number) >= 0);
    case 'multiplier':
      return numArr(l.amounts, 3, (b) => isNum(b) && (b as number) >= 0) && isNum(l.mult) && l.mult >= 1;
    case 'lines':
      return Array.isArray(l.paws) && l.paws.length === 9 && l.paws.every((p) => typeof p === 'boolean') && numArr(l.prizes, 8);
    case 'beat':
      return objArr(l.rows, BEAT_ROWS, (r) => isInt(r.them, 1, 99) && isInt(r.me, 1, 99) && amount(r.units));
    case 'symbol':
      return objArr(l.cells, SYMBOL_CELLS, (c) => isInt(c.s, 0, 7) && amount(c.units));
    case 'slots':
      return objArr(l.rows, SLOT_ROWS, (r) => numArr(r.reels, 3, (x) => isInt(x, 1, SLOT_SYMBOLS)) && amount(r.units));
    case 'blackjack':
      return (
        isInt(l.dealer, 1, 21) &&
        objArr(l.hands, BJ_HANDS, (h) => numArr(h.cards, 2, (c) => isInt(c, 1, 13)) && numArr(h.suits, 2, (x) => isInt(x, 0, 3)) && amount(h.units))
      );
    case 'bingo':
      return numArr(l.board, 25, (n) => isInt(n, 0, 75)) && numArr(l.calls, BINGO_CALLS, (n) => isInt(n, 1, 75));
    case 'words':
      // two-character words (Chinese) or three-letter ones (English): a card keeps the face it was
      // printed with, whichever language the game is in now
      return strArr(l.words, WORD_COUNT, 2, 3) && strArr(l.mine, WORD_MINE, 1);
    case 'combo':
      return (
        isObj(l.main) &&
        validNumbers(l.main, COMBO_WINNING, COMBO_MINE) &&
        isObj(l.bonus) &&
        objArr(l.bonus.cells, BONUS_CELLS, (c) => typeof c.win === 'boolean' && isInt(c.c, 0, BONUS_CHARS.length - 1) && amount(c.units))
      );
    default:
      return false;
  }
}

const amount = (x: unknown) => isNum(x) && (x as number) >= 0;

function objArr(a: unknown, len: number, f: (o: Record<string, unknown>) => boolean): boolean {
  return Array.isArray(a) && a.length === len && a.every((o) => isObj(o) && f(o));
}

/** `len` strings of `chars` (up to `maxChars`) characters each. */
function strArr(a: unknown, len: number, chars: number, maxChars = chars): boolean {
  return Array.isArray(a) && a.length === len && a.every((x) => typeof x === 'string' && [...x].length >= chars && [...x].length <= maxChars);
}

function validNumbers(l: Record<string, unknown>, winCount: number, mineCount: number): boolean {
  return (
    numArr(l.winning, winCount, (n) => isInt(n, 1, 99)) &&
    objArr(l.mine, mineCount, (m) => isInt(m.n, 0, 99) && amount(m.units) && (m.n !== 0 || isInt(m.x, 2, 100)))
  );
}

const CARD_KINDS = ['normal', 'golden', 'daily', 'free'];

function validCard(c: unknown): c is CardInstance {
  return (
    isObj(c) &&
    typeof c.uid === 'string' &&
    isInt(c.tier, 1, TIERS.length) &&
    CARD_KINDS.includes(c.kind as string) &&
    isInt(c.level, 0, PRIZE_LEVELS - 1) &&
    isNum(c.units) &&
    isNum(c.unit) &&
    isNum(c.paid) &&
    typeof c.revealed === 'boolean' &&
    (c.printed === undefined || typeof c.printed === 'boolean') &&
    validLayout(c.layout) &&
    // the face must be the kind of card it says it is (a 宾果 face on a 三连 card can't be scored)
    (c.layout as Layout).kind === TIERS[(c.tier as number) - 1].mechanic
  );
}

function validFeed(f: unknown): f is FeedItem {
  return isObj(f) && isNum(f.id) && isNum(f.at) && isInt(f.tier, 1, TIERS.length) && isInt(f.level, 0, PRIZE_LEVELS - 1) && isNum(f.amount) && (f.by === 'cat' || f.by === 'hand');
}

function validGift(r: unknown): GiftRecord | null {
  if (!isObj(r) || typeof r.code !== 'string' || !r.code) return null;
  const payload = sanitizePayload(r.payload);
  if (!payload) return null;
  return {
    id: typeof r.id === 'string' && r.id ? r.id : r.code,
    code: r.code,
    createdAt: isNum(r.createdAt) ? r.createdAt : 0,
    openedAt: isNum(r.openedAt) ? r.openedAt : undefined,
    payload,
  };
}

/** Keep only well-formed gift records, one per id. */
function cleanGifts(list: unknown): GiftRecord[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: GiftRecord[] = [];
  for (const raw of list) {
    const g = validGift(raw);
    if (g && !seen.has(g.id)) {
      seen.add(g.id);
      out.push(g);
    }
    if (out.length >= 50) break;
  }
  return out;
}

/**
 * Bring any older or partially broken save up to the current shape. Unknown/missing fields
 * fall back to defaults so a bad field never bricks a player's progress.
 */
export function normalizeGame(raw: unknown, now: number): GameState {
  const base = initialState(now);
  if (!raw || typeof raw !== 'object') return base;
  const g = raw as Partial<GameState>;
  const out: GameState = { ...base, ...g } as GameState;

  for (const k of ['coins', 'runEarned', 'fu', 'fuTotal', 'prestiges', 'manualTier', 'combo', 'lastRevealAt', 'frenzyUntil', 'eventNextAt', 'feedSeq', 'lastSeen', 'runStartedAt', 'createdAt'] as const) {
    if (!isNum(out[k])) (out as unknown as Record<string, number>)[k] = base[k] as number;
  }
  out.coins = Math.max(0, out.coins);
  out.tiers = TIERS.map((_, i) => {
    const t = Array.isArray(g.tiers) ? g.tiers[i] : undefined;
    return {
      unlocked: i === 0 ? true : !!t?.unlocked,
      cats: isNum(t?.cats) ? Math.max(0, Math.floor(t!.cats)) : 0,
      acc: isNum(t?.acc) ? t!.acc : 0,
      found: isNum(t?.found) ? t!.found : 0,
    };
  });
  out.upgrades = Object.fromEntries(
    UPGRADES.map((u) => {
      const cap = upgradeLevelCap(u);
      const v = g.upgrades?.[u.id];
      return [u.id, isNum(v) ? Math.min(cap, Math.max(0, Math.floor(v))) : 0];
    }),
  ) as GameState['upgrades'];
  out.fu = Math.max(0, Math.floor(out.fu));
  out.fuTotal = Math.max(out.fu, Math.floor(out.fuTotal));
  out.talents = {};
  if (isObj(g.talents)) for (const t of TALENTS) if (g.talents[t.id] === true) out.talents[t.id] = true;
  out.achievements = {};
  if (isObj(g.achievements)) for (const a of ACHIEVEMENTS) if (isNum(g.achievements[a.id])) out.achievements[a.id] = g.achievements[a.id];
  const stats = emptyStats();
  if (isObj(g.stats)) for (const k of Object.keys(stats) as (keyof typeof stats)[]) if (isNum(g.stats[k])) stats[k] = Math.max(0, g.stats[k]);
  out.stats = stats;
  out.hints = {};
  if (isObj(g.hints)) for (const k of Object.keys(g.hints)) if (g.hints[k] === true) out.hints[k] = true;
  out.challengesDone = {};
  if (isObj(g.challengesDone)) for (const c of CHALLENGES) if (isNum(g.challengesDone[c.id])) out.challengesDone[c.id] = g.challengesDone[c.id];
  out.stats.challenges = Object.keys(out.challengesDone).length;
  out.challenge = CHALLENGES.some((c) => c.id === g.challenge) && !out.challengesDone[g.challenge as ChallengeId] ? (g.challenge as ChallengeId) : null;
  out.challengeStartedAt = isNum(g.challengeStartedAt) ? g.challengeStartedAt : 0;
  out.challengeElapsedMs = isNum(g.challengeElapsedMs) ? Math.max(0, g.challengeElapsedMs) : 0;
  out.challengeTarget = isNum(g.challengeTarget) ? Math.max(0, g.challengeTarget) : 0;
  out.feed = Array.isArray(g.feed) ? g.feed.filter(validFeed).slice(0, 30) : [];
  out.pending = Array.isArray(g.pending) ? g.pending.filter(validCard).slice(0, 50) : [];
  out.current = validCard(g.current) ? g.current : null;
  out.dailyKey = typeof g.dailyKey === 'string' ? g.dailyKey : '';
  if (out.manualTier < 1 || out.manualTier > TIERS.length || !out.tiers[out.manualTier - 1].unlocked) out.manualTier = 1;
  out.event = null; // never restore a half-expired envelope
  out.v = SAVE_VERSION;
  return out;
}

function normalizeSettings(raw: unknown): Settings {
  const d = defaultSettings();
  if (!isObj(raw)) return d;
  for (const k of ['sound', 'haptics', 'reduceMotion', 'tapReveal', 'notify'] as const) if (typeof raw[k] === 'boolean') d[k] = raw[k] as boolean;
  if (raw.breakReminder === 0 || raw.breakReminder === 30 || raw.breakReminder === 60) d.breakReminder = raw.breakReminder;
  if (raw.numberFormat === 'cn' || raw.numberFormat === 'en' || raw.numberFormat === 'sci') d.numberFormat = raw.numberFormat;
  // in English, 万/亿 only if the player picked it themselves (a save from Chinese play carries it along)
  if (d.numberFormat === 'cn' && lang() === 'en' && !numberFormatChosen()) d.numberFormat = 'en';
  if (raw.buyMode === 1 || raw.buyMode === 10 || raw.buyMode === 'max') d.buyMode = raw.buyMode;
  return d;
}

export function normalizeSave(raw: unknown, now: number): SaveFile {
  const r = (isObj(raw) ? raw : {}) as Partial<SaveFile>;
  const gifts = isObj(r.gifts) ? (r.gifts as Partial<GiftBook>) : {};
  return {
    v: SAVE_VERSION,
    savedAt: isNum(r.savedAt) ? r.savedAt : now,
    game: normalizeGame(r.game, now),
    settings: normalizeSettings(r.settings),
    gifts: (() => {
      const made = cleanGifts(gifts.made);
      const listed = Array.isArray(gifts.mine) ? gifts.mine.filter((x): x is string => typeof x === 'string' && /^\d{1,10}$/.test(x)) : [];
      const mine = [...new Set([...made.map((g) => String(seedFromCode(g.code))), ...listed])].slice(0, MINE_KEPT);
      return { made, received: cleanGifts(gifts.received), mine };
    })(),
  };
}

export function serialize(save: SaveFile): string {
  return JSON.stringify(save);
}

/** Throws on anything that isn't a save (the caller keeps the original text as a backup). */
export function parseSave(text: string, now: number): SaveFile {
  const raw = JSON.parse(text) as unknown;
  if (!isObj(raw) || !isObj(raw.game)) throw new Error('not a save');
  return normalizeSave(raw, now);
}

/** Shareable text form for export / import between devices. */
export function exportCode(save: SaveFile): string {
  return 'GGM1:' + LZString.compressToBase64(serialize(save));
}

/** Set when the player picks a number style in Settings: their pick then wins over the language. */
export const NF_CHOSEN_KEY = 'guaguamiao.numberFormatChosen';
export function numberFormatChosen(): boolean {
  try {
    return !!localStorage.getItem(NF_CHOSEN_KEY);
  } catch {
    return false;
  }
}

export function importCode(code: string, now: number): SaveFile | null {
  // chat apps and notes wrap long text: line breaks and spaces inside the code don't belong to it
  const trimmed = code.replace(/\s+/g, '');
  if (!trimmed.startsWith('GGM1:')) return null;
  try {
    const json = LZString.decompressFromBase64(trimmed.slice(5));
    if (!json) return null;
    const parsed = JSON.parse(json);
    if (!parsed || typeof parsed !== 'object' || !parsed.game) return null;
    return normalizeSave(parsed, now);
  } catch {
    return null;
  }
}
