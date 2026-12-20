/**
 * Framework-free scratch-off surface. A canvas painted with a foil cover sits over the card
 * face; pointer strokes erase it. Coverage is tracked on a coarse grid computed from the
 * stroke geometry (no getImageData read-backs), so it stays cheap on low-end phones.
 */

export interface StrokeInfo {
  clientX: number;
  clientY: number;
  /** CSS px per ms */
  speed: number;
}

export interface ScratchConfig {
  /** brush radius in CSS px */
  brush: number;
  /** fraction of the area (0..1) after which the rest of the cover falls away */
  threshold: number;
  disabled?: boolean;
  onFirstScratch?(): void;
  /** a finger/mouse went down on the cover */
  onStrokeStart?(): void;
  onProgress?(fraction: number): void;
  onStroke?(info: StrokeInfo): void;
  onStrokeEnd?(): void;
  onComplete?(): void;
}

export type CoverPainter = (ctx: CanvasRenderingContext2D, w: number, h: number) => void;

const CELL = 7; // CSS px per coverage cell
const MAX_DPR = 2;

export class ScratchSurface {
  private ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private grid = new Uint8Array(0);
  private gw = 0;
  private gh = 0;
  private cleared = 0;
  private pointers = new Map<number, { x: number; y: number; t: number }>();
  private segments: number[] = []; // normalised x0,y0,x1,y1 quads, replayed on resize
  private started = false;
  private done = false;
  private rect: DOMRect | null = null;
  private progressQueued = false;
  private destroyed = false;

