import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { ScratchSurface, type CoverPainter, type Patch, type Zone } from '../../engine/scratch';
import { sfx } from '../../engine/audio';
import { fx } from '../../engine/fx';
import { hapticStrokeEnd, hapticStrokeStart, hapticTick } from '../../platform/native';
import { forgetStrokes, loadStrokes, saveStrokes } from '../../engine/strokeMemory';
import { t } from '../../i18n';

interface Props {
  painter: CoverPainter;
  /** brush radius as a fraction of the area's width */
  brushFraction: number;
  threshold: number;
  /** show the face without any cover (already revealed) */
  revealed: boolean;
  /** accessibility mode: a tap removes the whole cover */
  tapReveal?: boolean;
  disabled?: boolean;
  gold?: boolean;
  showHint?: boolean;
  hintText?: string;
  onReveal(): void;
  onFirstScratch?(): void;
  /** asked synchronously before the first erase or a tap-reveal: false = this card may not be opened now */
  canStart?(): boolean;
  /** a key zone has just been scratched open enough to count: its `data-zone` key ('' when unnamed) */
  onZoneOpen?(key: string): void;
  className?: string;
  children: ReactNode;
  label?: string;
  /** the element around the foil that catches touches (so strokes may start just outside it) */
  touchTarget?: RefObject<HTMLElement | null>;
  /** keep this card's strokes under this key: a card left half-scratched comes back that way */
  memoryKey?: string;
}

/**
 * Key zones = elements of the face marked `data-zone` (each symbol, number, amount…), measured in
 * the cover's own coordinates. Layout sizes are used, so the card's entry animation can't skew them.
 */
/** Judgement boxes are a little smaller than what is drawn: fonts pad every glyph with blank space. */
const ZONE_INSET = 0.06;

/**
 * Layout position of `el` inside `wrap`'s padding box, from offsetLeft/offsetTop — immune to CSS
 * transforms, so a card still sliding/tilting in (entry animation) is measured exactly.
 */
function layoutBox(el: HTMLElement, wrap: HTMLElement): { x: number; y: number; w: number; h: number } | null {
  let x = 0;
  let y = 0;
  let node: HTMLElement | null = el;
  while (node && node !== wrap) {
    x += node.offsetLeft;
    y += node.offsetTop;
    const parent = node.offsetParent as HTMLElement | null;
    if (parent && parent !== wrap) {
      x += parent.clientLeft;
      y += parent.clientTop;
    }
    node = parent;
  }
  return node === wrap ? { x, y, w: el.offsetWidth, h: el.offsetHeight } : null;
}

/** null while the face can't be measured (e.g. hidden, zero-sized): keep the boxes measured before. */
function measureZones(wrap: HTMLElement): Zone[] | null {
  if (!wrap.clientWidth || !wrap.clientHeight) return null;
  const zones: Zone[] = [];
  for (const el of wrap.querySelectorAll<HTMLElement>('[data-zone]')) {
    let b = layoutBox(el, wrap);
    if (!b) {
      // unusual nesting: fall back to on-screen boxes, scaled back to layout size
      const box = wrap.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      const scale = wrap.offsetWidth ? box.width / wrap.offsetWidth : 1;
      b = { x: (r.left - box.left) / scale - wrap.clientLeft, y: (r.top - box.top) / scale - wrap.clientTop, w: r.width / scale, h: r.height / scale };
    }
    if (b.w < 1 || b.h < 1) return null;
    zones.push({ x: b.x + b.w * ZONE_INSET, y: b.y + b.h * ZONE_INSET, w: b.w * (1 - 2 * ZONE_INSET), h: b.h * (1 - 2 * ZONE_INSET) });
  }
  return zones;
}

/**
 * Foil patches = elements of the face marked `data-foil` (a real ticket's separate scratch areas:
 * 中奖号码, 我的号码, a 倍数 box…), measured like the zones. None: the foil covers the whole face.
 */
function measurePatches(wrap: HTMLElement): Patch[] | null {
  if (!wrap.clientWidth || !wrap.clientHeight) return null;
  const out: Patch[] = [];
  for (const el of wrap.querySelectorAll<HTMLElement>('[data-foil]')) {
    const b = layoutBox(el, wrap);
    if (!b || b.w < 1 || b.h < 1) return null;
    const rad = getComputedStyle(el).borderTopLeftRadius;
    const r = rad.endsWith('%') ? (Math.min(b.w, b.h) * parseFloat(rad)) / 100 : parseFloat(rad) || 0;
    out.push({ ...b, r, label: el.dataset.foil ?? '' });
  }
  return out;
}

