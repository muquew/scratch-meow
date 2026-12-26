/**
 * Share poster: a picture of the gift card's foil cover with a big QR code. In WeChat a link
 * pasted into a chat is often folded or blocked, while a picture is always delivered, and a long
 * press on an <img> saves it — so the poster is the reliable way to send a card there.
 */
import { foilPainter } from '../engine/foil';
import type { GiftPayload } from './codec';
import { headInk, templateById, themeById } from './templates';
import { t } from '../i18n';

const W = 750;
const H = 1200;
/** QR code side on the poster: the usual size, and the most a long link may take (the poster grows). */
const QR_MIN = 260;
const QR_MAX = 440;

/** The two end colours of a theme's CSS gradient. */
function gradientColors(css: string): [string, string] {
  const hex = css.match(/#[0-9a-fA-F]{6}/g) ?? [];
  return [hex[0] ?? '#FF7A59', hex[hex.length - 1] ?? hex[0] ?? '#FF7A59'];
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Text shrunk to fit a width (single line). */
function fitText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, size: number, weight = 900) {
  let s = size;
  do {
    ctx.font = `${weight} ${s}px "PingFang SC","HarmonyOS Sans SC","MiSans","Noto Sans SC","Microsoft YaHei",sans-serif`;
    if (ctx.measureText(text).width <= maxW || s <= 18) break;
    s -= 2;
  } while (s > 18);
  ctx.fillText(text, x, y);
}

/**
 * Draw the poster; returns a PNG data URL. `qrText` is what the QR code opens (the card's link).
 * Nothing on the poster gives the hidden content away: only the cover is shown.
 */
export async function makePoster(p: GiftPayload, qrText: string): Promise<string> {
  const theme = themeById(p.th);
  // the QR code gets at least ~4 px per module (a long link has many): a bigger code makes a taller poster
  const QRCode = (await import('qrcode')).default;
  const modules = QRCode.create(qrText, { errorCorrectionLevel: 'L' }).modules.size + 2;
  const qrSize = Math.min(QR_MAX, Math.max(QR_MIN, Math.ceil((modules * 4) / 10) * 10));
  const height = H + qrSize - QR_MIN;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas unavailable');

  // background
  const [c0, c1] = gradientColors(theme.bg);
  const bg = ctx.createLinearGradient(0, 0, W, height);
  bg.addColorStop(0, c0);
  bg.addColorStop(1, c1);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, height);

  // headline
  ctx.textAlign = 'center';
  const ink = headInk(theme);
  ctx.fillStyle = ink;
  ctx.shadowColor = ink === '#ffffff' ? 'rgba(0,0,0,0.18)' : 'transparent';
  ctx.shadowOffsetY = 3;
  fitText(ctx, p.fr ? t('{fr} 送你一张刮刮卡', { fr: p.fr }) : t('送你一张刮刮卡'), W / 2, 108, W - 100, 54);
  ctx.shadowColor = 'transparent';
  if (p.to) fitText(ctx, t('给 {to}', { to: p.to }), W / 2, 168, W - 120, 34, 800);

  // the card with its foil cover
  const cx = 70;
  const cy = 200;
  const cw = W - 140;
  const ch = 520;
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  roundRect(ctx, cx, cy + 10, cw, ch, 36);
  ctx.fill();
  ctx.fillStyle = theme.paper;
  roundRect(ctx, cx, cy, cw, ch, 36);
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#2b1a14';
  ctx.stroke();
  const foil = document.createElement('canvas');
  const fw = cw - 60;
  const fh = ch - 60;
  foil.width = fw;
  foil.height = fh;
  const fctx = foil.getContext('2d');
  const kind = p.th === 'gold' ? 'gold' : p.th === 'violet' || p.th === 'night' ? 'holo' : 'silver';
  if (templateById(p.t).mode === 'pick') {
    // 三选一: the cover line, then three covered boxes
    ctx.fillStyle = theme.ink;
    fitText(ctx, p.c, W / 2, cy + 92, cw - 60, 40);
    ctx.globalAlpha = 0.75;
    fitText(ctx, t('三个格子只能刮一个'), W / 2, cy + 142, cw - 60, 26, 800);
    ctx.globalAlpha = 1;
    const gap = 18;
    const bw = (fw - gap * 2) / 3;
    const bh = fh - 170;
    for (let i = 0; i < 3; i++) {
      const box = document.createElement('canvas');
      box.width = Math.round(bw);
      box.height = Math.round(bh);
      const bctx = box.getContext('2d');
      if (!bctx) continue;
      foilPainter({ kind, label: String(i + 1), seed: 11 + i })(bctx, box.width, box.height);
      const bx = cx + 30 + i * (bw + gap);
      const by = cy + 30 + 170;
      ctx.save();
      roundRect(ctx, bx, by, bw, bh, 18);
      ctx.clip();
      ctx.drawImage(box, bx, by);
      ctx.restore();
    }
  } else if (fctx) {
    foilPainter({ kind, label: p.c, sub: t('刮开有惊喜'), seed: 7 })(fctx, fw, fh);
    ctx.save();
    roundRect(ctx, cx + 30, cy + 30, fw, fh, 22);
    ctx.clip();
    ctx.drawImage(foil, cx + 30, cy + 30);
    ctx.restore();
  }

  // QR code
  const qr = document.createElement('canvas');
  // low error correction = fewer, bigger modules: scans better after chat apps shrink the picture
  await QRCode.toCanvas(qr, qrText, { margin: 1, width: qrSize, errorCorrectionLevel: 'L' });
  const box = qrSize + 40;
  const qx = W / 2 - box / 2;
  const qy = 765;
  ctx.fillStyle = '#ffffff';
  roundRect(ctx, qx, qy, box, box, 24);
  ctx.fill();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(qr, qx + 20, qy + 20, qrSize, qrSize);
  ctx.imageSmoothingEnabled = true;

  ctx.fillStyle = ink;
  fitText(ctx, t('长按识别二维码，用手指刮开'), W / 2, qy + box + 52, W - 80, 32, 800);
  ctx.globalAlpha = 0.85;
  fitText(ctx, t('刮刮喵 · 娱乐卡 · 非彩票'), W / 2, height - 22, W - 80, 22, 700);
  ctx.globalAlpha = 1;
  return canvas.toDataURL('image/png');
}
