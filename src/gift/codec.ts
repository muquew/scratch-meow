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

/** Short check value of a card's content: a link damaged in transit decodes to a mismatch, not to altered text. */
function checksum(json: string): string {
  let h = 2166136261;
  for (let i = 0; i < json.length; i++) h = Math.imul(h ^ json.charCodeAt(i), 16777619);
  return ((h >>> 0) % 36 ** 4).toString(36).padStart(4, '0');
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
  // the check value goes first: damage further along the link can't swallow it into a text field
  const body = JSON.stringify(slim);
  return LZString.compressToEncodedURIComponent(`{"k":"${checksum(body)}",${body.slice(1)}`);
}

export function decodeGift(code: string): GiftPayload | null {
  try {
    const json = LZString.decompressFromEncodedURIComponent(code.trim());
    if (!json) return null;
    const raw = JSON.parse(json) as Record<string, unknown>;
    // links made before the check value existed have none; any link that has one must match it
    if (raw && typeof raw === 'object' && 'k' in raw) {
      const { k, ...rest } = raw;
      if (k !== checksum(JSON.stringify(rest))) return null;
    }
    return sanitizePayload(raw);
  } catch {
    return null;
  }
}

/**
 * The card's own code when `code` is that code with something stuck on the end (a word typed after
 * the link, the next line of a message): the decoder stops at the card's end and ignores the rest,
 * so both would open the same card — but the code is also the card's identity (its draw, a 三选一
 * choice, the received list), so it is always cut back to the exact code the sender's app made.
 */
function canonicalCode(code: string): string {
  try {
    const json = LZString.decompressFromEncodedURIComponent(code);
    if (!json) return code;
    const canon = LZString.compressToEncodedURIComponent(json);
    return code.startsWith(canon) ? canon : code;
  } catch {
    return code;
  }
}

/** Accepts a full link, a "#/g/…" fragment, a guaguamiao:// link, a share message containing one, or a bare code. */
export function extractGiftCode(input: string): string | null {
  const text = input.trim();
  if (!text) return null;
  const m = text.match(/(?:#\/g\/|guaguamiao:\/\/g\/|[?&]g=)([A-Za-z0-9+\-_$]+)/);
  if (m) {
    // a chat app may have broken the link across lines: try it joined up first
    const joined = text.slice(text.indexOf(m[0])).match(/^(?:#\/g\/|guaguamiao:\/\/g\/|[?&]g=)([A-Za-z0-9+\-_$\s]+)/);
    const whole = joined?.[1].replace(/\s+/g, '');
    if (whole && whole !== m[1] && decodeGift(whole)) return canonicalCode(whole);
    return canonicalCode(m[1]);
  }
  const bare = text.match(/[A-Za-z0-9+\-_$]{12,}/);
  return bare ? canonicalCode(bare[0]) : null;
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
