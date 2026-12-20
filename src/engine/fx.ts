/** One full-screen particle layer for confetti, flying coins, foil flakes and sparkles. */

interface P {
  kind: 'confetti' | 'flake' | 'coin' | 'spark' | 'ring';
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  size: number;
  color: string;
  life: number;
  max: number;
  // coin flight
  sx?: number;
  sy?: number;
  tx?: number;
  ty?: number;
  cx?: number;
  cy?: number;
  delay?: number;
  onArrive?: () => void;
}

const CONFETTI = ['#FF6B4A', '#FFC23D', '#3DCB8B', '#4C9BFF', '#B57BFF', '#FF7FB0'];
const FLAKES = ['#C8CED6', '#E9EDF2', '#AAB2BD', '#F5F7FA'];
const GOLD_FLAKES = ['#F2C94C', '#FFE9A3', '#D9A520'];

class Fx {
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private ps: P[] = [];
  private raf = 0;
  private last = 0;
  private dpr = 1;
  reduced = false;

  attach(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.resize();
    window.addEventListener('resize', this.resize);
  }

  detach() {
    window.removeEventListener('resize', this.resize);
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.canvas = null;
    this.ctx = null;
  }

  private resize = () => {
    if (!this.canvas) return;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(window.innerWidth * this.dpr);
    this.canvas.height = Math.round(window.innerHeight * this.dpr);
  };

  private start() {
    if (this.raf || !this.ctx) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  /** With reduced motion nothing flies or falls: no confetti, rain, sparkles or arcing coins. */
  private budget(n: number) {
    if (this.reduced) return 0;
    return Math.max(0, Math.min(n, 600 - this.ps.length));
  }

  confetti(x: number, y: number, count = 60, spread = 1) {
    const n = this.budget(count);
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 0.9 * spread;
      const sp = (6 + Math.random() * 9) * (0.6 + spread * 0.4);
      this.ps.push({
        kind: 'confetti', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4,
        size: 5 + Math.random() * 5, color: CONFETTI[i % CONFETTI.length], life: 0, max: 90 + Math.random() * 60,
      });
    }
    this.start();
  }

  /** Confetti raining from the top of the screen. */
  rain(count = 120) {
    const n = this.budget(count);
    for (let i = 0; i < n; i++) {
      this.ps.push({
        kind: 'confetti', x: Math.random() * window.innerWidth, y: -20 - Math.random() * 200, vx: (Math.random() - 0.5) * 2, vy: 2 + Math.random() * 3,
        rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3, size: 6 + Math.random() * 6, color: CONFETTI[i % CONFETTI.length], life: 0, max: 200,
      });
    }
    this.start();
  }

  flakes(x: number, y: number, count = 3, gold = false) {
    if (this.reduced) return;
    const n = this.budget(count);
    const pal = gold ? GOLD_FLAKES : FLAKES;
    for (let i = 0; i < n; i++) {
      this.ps.push({
        kind: 'flake', x: x + (Math.random() - 0.5) * 14, y: y + (Math.random() - 0.5) * 14, vx: (Math.random() - 0.5) * 3, vy: -Math.random() * 2,
        rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.5, size: 1.5 + Math.random() * 3, color: pal[i % pal.length], life: 0, max: 35 + Math.random() * 25,
      });
    }
    this.start();
  }

