/** Procedural scratch-off foil. No image assets: everything is drawn, so it is crisp at any size. */
import type { CoverPainter, Patch } from './scratch';

export type FoilKind = 'silver' | 'gold' | 'holo';

const PALETTES: Record<FoilKind, { stops: string[]; speck: [string, string]; paw: string; ink: string; hi: string }> = {
  silver: { stops: ['#B9C0CA', '#E9EDF2', '#C4CAD3', '#F2F4F7', '#AEB5C0'], speck: ['rgba(255,255,255,.55)', 'rgba(60,66,80,.18)'], paw: 'rgba(70,78,96,.10)', ink: '#5A6273', hi: 'rgba(255,255,255,.85)' },
  gold: { stops: ['#D9A520', '#FFE9A3', '#E8B940', '#FFF4CC', '#C8901A'], speck: ['rgba(255,255,240,.6)', 'rgba(120,70,0,.2)'], paw: 'rgba(130,80,0,.13)', ink: '#8A5A00', hi: 'rgba(255,250,220,.9)' },
  holo: { stops: ['#C7B8FF', '#B9F0FF', '#FFD1EC', '#FFF2B8', '#BDE6FF'], speck: ['rgba(255,255,255,.6)', 'rgba(80,60,140,.16)'], paw: 'rgba(90,70,160,.11)', ink: '#5B4A9E', hi: 'rgba(255,255,255,.9)' },
};

/** Small deterministic PRNG so the same card keeps the same speckle pattern. */
function lcg(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function paw(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, rot: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  const s = size;
  ctx.beginPath();
  ctx.ellipse(0, s * 0.28, s * 0.36, s * 0.3, 0, 0, Math.PI * 2);
  const toes: [number, number][] = [[-0.42, -0.12], [-0.15, -0.38], [0.15, -0.38], [0.42, -0.12]];
  for (const [tx, ty] of toes) {
    ctx.moveTo(tx * s + s * 0.13, ty * s);
    ctx.ellipse(tx * s, ty * s, s * 0.13, s * 0.16, 0, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.restore();
}

/** Speckles cover the foil at one per this many square CSS px. */
const SPECKLE_AREA = 28;
/** Side of the speckle tile, in CSS px. */
const TILE = 128;
const tiles = new Map<string, HTMLCanvasElement | null>();

function drawSpeckles(ctx: CanvasRenderingContext2D, w: number, h: number, speck: [string, string], rnd: () => number) {
  const count = Math.floor((w * h) / SPECKLE_AREA);
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = rnd() > 0.5 ? speck[0] : speck[1];
    ctx.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 1.2, 1 + rnd() * 1.2);
  }
}

/** The speckle tile of a foil colour at a pixel density (made once, then reused by every card). */
function speckleTile(kind: FoilKind, scale: number): HTMLCanvasElement | null {
  const key = `${kind}@${scale}`;
  if (tiles.has(key)) return tiles.get(key)!;
  let tile: HTMLCanvasElement | null = null;
  try {
    tile = document.createElement('canvas');
    tile.width = tile.height = TILE * scale;
    const t = tile.getContext('2d');
    if (!t) throw new Error('no 2d');
    t.scale(scale, scale);
    drawSpeckles(t, TILE, TILE, PALETTES[kind].speck, lcg(kind.length * 977 + 13));
  } catch {
    tile = null; // out of canvas memory: each card draws its own speckles
  }
  tiles.set(key, tile);
  return tile;
}

export interface FoilOptions {
  kind?: FoilKind;
  label?: string;
  sub?: string;
  seed?: number;
}

const FONT = '"PingFang SC","Noto Sans SC","Microsoft YaHei",system-ui,sans-serif';

/**
 * A text's width in ems, roughly, for sizing it to fit: a Chinese character is one em wide; a text
 * with none (English) is counted at about 0.68 em a letter, so it isn't shrunk as if each letter
 * were a whole character (or skipped as unreadable).
 */
function ems(text: string): number {
  return /[\u3400-\u9fff]/.test(text) ? text.length : text.length * 0.68;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, rr);
  else ctx.rect(x, y, w, h);
}