/**
 * A face (children) under a scratchable foil. Remount with a new `key` for a new card.
 * Display layer: the foil canvas — only the player's strokes erase it. Judgement layer: the face's
 * `data-zone` boxes around the key information; once every one is scratched enough, the card
 * counts as scratched and the rest of the foil fades out.
 */
export function ScratchCard(props: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const surface = useRef<ScratchSurface | null>(null);
  const cb = useRef(props);
  useLayoutEffect(() => {
    cb.current = props;
  });
  const [scratching, setScratching] = useState(false);
  // a card that was already partly scratched shows no "scratch here" hint when it comes back
  const [hint, setHint] = useState(() => !!props.showHint && !(props.memoryKey && loadStrokes(props.memoryKey)));
  // Only a card that is already revealed when it mounts skips the cover; one revealed while
  // mounted keeps its (faded-out) canvas so the fade can play.
  const [coverless] = useState(props.revealed);
  // canvas unavailable (e.g. out of canvas memory): fall back to a tap-to-reveal veil
  const [noCanvas, setNoCanvas] = useState(false);
  // the canvas's pixels were dropped for a while: the face stays hidden until the foil is back
  const [lost, setLost] = useState(false);

  useEffect(() => {
    if (coverless || !canvas.current || !wrap.current) return;
    const memoryKey = props.memoryKey;
    let travelled = 0;
    let lastFlake = 0;
    const el = wrap.current;
    let s: ScratchSurface;
    try {
      s = new ScratchSurface(canvas.current, props.painter, {
        brush: 20,
        threshold: props.threshold,
        // in tap-to-reveal mode strokes step aside so the tap reaches the card
        disabled: props.disabled || props.tapReveal,
        canStart: () => cb.current.canStart?.() ?? true,
        onFirstScratch: () => {
          setHint(false);
          cb.current.onFirstScratch?.();
        },
        // zones are measured in DOM order, so index i is the i-th [data-zone] element of the face
        onZoneOpen: (i) => {
          const el = wrap.current?.querySelectorAll<HTMLElement>('[data-zone]')[i];
          cb.current.onZoneOpen?.(el?.dataset.zone ?? '');
        },
        onStrokeStart: () => {
          hapticStrokeStart();
          // emoji fonts can finish loading after the first measure: refresh the boxes as a stroke begins
          const zones = measureZones(el);
          if (zones) s.setZones(zones);
          const patches = measurePatches(el);
          if (patches) s.setPatches(patches, el.clientWidth, el.clientHeight);
        },
        onStroke: ({ clientX, clientY, speed }) => {
          setScratching(true);
          sfx.scratch(speed);
          travelled += speed * 16;
          if (travelled > 26) {
            travelled = 0;
            hapticTick();
          }
          const now = performance.now();
          // a pinch of flakes every few frames looks the same as a handful every frame, at a fraction of the cost
          if (now - lastFlake > 45) {
            lastFlake = now;
            fx.flakes(clientX, clientY, 2 + Math.round(Math.min(3, speed * 2)), cb.current.gold);
          }
        },
        onStrokeEnd: () => {
          setScratching(false);
          sfx.scratchStop();
          hapticStrokeEnd();
          if (memoryKey && !s.isDone) saveStrokes(memoryKey, s.strokes);
        },
        onContextLost: (l) => setLost(l),
        onComplete: () => {
          sfx.scratchStop();
          hapticStrokeEnd();
          if (memoryKey) forgetStrokes(memoryKey);
          cb.current.onReveal();
        },
      }, props.disabled ? undefined : props.touchTarget?.current ?? undefined);
    } catch {
      // the canvas could not be created (e.g. out of canvas memory): fall back to tap-to-reveal
      // oxlint-disable-next-line react/set-state-in-effect
      setNoCanvas(true);
      return;
    }
    surface.current = s;
    const kept = memoryKey ? loadStrokes(memoryKey) : null;
    if (kept) s.restore(kept);
    // the page closing or going to the background mid-stroke keeps that stroke too
    const keep = () => {
      if (memoryKey && !s.isDone && s.strokes.length) saveStrokes(memoryKey, s.strokes);
    };
    window.addEventListener('pagehide', keep);
    document.addEventListener('visibilitychange', keep);
    // layout size (not the transformed on-screen box): unaffected by the card's entry animation
    const fit = () => {
      // hidden or collapsed: nothing to fit (and nothing must be judged against a zero-sized face)
      if (!el.clientWidth || !el.clientHeight) return;
      s.cfg.brush = Math.max(12, el.clientWidth * cb.current.brushFraction);
      // the patches first, so the foil is painted once, in its patches
      const patches = measurePatches(el);
      if (patches) s.setPatches(patches, el.clientWidth, el.clientHeight);
      s.resize(el.clientWidth, el.clientHeight);
      const zones = measureZones(el);
      if (zones) s.setZones(zones);
    };
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    fit();
    let alive = true;
    void document.fonts?.ready.then(() => {
      const zones = alive ? measureZones(el) : null;
      if (zones) s.setZones(zones);
      const patches = alive ? measurePatches(el) : null;
      if (patches) s.setPatches(patches, el.clientWidth, el.clientHeight);
    });
    return () => {
      alive = false;
      ro.disconnect();
      // leaving mid-card (another tab, a pending card swapped in): keep how far it was scratched
      keep();
      window.removeEventListener('pagehide', keep);
      document.removeEventListener('visibilitychange', keep);
      s.destroy();
      surface.current = null;
      sfx.scratchStop();
      hapticStrokeEnd();
    };
    // painter/threshold are fixed for a card's lifetime (remount via key for a new card)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // revealed from outside (e.g. state restored) — hide the cover without firing callbacks
  useEffect(() => {
    if (props.revealed && surface.current && !surface.current.isDone) surface.current.complete(true);
  }, [props.revealed]);

  // once revealed, the foil (or the fallback veil) stops being a control or goes away: a keyboard
  // user's focus stays on the card instead of dropping back to the top of the page
  useLayoutEffect(() => {
    if (!props.revealed || !wrap.current) return;
    const a = document.activeElement;
    if (a && wrap.current.contains(a) && a !== wrap.current) wrap.current.focus({ preventScroll: true });
  }, [props.revealed]);

  useEffect(() => {
    const s = surface.current;
    if (!s) return;
    s.cfg.threshold = props.threshold;
    s.cfg.disabled = props.disabled || props.tapReveal;
    // a foil that takes no strokes (locked, or tap-to-reveal mode) must not swallow page scrolling
    if (canvas.current && !s.isDone) canvas.current.style.touchAction = s.cfg.disabled ? 'pan-y' : 'none';
    if (wrap.current) s.cfg.brush = Math.max(12, wrap.current.clientWidth * props.brushFraction);
  }, [props.threshold, props.disabled, props.tapReveal, props.brushFraction]);

  const revealNow = () => {
    if (props.revealed || props.disabled || (props.canStart && !props.canStart())) return;
    setHint(false);
    // the fallback veil disappears on reveal: hand its focus to the card first
    if (wrap.current?.contains(document.activeElement) && document.activeElement !== wrap.current) wrap.current.focus({ preventScroll: true });
    if (surface.current) surface.current.complete();
    else if (noCanvas) cb.current.onReveal();
  };

  const tap = () => {
    sfx.unlock();
    if (props.tapReveal || noCanvas) revealNow();
  };

  // The foil itself is the control (keyboard: Enter reveals). It sits beside the face, not around
  // it, so the hidden answer is never part of the control's name — not even for voice control.
  const live = !props.revealed && !props.disabled;
  const control = {
    role: live ? 'button' : undefined,
    'aria-label': live ? props.label ?? (props.tapReveal || noCanvas ? t('轻点揭晓') : t('用手指刮开涂层')) : undefined,
    tabIndex: live ? 0 : -1,
    onKeyDown: (e: KeyboardEvent) => {
      if (live && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        revealNow();
      }
    },
  };
  return (
    <div
      ref={wrap}
      className={`scratch-wrap ${props.className ?? ''} ${props.disabled ? 'locked' : ''} ${scratching ? 'is-scratching' : ''} ${lost && !props.revealed ? 'lost' : ''}`}
      onPointerDown={() => sfx.unlock()}
      onClick={tap}
      tabIndex={-1}
      data-testid="scratch-wrap"
    >
      {/* what's under the foil stays out of screen readers until it is revealed — no spoilers */}
      <div className="scratch-content" aria-hidden={props.revealed ? undefined : true}>
        {props.children}
      </div>
      {!coverless && !noCanvas && <canvas ref={canvas} className="cover" data-testid="scratch-cover" {...control} />}
      {noCanvas && !props.revealed && (
        <div
          className="cover veil"
          {...control}
        >
          {t('轻点揭晓')}
        </div>
      )}
      {!props.revealed && hint && !props.disabled && <div className="hint-hand" aria-hidden>{props.hintText ?? (props.tapReveal ? t('轻点揭晓 👆') : t('👆 用手指来回刮'))}</div>}
    </div>
  );
}
