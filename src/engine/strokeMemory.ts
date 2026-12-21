/**
 * Strokes on a card that isn't finished yet, kept per card: switching tabs, a reload or the app being
 * closed brings the card back exactly as far as it was scratched, instead of under a fresh foil.
 * Kept in memory and in localStorage (best effort: if storage is unavailable, tab switches still work).
 */
import { SEG } from './scratch';

const KEY = 'guaguamiao.strokes';
/** stored format: strokes of SEG numbers each */
const FORMAT = 2;
/** a few cards (the one in play and cards swapped back into the tray) */
const KEPT = 4;
/** coordinates are 0..1 of the card: stored as whole numbers of this many steps */
const STEPS = 4000;
/** beyond this many numbers a card's strokes stay in memory only */
const MAX_STORED = 40_000;

interface Entry {
  k: string;
  s: number[];
}

let cache: Entry[] | null = null;

function readAll(): Entry[] {
  if (cache) return cache;
  cache = [];
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
    if (Array.isArray(raw)) {
      for (const e of raw) {
        // (entries from before strokes carried their brush size have no version: they are dropped)
        if (e && e.v === FORMAT && typeof e.k === 'string' && Array.isArray(e.s) && e.s.length % SEG === 0 && e.s.every((n: unknown) => Number.isFinite(n))) {
          cache.push({ k: e.k, s: (e.s as number[]).map((n) => n / STEPS) });
        }
      }
    }
  } catch {
    /* unreadable: start empty */
  }
  return cache;
}

function writeAll() {
  try {
    const out = (cache ?? []).filter((e) => e.s.length <= MAX_STORED).map((e) => ({ v: FORMAT, k: e.k, s: e.s.map((n) => Math.round(n * STEPS)) }));
    if (out.length) localStorage.setItem(KEY, JSON.stringify(out));
    else localStorage.removeItem(KEY);
  } catch {
    /* storage full or blocked: memory still has them */
  }
}

export function loadStrokes(key: string): number[] | null {
  const e = readAll().find((x) => x.k === key);
  return e && e.s.length ? e.s.slice() : null;
}

export function saveStrokes(key: string, segments: readonly number[]) {
  if (!segments.length) return;
  const all = readAll().filter((x) => x.k !== key);
  all.unshift({ k: key, s: segments.slice() });
  cache = all.slice(0, KEPT);
  writeAll();
}

export function forgetStrokes(key: string) {
  const all = readAll();
  if (!all.some((x) => x.k === key)) return;
  cache = all.filter((x) => x.k !== key);
  writeAll();
}
