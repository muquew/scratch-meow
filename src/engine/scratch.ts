/**
 * Framework-free scratch-off surface.
 *
 * Display layer: a canvas painted with a foil cover sits over the card face; strokes erase it, and
 * only strokes do — nothing is wiped automatically while the player scratches.
 * Judgement layer (coverage.ts): boxes fitted to the card's key information. When every box has
 * been scratched past the threshold the card counts as scratched and the remaining foil fades out.
 * Nothing is read back from the canvas, so it stays cheap on low-end phones.
 */
import { CoverageGrid, type Zone } from './coverage';

export type { Zone } from './coverage';

export interface StrokeInfo {
  clientX: number;
  clientY: number;
  /** CSS px per ms */
  speed: number;
}

export interface ScratchConfig {
  /** brush radius in CSS px */
  brush: number;
  /** share (0..1) of each key zone that must be scratched for it to count; with no zones, of the whole surface */
  threshold: number;
  disabled?: boolean;
  onFirstScratch?(): void;
  /** asked before the very first erase: false drops the stroke (e.g. another box of a 三选一 card was chosen first) */
  canStart?(): boolean;
  /** a finger/mouse went down on the cover */
  onStrokeStart?(): void;
  /** 0..1: open zones / all zones (or scratched area when there are no zones) */
  onProgress?(fraction: number): void;
  onStroke?(info: StrokeInfo): void;
  onStrokeEnd?(): void;
  /** a key zone has just been uncovered enough to count; rect in CSS px, surface space */
  onZoneOpen?(index: number, rect: Zone): void;
  onComplete?(): void;
  /** the browser dropped the canvas's pixels (low memory) — true — or gave them back — false */
  onContextLost?(lost: boolean): void;
}

/**
 * One patch of foil, in CSS px of the surface. Like a real ticket, a card may have several separate
 * patches (中奖号码, 我的号码, a 倍数 box…) with the ticket's printing showing between them; with no
 * patches the foil covers the whole surface.
 */
export interface Patch {
  x: number;
  y: number;
  w: number;
  h: number;
  /** corner radius */
  r: number;
  /** 'main': the card's foil label goes here; other text: a small caption printed on this patch */
  label: string;
}

export type CoverPainter = (ctx: CanvasRenderingContext2D, w: number, h: number, patches?: readonly Patch[]) => void;

const MAX_DPR = 2;
/** How long an opened card keeps absorbing strokes after the last finger lifts (see settle). */
const SETTLE_MS = 700;
/** Numbers per recorded stroke segment: x0, y0, x1, y1, brush. */
export const SEG = 5;
/** A finger must travel this far (CSS px) before it scratches: a tap, or a trembling still finger, erases nothing. */
const TAP_SLOP = 6;
/** Safety net only: a surface scratched almost entirely opens even if a zone was mis-measured. */
const SAFETY_AREA = 0.97;

export class ScratchSurface {
  private ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private cov: CoverageGrid | null = null;
  /** key zones, normalised to 0..1 of the surface so they survive resizes */
  private zonesN: Zone[] = [];
  /** foil patches, normalised the same way (empty: the foil covers everything) */
  private patchesN: Patch[] = [];
  private zoneOpen: boolean[] = [];
  /** active pointers; `rubbing` turns true once the pointer has moved beyond TAP_SLOP */
  private pointers = new Map<number, { x: number; y: number; t: number; rubbing: boolean }>();
  /** every stroke so far, replayed on resize: x0,y0,x1,y1 (0..1 of the surface) and the brush radius
   *  it was made with (0..1 of the width) — an upgrade bought mid-card widens only later strokes */
  private segments: number[] = [];
  private started = false;
  private done = false;
  private rect: DOMRect | null = null;
  private progressQueued = false;
  private destroyed = false;
  /** after the card opened: strokes are still absorbed until this long after the last finger lifts */
  private settleTimer: ReturnType<typeof setTimeout> | undefined;
  /** where touches are caught: by default the canvas, ideally the card around it (see constructor) */
  private target: HTMLElement;