  constructor(
    private canvas: HTMLCanvasElement,
    private paint: CoverPainter,
    public cfg: ScratchConfig,
  ) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D not supported');
    this.ctx = ctx;
    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerup', this.onUp);
    canvas.addEventListener('pointercancel', this.onUp);
    canvas.addEventListener('lostpointercapture', this.onUp);
    canvas.addEventListener('contextmenu', this.prevent);
  }

  get progress(): number {
    return this.grid.length ? this.cleared / this.grid.length : 0;
  }

  get isDone(): boolean {
    return this.done;
  }

  resize(w: number, h: number) {
    if (w <= 0 || h <= 0) return;
    if (Math.abs(w - this.w) < 0.5 && Math.abs(h - this.h) < 0.5) return;
    this.w = w;
    this.h = h;
    this.dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.gw = Math.max(1, Math.ceil(w / CELL));
    this.gh = Math.max(1, Math.ceil(h / CELL));
    this.redraw();
  }

  /** Paint a fresh cover and replay earlier strokes (used after a resize). */
  private redraw() {
    const { ctx } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, this.w, this.h);
    if (this.done) return;
    this.paint(ctx, this.w, this.h);
    this.grid = new Uint8Array(this.gw * this.gh);
    this.cleared = 0;
    const segs = this.segments;
    for (let i = 0; i < segs.length; i += 4) {
      this.erase(segs[i] * this.w, segs[i + 1] * this.h, segs[i + 2] * this.w, segs[i + 3] * this.h, false);
    }
  }

  /** Start over with a brand-new cover. */
  reset() {
    this.segments = [];
    this.started = false;
    this.done = false;
    this.pointers.clear();
    this.canvas.classList.remove('scratch-done');
    this.canvas.style.pointerEvents = '';
    this.redraw();
  }

  /** Remove the whole cover (used by tap-to-reveal and when the threshold is reached).
   *  `silent` hides it without firing callbacks (the owner already knows). */
  complete(silent = false) {
    if (this.done) return;
    this.done = true;
    this.pointers.clear();
    this.canvas.style.pointerEvents = 'none';
    this.canvas.classList.add('scratch-done');
    if (silent) return;
    this.cfg.onStrokeEnd?.();
    this.cfg.onProgress?.(1);
    this.cfg.onComplete?.();
  }

  destroy() {
    this.destroyed = true;
    const c = this.canvas;
    // release the bitmap right away (iOS caps total canvas memory)
    c.width = 0;
    c.height = 0;
    c.removeEventListener('pointerdown', this.onDown);
    c.removeEventListener('pointermove', this.onMove);
    c.removeEventListener('pointerup', this.onUp);
    c.removeEventListener('pointercancel', this.onUp);
    c.removeEventListener('lostpointercapture', this.onUp);
    c.removeEventListener('contextmenu', this.prevent);
  }

  private prevent = (e: Event) => e.preventDefault();

  private local(e: PointerEvent) {
    const r = this.rect ?? this.canvas.getBoundingClientRect();
    const sx = r.width ? this.w / r.width : 1;
    const sy = r.height ? this.h / r.height : 1;
    return { x: (e.clientX - r.left) * sx, y: (e.clientY - r.top) * sy };
  }

  private onDown = (e: PointerEvent) => {
    if (this.done || this.cfg.disabled) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic events in tests may not be capturable */
    }
    this.rect = this.canvas.getBoundingClientRect();
    const p = this.local(e);
    if (this.pointers.size === 0) this.cfg.onStrokeStart?.();
    this.pointers.set(e.pointerId, { x: p.x, y: p.y, t: e.timeStamp });
    if (!this.started) {
      this.started = true;
      this.cfg.onFirstScratch?.();
    }
    this.erase(p.x, p.y, p.x + 0.01, p.y, true);
    this.cfg.onStroke?.({ clientX: e.clientX, clientY: e.clientY, speed: 0 });
  };

  private onMove = (e: PointerEvent) => {
    const last = this.pointers.get(e.pointerId);
    if (!last || this.done) return;
    e.preventDefault();
    const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
    const list = events.length ? events : [e];
    let prev = last;
    for (const ev of list) {
      const p = this.local(ev);
      this.erase(prev.x, prev.y, p.x, p.y, true);
      prev = { x: p.x, y: p.y, t: ev.timeStamp };
      if (this.done) return;
    }
    const dt = Math.max(1, e.timeStamp - last.t);
    const dist = Math.hypot(prev.x - last.x, prev.y - last.y);
    this.pointers.set(e.pointerId, prev);
    this.cfg.onStroke?.({ clientX: e.clientX, clientY: e.clientY, speed: dist / dt });
  };

  private onUp = (e: PointerEvent) => {
    if (!this.pointers.delete(e.pointerId)) return;
    if (this.pointers.size === 0) {
      this.rect = null;
      this.cfg.onStrokeEnd?.();
    }
  };

  private erase(x0: number, y0: number, x1: number, y1: number, record: boolean) {
    const { ctx } = this;
    const r = this.cfg.brush;
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = r * 2;
    ctx.strokeStyle = '#000';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.restore();
    if (record) this.segments.push(x0 / this.w, y0 / this.h, x1 / this.w, y1 / this.h);
    this.mark(x0, y0, x1, y1, r);
    if (record) this.queueProgress();
  }

  /** Mark coverage cells whose centre lies within the brush's swept capsule. */
  private mark(x0: number, y0: number, x1: number, y1: number, r: number) {
    const minX = Math.max(0, Math.floor((Math.min(x0, x1) - r) / CELL));
    const maxX = Math.min(this.gw - 1, Math.floor((Math.max(x0, x1) + r) / CELL));
    const minY = Math.max(0, Math.floor((Math.min(y0, y1) - r) / CELL));
    const maxY = Math.min(this.gh - 1, Math.floor((Math.max(y0, y1) + r) / CELL));
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len2 = dx * dx + dy * dy || 1e-9;
    const r2 = r * r;
    for (let gy = minY; gy <= maxY; gy++) {
      const cy = (gy + 0.5) * CELL;
      for (let gx = minX; gx <= maxX; gx++) {
        const idx = gy * this.gw + gx;
        if (this.grid[idx]) continue;
        const cx = (gx + 0.5) * CELL;
        let t = ((cx - x0) * dx + (cy - y0) * dy) / len2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const px = x0 + t * dx - cx;
        const py = y0 + t * dy - cy;
        if (px * px + py * py <= r2) {
          this.grid[idx] = 1;
          this.cleared++;
        }
      }
    }
  }

  private queueProgress() {
    if (this.progressQueued) return;
    this.progressQueued = true;
    requestAnimationFrame(() => {
      this.progressQueued = false;
      if (this.done || this.destroyed) return;
      const p = this.progress;
      this.cfg.onProgress?.(p);
      if (p >= this.cfg.threshold) this.complete();
    });
  }
}