  sparkle(x: number, y: number, count = 14, color = '#FFD54A') {
    const n = this.budget(count);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const sp = 2 + Math.random() * 3;
      this.ps.push({ kind: 'spark', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, rot: 0, vr: 0, size: 3 + Math.random() * 3, color, life: 0, max: 30 + Math.random() * 15 });
    }
    this.ps.push({ kind: 'ring', x, y, vx: 0, vy: 0, rot: 0, vr: 0, size: 10, color, life: 0, max: 26 });
    this.start();
  }

  /** Coins arcing from a point to a target (e.g. the coin counter). */
  coins(fromX: number, fromY: number, toX: number, toY: number, count = 10, onArrive?: () => void) {
    if (this.reduced) {
      onArrive?.(); // nothing flies; the coin sound still plays once
      return;
    }
    const n = Math.max(1, this.budget(count));
    for (let i = 0; i < n; i++) {
      const sx = fromX + (Math.random() - 0.5) * 60;
      const sy = fromY + (Math.random() - 0.5) * 40;
      this.ps.push({
        kind: 'coin', x: sx, y: sy, vx: 0, vy: 0, rot: Math.random() * 6, vr: 0.3, size: 9 + Math.random() * 3, color: '#FFC23D', life: 0,
        max: 42 + Math.random() * 12, sx, sy, tx: toX, ty: toY,
        cx: (sx + toX) / 2 + (Math.random() - 0.5) * 160, cy: Math.min(sy, toY) - 80 - Math.random() * 80,
        delay: i * 2.2, onArrive: i === 0 ? onArrive : undefined,
      });
    }
    this.start();
  }

  private frame = (now: number) => {
    const ctx = this.ctx;
    if (!ctx || !this.canvas) {
      this.raf = 0;
      return;
    }
    const k = Math.min(3, (now - this.last) / 16.67);
    this.last = now;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const alive: P[] = [];
    for (const p of this.ps) {
      if (p.delay && p.delay > 0) {
        p.delay -= k;
        alive.push(p);
        continue;
      }
      p.life += k;
      const t = p.life / p.max;
      if (t >= 1) {
        p.onArrive?.();
        continue;
      }
      ctx.save();
      switch (p.kind) {
        case 'confetti': {
          p.vy += 0.25 * k;
          p.vx *= 0.985;
          p.vy *= 0.985;
          p.x += p.vx * k;
          p.y += p.vy * k;
          p.rot += p.vr * k;
          ctx.globalAlpha = Math.min(1, (1 - t) * 3);
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.scale(1, Math.cos(p.rot * 2.3));
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
          break;
        }
        case 'flake': {
          p.vy += 0.3 * k;
          p.x += p.vx * k;
          p.y += p.vy * k;
          p.rot += p.vr * k;
          ctx.globalAlpha = 1 - t;
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
          break;
        }
        case 'spark': {
          p.x += p.vx * k;
          p.y += p.vy * k;
          p.vx *= 0.94;
          p.vy *= 0.94;
          ctx.globalAlpha = 1 - t;
          ctx.fillStyle = p.color;
          ctx.translate(p.x, p.y);
          ctx.rotate(Math.PI / 4);
          const s = p.size * (1 - t * 0.5);
          ctx.fillRect(-s / 2, -s / 2, s, s);
          break;
        }
        case 'ring': {
          ctx.globalAlpha = (1 - t) * 0.8;
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 3 * (1 - t);
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size + t * 40, 0, Math.PI * 2);
          ctx.stroke();
          break;
        }
        case 'coin': {
          const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
          const u = 1 - e;
          p.x = u * u * p.sx! + 2 * u * e * p.cx! + e * e * p.tx!;
          p.y = u * u * p.sy! + 2 * u * e * p.cy! + e * e * p.ty!;
          p.rot += p.vr * k;
          ctx.translate(p.x, p.y);
          ctx.scale(Math.abs(Math.cos(p.rot)) * 0.7 + 0.3, 1);
          const r = p.size * (1 - t * 0.35);
          const grd = ctx.createRadialGradient(-r * 0.3, -r * 0.3, 1, 0, 0, r);
          grd.addColorStop(0, '#FFF6C2');
          grd.addColorStop(0.5, '#FFC23D');
          grd.addColorStop(1, '#D98A00');
          ctx.fillStyle = grd;
          ctx.beginPath();
          ctx.arc(0, 0, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#B86E00';
          ctx.lineWidth = 1.2;
          ctx.stroke();
          break;
        }
      }
      ctx.restore();
      alive.push(p);
    }
    this.ps = alive;
    if (this.ps.length) this.raf = requestAnimationFrame(this.frame);
    else {
      ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      this.raf = 0;
    }
  };
}

export const fx = new Fx();

/** Shake an element briefly (big wins). */
export function shake(el: Element | null, strength: 'small' | 'big' = 'small') {
  if (!el || fx.reduced) return;
  el.classList.remove('shake-small', 'shake-big');
  void (el as HTMLElement).offsetWidth;
  el.classList.add(strength === 'big' ? 'shake-big' : 'shake-small');
  setTimeout(() => el.classList.remove('shake-small', 'shake-big'), 650);
}
