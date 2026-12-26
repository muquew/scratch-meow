import { t } from '../i18n';

export type NumberFormat = 'cn' | 'en' | 'sci';

/** Units as mainland money is written: 万, 亿, 万亿 (10¹²), 亿亿 (10¹⁶); beyond that, scientific. (兆 reads as
 *  "million" to many mainland players, so it isn't used.) */
const CN_UNITS = ['', '万', '亿', '万亿', '亿亿'];
const EN_UNITS = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'];

/** Fixed-point without trailing zeros after the decimal point (1.50 -> 1.5, 1000 stays 1000). */
function trimFixed(n: number, digits: number): string {
  const s = n.toFixed(digits);
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
}

/** Keep ~4 significant digits, rounding DOWN so the display never shows more than you have:
 *  1.234 / 12.34 / 123.4 / 1234 */
function sig(n: number, cap: number): string {
  const d = n >= 1000 ? 0 : n >= 100 ? 1 : n >= 10 ? 2 : 3;
  const f = 10 ** d;
  // the tiny fudge fixes 1.15*100 = 114.999…; the cap keeps it from rounding UP into the next unit
  return trimFixed(Math.min(cap - 1 / f, Math.floor(n * f + 1e-9) / f), d);
}

export function formatNumber(value: number, style: NumberFormat = 'cn'): string {
  if (Number.isNaN(value)) return '0';
  if (!Number.isFinite(value)) return value > 0 ? '∞' : '-∞';
  const neg = value < 0;
  const n = Math.abs(value);
  let out: string;
  if (n < 10_000) {
    out = n >= 100 ? String(Math.floor(n)) : trimFixed(Math.floor(n * 10 + 1e-9) / 10, 1);
    // English style writes thousands with a comma (5,000), like the rest of the English text
    if (style === 'en' && n >= 1000) out = out.replace(/^(\d)(\d{3})/, '$1,$2');
  } else if (style === 'sci') {
    const e = Math.floor(Math.log10(n));
    out = `${trimFixed(Math.min(9.99, Math.floor((n / 10 ** e) * 100 + 1e-9) / 100), 2)}e${e}`;
  } else if (style === 'en') {
    const idx = Math.floor(Math.log10(n) / 3);
    if (idx >= EN_UNITS.length) return formatNumber(value, 'sci');
    out = sig(n / 10 ** (idx * 3), 1000) + EN_UNITS[idx];
  } else {
    const idx = Math.floor(Math.log10(n) / 4);
    if (idx >= CN_UNITS.length) return formatNumber(value, 'sci');
    out = sig(n / 10 ** (idx * 4), 10_000) + CN_UNITS[idx];
  }
  return neg ? `-${out}` : out;
}

/** A multiplier as shown to the player: two decimals while it is small (×2.56, never a rounded ×2.5),
 *  the usual units once it is big. */
export function formatMultiplier(x: number, style: NumberFormat = 'cn'): string {
  if (!(x < 100)) return formatNumber(x, style);
  const s = (Math.floor(x * 100 + 1e-9) / 100).toFixed(2);
  return s.replace(/0$/, '').replace(/\.0$/, '');
}

/** "2 小时 5 分" / "2 h 5 min" */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return t('{h} 小时 {m} 分', { h, m });
  if (m > 0) return t('{m} 分 {s} 秒', { m, s: sec });
  return t('{s} 秒', { s: sec });
}

/**
 * A published chance, the way tickets print it: a percentage while it is easy to read as one, else
 * "1/N". `like` (the other chances shown beside it, e.g. one prize level across card types) makes them
 * all use the same form, so they can be compared at a glance.
 */
export function formatChance(x: number, like: readonly number[] = [x]): string {
  const smallest = Math.min(...like.filter((v) => v > 0), x > 0 ? x : 1);
  if (x <= 0) return '0';
  if (smallest >= 0.01) return `${(x * 100).toFixed(1)}%`;
  return `1/${Math.round(1 / x).toLocaleString()}`;
}
