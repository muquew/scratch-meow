/**
 * Gift cards are self-contained: everything needed to show the card travels inside the
 * link (compressed), so no server is involved and links keep working forever.
 */
import LZString from 'lz-string';
import { lang } from '../i18n';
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

/* Lengths count what a person sees as one character (👨‍👩‍👧‍👦 is one, not seven): "12 字内" holds 12
   emoji too, and a limit never cuts an emoji in half. */
const segmenter =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new (Intl as unknown as { Segmenter: new (l?: string, o?: object) => { segment(s: string): Iterable<{ segment: string }> } }).Segmenter(undefined, { granularity: 'grapheme' }) : null;

/** The longest a single character may be, in UTF-16 units: a family emoji with skin tones is 19.
 *  Anything longer (a letter under thousands of stacked accents) is cut back to its first code point,
 *  so "12 characters" can never mean megabytes. */
const MAX_CLUSTER = 24;

/** The characters of a text as a person counts them. */
export function graphemes(s: string): string[] {
  const all = segmenter ? Array.from(segmenter.segment(s), (x) => x.segment) : [...s];
  return all.map((g) => (g.length > MAX_CLUSTER ? String.fromCodePoint(g.codePointAt(0)!) : g));
}

/**
 * The limits are counted in Chinese characters. A narrow character (a Latin letter, digit, space or
 * ASCII punctuation) takes about half the room on the card, so it counts ½: an English card gets
 * about twice as many letters, and a Chinese one exactly what it always had.
 */
function isNarrow(g: string): boolean {
  return [...g].every((c) => c.codePointAt(0)! < 0x2e80) && !/\p{Extended_Pictographic}/u.test(g);
}

/** How much of a limit a text takes (see isNarrow). */
export function textUnits(s: string): number {
  return graphemes(s).reduce((n, g) => n + (isNarrow(g) ? 0.5 : 1), 0);
}

/** The start of a text that fits in `n` (counted as textUnits counts; characters are never split). */
export function clipText(s: string, n: number): string {
  let used = 0;
  let t = '';
  for (const g of graphemes(s)) {
    used += isNarrow(g) ? 0.5 : 1;
    if (used > n) break;
    t += g;
  }
  return t.length === s.length ? s : t;
}

/** A message stays a message: at most this many lines, and never more than one blank line in a row
 *  (a column of empty lines would make the card several screens tall). */
export const MAX_MESSAGE_LINES = 6;
export function tidyLines(s: string): string {
  const lines = s.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').split('\n');
  return lines.length > MAX_MESSAGE_LINES ? `${lines.slice(0, MAX_MESSAGE_LINES).join('\n')} ${lines.slice(MAX_MESSAGE_LINES).join(' ')}` : lines.join('\n');
}

const clip = (s: unknown, n: number): string | undefined => {
  if (typeof s !== 'string') return undefined;
  const t = clipText(s.trim(), n);
  return t.length ? t : undefined;
};