  /**
   * `target`: the element that catches touches. A real finger often lands just outside the foil
   * (on the card's edge) and slides in; listening on the surrounding card lets that stroke count.
   */
  constructor(
    private canvas: HTMLCanvasElement,
    private paint: CoverPainter,
    public cfg: ScratchConfig,
    target?: HTMLElement,
  ) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D not supported');
    this.ctx = ctx;
    this.target = target ?? canvas;
    // the foil is for scratching only; around it (frame, legend) a vertical swipe still scrolls the
    // page while a sideways stroke starts scratching and carries on onto the foil
    canvas.style.touchAction = 'none';
    if (this.target !== canvas) this.target.style.touchAction = 'pan-y';
    const t = this.target;
    t.addEventListener('pointerdown', this.onDown);
    t.addEventListener('pointermove', this.onMove);
    t.addEventListener('pointerup', this.onUp);
    t.addEventListener('pointercancel', this.onUp);
    t.addEventListener('lostpointercapture', this.onUp);
    t.addEventListener('touchstart', this.onTouch, { passive: false });
    t.addEventListener('touchmove', this.onTouch, { passive: false });
    canvas.addEventListener('contextmenu', this.prevent);
    canvas.addEventListener('contextlost', this.onLost);
    canvas.addEventListener('contextrestored', this.onRestored);
  }

  /* A phone short of memory may drop a canvas's pixels: the foil would vanish without the card
     having been scratched. The owner hides the face meanwhile; the foil is repainted (with the
     strokes made so far) when the canvas comes back. */
  // (not cancelled: for a 2D canvas, cancelling "contextlost" tells the browser NOT to give it back —
  // the opposite of WebGL's convention)
  private onLost = () => {
    this.cfg.onContextLost?.(true);
  };

  private onRestored = () => {
    this.redraw();
    this.cfg.onContextLost?.(false);
  };

  get progress(): number {
    const c = this.cov;
    if (!c) return 0;
    return c.hasZones ? c.openCount / c.zones.length : c.area;
  }

  get isDone(): boolean {
    return this.done;
  }

  /** Every stroke so far (see `segments`: five numbers each), for keeping a half-scratched card. */
  get strokes(): readonly number[] {
    return this.segments;
  }

  /** Put back strokes kept from before (see `strokes`): the foil, the judgement and the zones that
   *  were open come back as they were, before the first paint. */
  restore(segments: readonly number[]) {
    if (this.done || !segments.length || segments.length % SEG !== 0) return;
    this.segments = segments.slice();
    this.started = true;
    if (this.w && this.h) this.redraw();
    this.queueProgress();
  }

  /**
   * Foil patches in CSS px, measured on a surface of size `w`×`h` (see ScratchCard). Set them before
   * the first resize and the foil is painted once, as patches; a later change repaints it (with the
   * strokes made so far).
   */
  setPatches(patches: readonly Patch[], w: number, h: number) {
    if (!w || !h) return;
    const next = patches.map((p) => ({ x: p.x / w, y: p.y / h, w: p.w / w, h: p.h / h, r: p.r / w, label: p.label }));
    const same =
      next.length === this.patchesN.length &&
      next.every((p, i) => {
        const q = this.patchesN[i];
        return Math.abs(p.x - q.x) * w < 0.5 && Math.abs(p.y - q.y) * h < 0.5 && Math.abs(p.w - q.w) * w < 0.5 && Math.abs(p.h - q.h) * h < 0.5 && p.label === q.label;
      });
    if (same) return;
    this.patchesN = next;
    if (this.w && this.h && !this.done) this.redraw();
  }

  private patches(): Patch[] {
    return this.patchesN.map((p) => ({ x: p.x * this.w, y: p.y * this.h, w: p.w * this.w, h: p.h * this.h, r: p.r * this.w, label: p.label }));
  }

  /** Key zones in CSS px of the current surface size (see ScratchCard, which measures them). */
  setZones(zones: Zone[]) {
    if (!this.w || !this.h) return;
    this.zonesN = zones.map((z) => ({ x: z.x / this.w, y: z.y / this.h, w: z.w / this.w, h: z.h / this.h }));
    if (this.zoneOpen.length !== zones.length) this.zoneOpen = zones.map(() => false);
    this.applyZones();
    this.queueProgress();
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
    this.redraw();
  }

  /** Paint a fresh cover and replay earlier strokes and opened zones (used after a resize). */
  private redraw() {
    const { ctx } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, this.w, this.h);
    if (this.done) return;
    this.paint(ctx, this.w, this.h, this.patches());
    this.cov = new CoverageGrid(this.w, this.h);
    const segs = this.segments;
    for (let i = 0; i < segs.length; i += SEG) {
      this.erase(segs[i] * this.w, segs[i + 1] * this.h, segs[i + 2] * this.w, segs[i + 3] * this.h, false, segs[i + 4] * this.w);
    }
    this.applyZones();
  }

  private applyZones() {
    const cov = this.cov;
    if (!cov) return;
    const zones = this.zonesN.map((z) => ({ x: z.x * this.w, y: z.y * this.h, w: z.w * this.w, h: z.h * this.h }));
    cov.setZones(zones, this.zoneOpen);
  }

  /** Remove the whole cover (tap-to-reveal, keyboard, or every key zone open).
   *  `silent` hides it without firing callbacks (the owner already knows). */
  complete(silent = false) {
    if (this.done) return;
    this.done = true;
    this.canvas.classList.add('scratch-done');
    // A finger still rubbing when the card opens keeps the card until it lifts (its last moves are
    // still held, see onMove). Let go of it mid-stroke and the rest of that stroke turns into a page
    // scroll that flings on release — and the browser spends the player's next tap (再来一张!) on
    // stopping that fling instead of clicking.
    if (this.pointers.size === 0) this.settle();
    if (silent) return;
    this.cfg.onStrokeEnd?.();
    this.cfg.onProgress?.(1);
    this.cfg.onComplete?.();
  }

  /**
   * After the card opens, people keep rubbing for a moment (they haven't noticed yet). If the card
   * were an ordinary scrolling part of the page by then, that rubbing would scroll it and fling on
   * release — and the browser would spend the next tap (on 再来一张) stopping the fling. So strokes
   * on the card are still absorbed for a moment after the opening stroke lifts (a fixed moment:
   * later touches don't extend it).
   */
  private settle() {
    clearTimeout(this.settleTimer);
    this.settleTimer = setTimeout(() => {
      if (this.pointers.size === 0 && !this.destroyed) this.release();
    }, SETTLE_MS);
  }

  /** The card goes back to being an ordinary part of the page: it scrolls, and taps reach what's under the foil. */
  private release() {
    clearTimeout(this.settleTimer);
    this.settleTimer = undefined;
    this.released = true;
    this.canvas.style.pointerEvents = 'none';
    this.target.style.touchAction = '';
  }
  private released = false;

  destroy() {
    this.destroyed = true;
    clearTimeout(this.settleTimer);
    const c = this.canvas;
    // release the bitmap right away (iOS caps total canvas memory)
    c.width = 0;
    c.height = 0;
    const t = this.target;
    t.removeEventListener('pointerdown', this.onDown);
    t.removeEventListener('pointermove', this.onMove);
    t.removeEventListener('pointerup', this.onUp);
    t.removeEventListener('pointercancel', this.onUp);
    t.removeEventListener('lostpointercapture', this.onUp);
    t.removeEventListener('touchstart', this.onTouch);
    t.removeEventListener('touchmove', this.onTouch);
    t.style.touchAction = '';
    c.removeEventListener('contextmenu', this.prevent);
    c.removeEventListener('contextlost', this.onLost);
    c.removeEventListener('contextrestored', this.onRestored);
  }

  private prevent = (e: Event) => e.preventDefault();

  /**
   * A touch on the foil belongs to the game: its touch events are cancelled, so the browser makes no
   * gestures of its own from it. touch-action alone keeps the page from moving, but a fast sideways
   * rub still starts an invisible "fling" in the browser — and the next tap (再来一张!) is spent on
   * stopping that fling instead of clicking. (Touches on the card around the foil are left alone:
   * a vertical swipe there scrolls the page. Tap-to-reveal mode needs its taps: left alone too.)
   */
  private onTouch = (e: TouchEvent) => {
    if (this.cfg.disabled || this.released) return;
    const on = e.target as Node | null;
    if (on === this.canvas) {
      e.preventDefault();
      return;
    }
    // an opened card still settling (see settle): rubbing anywhere on it is absorbed
    if (this.done && on instanceof Element && !on.closest('button, a, input, select, textarea')) e.preventDefault();
  };

  private local(e: PointerEvent) {
    const r = this.rect ?? this.canvas.getBoundingClientRect();
    const sx = r.width ? this.w / r.width : 1;
    const sy = r.height ? this.h / r.height : 1;
    return { x: (e.clientX - r.left) * sx, y: (e.clientY - r.top) * sy };
  }

  private onDown = (e: PointerEvent) => {
    if (this.done) {
      // opened, still settling (see settle): a new touch is absorbed (onTouch) — but it is not
      // followed, and it doesn't stretch the settling: the card lets go on time even while the player
      // keeps swiping on it, and a mouse released elsewhere can't leave it holding on
      if (!this.released && !(e.target instanceof Element && e.target.closest('button, a, input, select, textarea'))) e.preventDefault();
      return;
    }
    if (this.cfg.disabled) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    // buttons on the card (e.g. the rules button in its header) keep working as buttons
    if (e.target instanceof Element && e.target.closest('button, a, input, select, textarea')) return;
    e.preventDefault();
    try {
      this.target.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic events in tests may not be capturable */
    }
    this.rect = this.canvas.getBoundingClientRect();
    const p = this.local(e);
    if (this.pointers.size === 0) this.cfg.onStrokeStart?.();
    // touching alone scratches nothing: erasing starts once the finger actually rubs (see onMove)
    this.pointers.set(e.pointerId, { x: p.x, y: p.y, t: e.timeStamp, rubbing: false });
  };

  private onMove = (e: PointerEvent) => {
    const last = this.pointers.get(e.pointerId);
    if (!last) return;
    if (this.done) {
      e.preventDefault(); // the stroke that opened the card: held to the end, scratches nothing more
      return;
    }
    // locked while a finger was already down (e.g. another box of a 三选一 card was chosen)
    if (this.cfg.disabled) {
      this.onUp(e);
      return;
    }
    // a mouse with no button held is only hovering (its release was lost): never scratch on hover
    if (e.pointerType === 'mouse' && (e.buttons & 1) === 0) {
      this.onUp(e);
      return;
    }
    e.preventDefault();
    // map from where the foil is now: a card still sliding in moves under a finger that holds still
    this.rect = this.canvas.getBoundingClientRect();
    if (!last.rubbing) {
      const p = this.local(e);
      if (Math.hypot(p.x - last.x, p.y - last.y) < TAP_SLOP) return; // still just a touch
      last.rubbing = true;
    }
    if (!this.started && this.cfg.canStart && !this.cfg.canStart()) {
      this.onUp(e);
      return;
    }
    const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
    const list = events.length ? events : [e];
    let prev = last;
    let onFoil = false;
    for (const ev of list) {
      const p = this.local(ev);
      if (this.reachesFoil(prev.x, prev.y, p.x, p.y)) {
        onFoil = true;
        this.erase(prev.x, prev.y, p.x, p.y, true);
      }
      prev = { x: p.x, y: p.y, t: ev.timeStamp, rubbing: true };
    }
    const dt = Math.max(1, e.timeStamp - last.t);
    const dist = Math.hypot(prev.x - last.x, prev.y - last.y);
    this.pointers.set(e.pointerId, prev);
    // rubbing the card's frame or legend scratches nothing, so it gets no scratch feedback either
    if (!onFoil) return;
    if (!this.started) {
      this.started = true;
      this.cfg.onFirstScratch?.();
    }
    this.cfg.onStroke?.({ clientX: e.clientX, clientY: e.clientY, speed: dist / dt });
  };

  /** Does a brush stroke from (x0,y0) to (x1,y1) touch the foil at all (a patch of it, if it has patches)? */
  private reachesFoil(x0: number, y0: number, x1: number, y1: number) {
    const r = this.cfg.brush;
    const hits = (px: number, py: number, pw: number, ph: number) =>
      Math.max(x0, x1) >= px - r && Math.min(x0, x1) <= px + pw + r && Math.max(y0, y1) >= py - r && Math.min(y0, y1) <= py + ph + r;
    if (!this.patchesN.length) return hits(0, 0, this.w, this.h);
    return this.patchesN.some((p) => hits(p.x * this.w, p.y * this.h, p.w * this.w, p.h * this.h));
  }

  private onUp = (e: PointerEvent) => {
    if (!this.pointers.delete(e.pointerId)) return;
    if (this.pointers.size === 0) {
      this.rect = null;
      if (this.done) this.settle(); // the last finger lifted: a moment's calm, then the card lets go
      else this.cfg.onStrokeEnd?.();
    }
  };

  private erase(x0: number, y0: number, x1: number, y1: number, record: boolean, radius = this.cfg.brush) {
    const { ctx } = this;
    const r = radius;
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
    if (record) this.segments.push(x0 / this.w, y0 / this.h, x1 / this.w, y1 / this.h, r / this.w);
    this.cov?.markCapsule(x0, y0, x1, y1, r);
    if (record) this.queueProgress();
  }

  private queueProgress() {
    if (this.progressQueued) return;
    this.progressQueued = true;
    requestAnimationFrame(() => {
      this.progressQueued = false;
      if (this.done || this.destroyed) return;
      const cov = this.cov;
      if (!cov) return;
      if (cov.hasZones) {
        for (const i of cov.dueZones(this.cfg.threshold)) {
          cov.openZone(i);
          this.zoneOpen[i] = true;
          this.cfg.onZoneOpen?.(i, cov.zones[i]);
        }
        this.cfg.onProgress?.(this.progress);
        if (cov.allOpen() || cov.area >= SAFETY_AREA) this.complete();
      } else {
        this.cfg.onProgress?.(cov.area);
        if (cov.area >= this.cfg.threshold) this.complete();
      }
    });
  }
}
