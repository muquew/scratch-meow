/**
 * Gift cards are self-contained: everything needed to show the card travels inside the
 * link (compressed), so no server is involved and links keep working forever.
 */
import LZString from 'lz-string';
import { GIFT_TEMPLATES, GIFT_THEMES, PICK_BOXES, type GiftTemplateId, type GiftThemeId } from './templates';

export interface GiftPayload {
  v: 1;
  /** template */
  t: GiftTemplateId;
  /** colour theme */
  th: GiftThemeId;
  /** recipient name */
  to?: string;
  /** sender name */
  fr?: string;
  /** text printed on the silver cover */
  c: string;
  /** big reveal line (fixed cards) */
  h?: string;
  /** smaller message under the headline */
  m?: string;
  /** emoji shown with the reveal */
  e?: string;
  /** random cards: one option is drawn each time the card is scratched · pick cards: the three boxes */
  o?: string[];
}

export interface GiftRecord {
  id: string;
  createdAt: number;
  code: string;
  payload: GiftPayload;
  openedAt?: number;
}

export const LIMITS = { name: 12, cover: 16, headline: 24, message: 120, emoji: 8, option: 16, options: 12 };

const clip = (s: unknown, n: number): string | undefined => {
  if (typeof s !== 'string') return undefined;
  const t = [...s.trim()].slice(0, n).join('');
  return t.length ? t : undefined;
};

/** Clean any payload (ours or from an untrusted link) into a safe, bounded shape. */
export function sanitizePayload(raw: unknown): GiftPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.v !== 1) return null;
  if (!GIFT_TEMPLATES.some((t) => t.id === r.t)) return null;
  const tpl = GIFT_TEMPLATES.find((t) => t.id === r.t)!;
  const th = GIFT_THEMES.some((t) => t.id === r.th) ? (r.th as GiftThemeId) : tpl.theme;
  const out: GiftPayload = {
    v: 1,
    t: tpl.id,
    th,
    to: clip(r.to, LIMITS.name),
    fr: clip(r.fr, LIMITS.name),
    c: clip(r.c, LIMITS.cover) ?? tpl.cover,
    h: clip(r.h, LIMITS.headline),
    m: clip(r.m, LIMITS.message),
    e: clip(r.e, LIMITS.emoji) ?? tpl.emoji,
  };
  if (tpl.mode === 'random') {
    const opts = Array.isArray(r.o) ? r.o.map((x) => clip(x, LIMITS.option)).filter((x): x is string => !!x) : [];
    if (opts.length < 2) return null;
    out.o = opts.slice(0, LIMITS.options);
  } else if (tpl.mode === 'pick') {
    const opts = Array.isArray(r.o) ? r.o.map((x) => clip(x, LIMITS.option)).filter((x): x is string => !!x) : [];
    if (opts.length < PICK_BOXES) return null;
    out.o = opts.slice(0, PICK_BOXES);
    delete out.h; // the boxes are the answer: a pick card has no headline
  } else if (!out.h) {
    return null;
  }
  // drop undefined keys so links stay short
  for (const k of Object.keys(out) as (keyof GiftPayload)[]) if (out[k] === undefined) delete out[k];
  return out;
}

/** Fields equal to the template's defaults are left out of the link (decode fills them back in). */
export function encodeGift(p: GiftPayload): string {
  const tpl = GIFT_TEMPLATES.find((t) => t.id === p.t);
  const slim: Partial<GiftPayload> = { ...p };
  if (tpl) {
    if (slim.th === tpl.theme) delete slim.th;
    if (slim.c === tpl.cover) delete slim.c;
    if (slim.e === tpl.emoji) delete slim.e;
  }
  return LZString.compressToEncodedURIComponent(JSON.stringify(slim));
}

export function decodeGift(code: string): GiftPayload | null {
  try {
    const json = LZString.decompressFromEncodedURIComponent(code.trim());
    if (!json) return null;
    return sanitizePayload(JSON.parse(json));
  } catch {
    return null;
  }
}

/** Accepts a full link, a "#/g/…" fragment, a guaguamiao:// link, a share message containing one, or a bare code. */
export function extractGiftCode(input: string): string | null {
  const text = input.trim();
  if (!text) return null;
  const m = text.match(/(?:#\/g\/|guaguamiao:\/\/g\/|[?&]g=)([A-Za-z0-9+\-_$]+)/);
  if (m) return m[1];
  const bare = text.match(/[A-Za-z0-9+\-_$]{12,}/);
  return bare ? bare[0] : null;
}

export function giftLink(base: string, code: string): string {
  return `${base.replace(/#.*$/, '')}#/g/${code}`;
}

/** True when the web build runs inside another page's frame (e.g. a hosted preview). */
export function isFramed(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

/**
 * Public web address that shared links should point to. Null when there is no address a
 * recipient could open: inside the native shell (capacitor://localhost) or a framed preview,
 * unless VITE_PUBLIC_URL names where the web build is deployed.
 */
export function shareBase(isNative: boolean): string | null {
  const configured = (import.meta.env.VITE_PUBLIC_URL as string | undefined)?.trim();
  if (configured) return configured;
  if (isNative || isFramed()) return null;
  return location.origin + location.pathname;
}