/** Text printed on the foil, centred in a box; skipped when it can't be read at that size. */
function foilText(ctx: CanvasRenderingContext2D, pal: (typeof PALETTES)[FoilKind], text: string, sub: string | undefined, x: number, y: number, w: number, h: number, max: number) {
  const size = Math.min((w * 0.9) / (ems(text) * 1.15), h / (sub ? 3.2 : 2.2), max);
  if (size < 11) return;
  ctx.font = `900 ${size}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const cx = x + w / 2;
  const s2 = Math.max(11, size * 0.42);
  const showSub = !!sub && h > size * 1.4 + s2 * 1.4 && ems(sub) * s2 * 1.1 < w * 0.92;
  const cy = y + (showSub ? h / 2 - size * 0.35 : h / 2);
  ctx.fillStyle = pal.hi;
  ctx.fillText(text, cx + 1, cy + 1.5);
  ctx.fillStyle = pal.ink;
  ctx.globalAlpha = 0.78;
  ctx.fillText(text, cx, cy);
  ctx.globalAlpha = 1;
  if (showSub) {
    ctx.font = `700 ${s2}px ${FONT}`;
    ctx.globalAlpha = 0.6;
    ctx.fillText(sub!, cx, cy + size * 0.95);
    ctx.globalAlpha = 1;
  }
}

export function foilPainter(opts: FoilOptions = {}): CoverPainter {
  const kind = opts.kind ?? 'silver';
  const pal = PALETTES[kind];
  return (ctx, w, h, patches: readonly Patch[] = []) => {
    const rnd = lcg(opts.seed ?? 7);
    // separate patches (a real ticket's 中奖号码 / 我的号码 areas…): the foil is laid only there, and
    // the ticket's own printing shows between them
    const patched = patches.length > 0;
    if (patched) {
      ctx.save();
      ctx.beginPath();
      for (const p of patches) roundRect(ctx, p.x, p.y, p.w, p.h, p.r);
      ctx.clip();
    }
    // base metal gradient
    const g = ctx.createLinearGradient(0, 0, w, h);
    pal.stops.forEach((c, i) => g.addColorStop(i / (pal.stops.length - 1), c));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // brushed-metal streaks
    for (let i = 0; i < h; i += 2) {
      ctx.fillStyle = rnd() > 0.5 ? '#ffffff' : '#000000';
      ctx.globalAlpha = 0.02 + rnd() * 0.05;
      ctx.fillRect(0, i, w, 1);
    }
    ctx.globalAlpha = 1;

    // speckles: thousands of tiny squares, drawn once per foil colour into a tile and laid down as a
    // pattern (offset per card, so no two cards line up) — drawing them one by one for every card was
    // most of the cost of a new card on a slow phone
    const scale = Math.max(1, Math.round(ctx.getTransform().a));
    const tile = speckleTile(kind, scale);
    const pattern = tile ? ctx.createPattern(tile, 'repeat') : null;
    if (pattern) {
      const off = (opts.seed ?? 7) * 37;
      pattern.setTransform(new DOMMatrix([1 / scale, 0, 0, 1 / scale, off % TILE, (off * 1.7) % TILE]));
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, w, h);
    } else {
      drawSpeckles(ctx, w, h, pal.speck, rnd);
    }

    // paw-print pattern
    ctx.fillStyle = pal.paw;
    const step = Math.max(34, Math.min(w, h) / 5);
    for (let y = step / 2, row = 0; y < h + step; y += step * 0.8, row++) {
      for (let x = (row % 2 ? step / 2 : 0) + step / 4; x < w + step; x += step) {
        paw(ctx, x, y, step * 0.34, (rnd() - 0.5) * 0.9);
      }
    }

    // diagonal sheen
    const sheen = ctx.createLinearGradient(0, 0, w, h * 0.6);
    sheen.addColorStop(0, 'rgba(255,255,255,0)');
    sheen.addColorStop(0.45, 'rgba(255,255,255,0)');
    sheen.addColorStop(0.5, 'rgba(255,255,255,.35)');
    sheen.addColorStop(0.56, 'rgba(255,255,255,0)');
    sheen.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, w, h);

    if (!patched) {
      // label
      if (opts.label) {
        // the whole label fits the foil's width (a 16-character gift cover on a narrow phone too)
        const size = Math.max(11, Math.min(w / (ems(opts.label) * 1.15), h / 4.2, 34));
        ctx.font = `900 ${size}px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const cy = opts.sub ? h / 2 - size * 0.35 : h / 2;
        ctx.fillStyle = pal.hi;
        ctx.fillText(opts.label, w / 2 + 1, cy + 1.5);
        ctx.fillStyle = pal.ink;
        ctx.globalAlpha = 0.78;
        ctx.fillText(opts.label, w / 2, cy);
        ctx.globalAlpha = 1;
        if (opts.sub) {
          const s2 = Math.max(11, size * 0.42);
          ctx.font = `700 ${s2}px ${FONT}`;
          ctx.fillStyle = pal.ink;
          ctx.globalAlpha = 0.6;
          ctx.fillText(opts.sub, w / 2, cy + size * 0.95);
          ctx.globalAlpha = 1;
        }
      }

      // inner border
      ctx.strokeStyle = 'rgba(255,255,255,.5)';
      ctx.lineWidth = 2;
      ctx.strokeRect(3, 3, w - 6, h - 6);
      ctx.strokeStyle = 'rgba(0,0,0,.12)';
      ctx.lineWidth = 1;
      ctx.strokeRect(5.5, 5.5, w - 11, h - 11);
      return;
    }

    // each patch: its own caption, a light inner edge and a darker rim (the coating sits on the print)
    // the card's label ("刮开有奖", "金卡 · 必中"…) goes on the patch marked 'main', if there is one
    const main = patches.find((p) => p.label === 'main');
    for (const p of patches) {
      if (p === main && opts.label) foilText(ctx, pal, opts.label, opts.sub, p.x, p.y, p.w, p.h, 30);
      else if (p.label && p.label !== 'main') foilText(ctx, pal, p.label, undefined, p.x, p.y, p.w, p.h, 18);
      ctx.beginPath();
      roundRect(ctx, p.x + 1.5, p.y + 1.5, p.w - 3, p.h - 3, p.r - 1.5);
      ctx.strokeStyle = 'rgba(255,255,255,.55)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.restore();
    ctx.strokeStyle = 'rgba(40,46,60,.35)';
    ctx.lineWidth = 1;
    for (const p of patches) {
      ctx.beginPath();
      roundRect(ctx, p.x + 0.5, p.y + 0.5, p.w - 1, p.h - 1, p.r);
      ctx.stroke();
    }
  };
}
