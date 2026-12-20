/** Save format, migration and validation. */
import LZString from 'lz-string';
import { TIERS, UPGRADES } from './config';
import { emptyStats, initialState, SAVE_VERSION, type GameState } from './state';
import type { NumberFormat } from './format';
import type { GiftRecord } from '../gift/codec';

export interface Settings {
  sound: boolean;
  haptics: boolean;
  reduceMotion: boolean;
  numberFormat: NumberFormat;
  /** accessibility: tap the card to reveal it instead of scratching */
  tapReveal: boolean;
  buyMode: 1 | 10 | 'max';
}

export const defaultSettings = (): Settings => ({
  sound: true,
  haptics: true,
  reduceMotion: typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches,
  numberFormat: 'cn',
  tapReveal: false,
  buyMode: 1,
});

export interface GiftBook {
  made: GiftRecord[];
  received: GiftRecord[];
}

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
    UPGRADES.map((u) => [u.id, isNum(g.upgrades?.[u.id]) ? Math.max(0, Math.floor(g.upgrades![u.id])) : 0]),
  ) as GameState['upgrades'];
  out.talents = g.talents && typeof g.talents === 'object' ? g.talents : {};
  out.achievements = g.achievements && typeof g.achievements === 'object' ? g.achievements : {};
  out.stats = { ...emptyStats(), ...(g.stats ?? {}) };
  out.hints = g.hints && typeof g.hints === 'object' ? g.hints : {};
  out.feed = Array.isArray(g.feed) ? g.feed.slice(0, 30) : [];
  out.pending = Array.isArray(g.pending) ? g.pending.filter((c) => c && isNum(c.tier) && c.layout) : [];
  out.current = g.current && g.current.layout && isNum(g.current.tier) ? g.current : null;
  if (out.manualTier < 1 || out.manualTier > TIERS.length || !out.tiers[out.manualTier - 1].unlocked) out.manualTier = 1;
  out.event = null; // never restore a half-expired envelope
  out.v = SAVE_VERSION;
  return out;
}

export function normalizeSave(raw: unknown, now: number): SaveFile {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<SaveFile>;
  return {
    v: SAVE_VERSION,
    savedAt: isNum(r.savedAt) ? r.savedAt : now,
    game: normalizeGame(r.game, now),
    settings: { ...defaultSettings(), ...(r.settings ?? {}) },
    gifts: {
      made: Array.isArray(r.gifts?.made) ? r.gifts!.made.slice(0, 50) : [],
      received: Array.isArray(r.gifts?.received) ? r.gifts!.received.slice(0, 50) : [],
    },
  };
}

export function serialize(save: SaveFile): string {
  return JSON.stringify(save);
}

export function parseSave(text: string, now: number): SaveFile {
  return normalizeSave(JSON.parse(text), now);
}

/** Shareable text form for export / import between devices. */
export function exportCode(save: SaveFile): string {
  return 'GGM1:' + LZString.compressToBase64(serialize(save));
}

export function importCode(code: string, now: number): SaveFile | null {
  const trimmed = code.trim();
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