/** Seed for a sent card: fixed by its link, so everyone who opens it (sender too) gets the same draw. */
export function seedFromCode(code: string): number {
  let h = 2166136261;
  for (let i = 0; i < code.length; i++) h = Math.imul(h ^ code.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Clean any payload (ours or from an untrusted link) into a safe, bounded shape. */
/**
 * Lottery names and currency signs never appear on a gift card: a card that reads like a lottery
 * ticket ("体彩 · ¥1,000,000") could be passed off as one. The editor refuses them; a link made some
 * other way has them blanked out.
 */
const LOTTERY = '彩票|福彩|体彩|福利彩|体育彩|刮刮乐|顶呱刮|双色球|大乐透|七乐彩|七星彩|排列[三五3５5]|[¥￥]';
export function hasLotteryWords(s: string | undefined): boolean {
  return !!s && new RegExp(LOTTERY, 'i').test(s);
}
function maskLottery(s: string | undefined): string | undefined {
  return s === undefined ? s : s.replace(new RegExp(LOTTERY, 'gi'), (m) => '＊'.repeat([...m].length));
}
/** In English the editor also refuses these (a link is filtered by the list above only). */
const LOTTERY_EN = /\b(?:lotter(?:y|ies)|lotto|jackpots?)\b|[$€£＄￡￥]/i;
/** What the editor refuses to put on a card: the words and signs above, and in English the English ones too. */
export function refusedOnCard(s: string | undefined): boolean {
  return hasLotteryWords(s) || (lang() === 'en' && !!s && LOTTERY_EN.test(s));
}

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
    to: maskLottery(clip(r.to, LIMITS.name)),
    fr: maskLottery(clip(r.fr, LIMITS.name)),
    c: maskLottery(clip(r.c, LIMITS.cover)) ?? tpl.cover,
    h: maskLottery(clip(r.h, LIMITS.headline)),
    m: maskLottery(clip(typeof r.m === 'string' ? tidyLines(r.m) : r.m, LIMITS.message)),
    e: clip(r.e, LIMITS.emoji) ?? tpl.emoji,
  };
  if (tpl.mode === 'random') {
    const opts = Array.isArray(r.o) ? r.o.map((x) => maskLottery(clip(x, LIMITS.option))).filter((x): x is string => !!x) : [];
    if (opts.length < 2) return null;
    out.o = opts.slice(0, LIMITS.options);
  } else if (tpl.mode === 'pick') {
    const opts = Array.isArray(r.o) ? r.o.map((x) => maskLottery(clip(x, LIMITS.option))).filter((x): x is string => !!x) : [];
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
/**
 * `nonce`: a few random characters that make each card the player makes its own link, even when its
 * words are a template's unchanged — so a friend's identical card is never mistaken for one of the
 * player's own, and two friends' identical cards are two cards. (Decoding ignores it.)
 */
export function encodeGift(p: GiftPayload, nonce?: string): string {
  const tpl = GIFT_TEMPLATES.find((t) => t.id === p.t);
  const slim: Partial<GiftPayload> & { n?: string } = { ...p };
  if (nonce) slim.n = nonce;
  if (tpl) {
    if (slim.th === tpl.theme) delete slim.th;
    if (slim.c === tpl.cover) delete slim.c;
    if (slim.e === tpl.emoji) delete slim.e;
  }
  // the check value goes first: damage further along the link can't swallow it into a text field
  const body = JSON.stringify(slim);
  return LZString.compressToEncodedURIComponent(`{"k":"${checksum(body)}",${body.slice(1)}`);
}

/** Why a link doesn't open: made by a newer version of the game (an update will open it), or damaged. */
export function giftLinkProblem(code: string): 'newer' | 'broken' {
  try {
    const raw = JSON.parse(LZString.decompressFromEncodedURIComponent(code.trim()) ?? '') as Record<string, unknown>;
    if (raw && typeof raw === 'object' && ((typeof raw.v === 'number' && raw.v > 1) || (typeof raw.t === 'string' && !GIFT_TEMPLATES.some((t) => t.id === raw.t)))) return 'newer';
  } catch {
    /* not even readable */
  }
  return 'broken';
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

/** Invisible characters some apps put into long text (zero-width space, word joiner, soft hyphen…). */
const INVISIBLE = /[\u200B-\u200D\u2060\uFEFF\u00AD]/g;

/**
 * Undo what chat apps and browsers do to a link on its way: invisible characters, and percent-escapes
 * of the characters a link is made of — "#" as %23, "/" as %2F, "+" as %2B, even escaped twice over.
 */
/** The same invisible characters as a browser writes them into an address (percent-escaped UTF-8). */
const INVISIBLE_ESCAPED = /%E2%80%8[B-D]|%E2%81%A0|%EF%BB%BF|%C2%AD/gi;

export function unmangleLink(text: string): string {
  let t = text.replace(INVISIBLE, '').replace(INVISIBLE_ESCAPED, '');
  for (let i = 0; i < 3 && /%(?:2[0-9A-F]|3[DF]|24|26)/i.test(t); i++) {
    t = t.replace(/%(25|23|2F|2B|24|3D|3F|26|20)/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
  }
  return t;
}

/** The card's code if `run` (the text after a link's "#/g/") holds one: as it is, or joined back up. */
function codeIn(run: string): string | null {
  const strict = run.match(/^[A-Za-z0-9+\-_$]+/)?.[0] ?? '';
  const candidates = [
    strict,
    // broken across lines by a chat app: the pieces belong together
    run.replace(/\s+/g, ''),
    // a "+" that arrived as a space (form-style decoding): spaces were plusses, line breaks were breaks
    run.replace(/[\r\n]+/g, '').replace(/[ \t]/g, '+'),
  ];
  for (const c of candidates) {
    const code = c.match(/^[A-Za-z0-9+\-_$]+/)?.[0];
    if (code && decodeGift(code)) return canonicalCode(code);
  }
  return strict ? canonicalCode(strict) : null;
}

/** Accepts a full link, a "#/g/…" fragment, a guaguamiao:// link, a share message containing one, or a bare code. */
export function extractGiftCode(input: string): string | null {
  const text = unmangleLink(input).trim();
  if (!text) return null;
  // the marker, allowing for a line break a chat app put inside it
  const marker = /(?:#\s*\/\s*g\s*\/|guaguamiao:\/\/g\/|[?&]g=)\s*/g;
  let m: RegExpExecArray | null;
  let fallback: string | null = null;
  while ((m = marker.exec(text))) {
    const run = text.slice(m.index + m[0].length).match(/^[A-Za-z0-9+\-_$\s]*/)![0];
    const code = codeIn(run);
    if (code && decodeGift(code)) return code;
    fallback ??= code;
  }
  if (fallback) return fallback;
  // a bare code: the longest run that is one (a site's own name, e.g. "scratch-meow", is not)
  const runs = (text.match(/[A-Za-z0-9+\-_$]{12,}/g) ?? []).sort((a, b) => b.length - a.length);
  for (const r of runs) if (decodeGift(r)) return canonicalCode(r);
  return runs[0] ? canonicalCode(runs[0]) : null;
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
