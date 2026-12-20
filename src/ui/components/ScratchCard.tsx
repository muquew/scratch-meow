import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ScratchSurface, type CoverPainter, type Zone } from '../../engine/scratch';
import { sfx } from '../../engine/audio';
import { fx } from '../../engine/fx';
import { hapticStrokeEnd, hapticStrokeStart, hapticTick } from '../../platform/native';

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
  className?: string;
  children: ReactNode;
  label?: string;
}

/**
 * Key zones = elements of the face marked `data-zone` (each symbol, number, amount…), measured in
 * the cover's own coordinates. Layout sizes are used, so the card's entry animation can't skew them.
 */
function measureZones(wrap: HTMLElement): Zone[] {
  const box = wrap.getBoundingClientRect();
  const scale = wrap.offsetWidth ? box.width / wrap.offsetWidth : 1;
  return [...wrap.querySelectorAll<HTMLElement>('[data-zone]')].map((el) => {
    const r = el.getBoundingClientRect();
    return {
      x: (r.left - box.left) / scale - wrap.clientLeft,
      y: (r.top - box.top) / scale - wrap.clientTop,
      w: r.width / scale,
      h: r.height / scale,
    };
  });
}

/**
 * A face (children) under a scratchable foil. Remount with a new `key` for a new card.
 * Display layer: the foil canvas. Judgement layer: the face's `data-zone` elements — each pops
 * open when scratched past the threshold, and the card opens when all of them are open.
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
  const [hint, setHint] = useState(!!props.showHint);
  // Only a card that is already revealed when it mounts skips the cover; one revealed while
  // mounted keeps its (faded-out) canvas so the fade can play.
  const [coverless] = useState(props.revealed);
  // canvas unavailable (e.g. out of canvas memory): fall back to a tap-to-reveal veil
  const [noCanvas, setNoCanvas] = useState(false);

  useEffect(() => {
    if (coverless || !canvas.current || !wrap.current) return;
    let travelled = 0;
    let lastFlake = 0;
    const el = wrap.current;
    let s: ScratchSurface;
    try {
      s = new ScratchSurface(canvas.current, props.painter, {
        brush: 20,
        threshold: props.threshold,
        disabled: props.disabled,
        onFirstScratch: () => {
          setHint(false);
          cb.current.onFirstScratch?.();
        },
        onStrokeStart: hapticStrokeStart,
        onStroke: ({ clientX, clientY, speed }) => {
          setScratching(true);
          sfx.scratch(speed);
          travelled += speed * 16;
          if (travelled > 26) {
            travelled = 0;
            hapticTick();
          }
          const now = performance.now();
          if (now - lastFlake > 28) {
            lastFlake = now;
            fx.flakes(clientX, clientY, 2 + Math.round(Math.min(3, speed * 2)), cb.current.gold);
          }
        },
        onStrokeEnd: () => {
          setScratching(false);
          sfx.scratchStop();
          hapticStrokeEnd();
        },
        onZoneOpen: (_i, z) => {
          sfx.pop();
          hapticTick();
          const c = canvas.current?.getBoundingClientRect();
          if (!c || !el.clientWidth) return;
          const k = c.width / el.clientWidth;
          const cx = c.left + (z.x + z.w / 2) * k;
          const cy = c.top + (z.y + z.h / 2) * k;
          fx.flakes(cx - (z.w * k) / 4, cy, 4, cb.current.gold);
          fx.flakes(cx + (z.w * k) / 4, cy, 4, cb.current.gold);
        },
        onComplete: () => {
          sfx.scratchStop();
          hapticStrokeEnd();
          cb.current.onReveal();
        },
      });
    } catch {
      // the canvas could not be created (e.g. out of canvas memory): fall back to tap-to-reveal
      // oxlint-disable-next-line react/set-state-in-effect
      setNoCanvas(true);
      return;
    }
    surface.current = s;
    // a card that can't be scratched must not swallow page scrolling
    if (props.disabled) canvas.current.style.touchAction = 'pan-y';
    // layout size (not the transformed on-screen box): unaffected by the card's entry animation
    const fit = () => {
      s.cfg.brush = Math.max(12, el.clientWidth * cb.current.brushFraction);
      s.resize(el.clientWidth, el.clientHeight);
      s.setZones(measureZones(el));
    };
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    fit();
    return () => {
      ro.disconnect();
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

  useEffect(() => {
    const s = surface.current;
    if (!s) return;
    s.cfg.threshold = props.threshold;
    s.cfg.disabled = props.disabled;
    if (wrap.current) s.cfg.brush = Math.max(12, wrap.current.clientWidth * props.brushFraction);
  }, [props.threshold, props.disabled, props.brushFraction]);

  const revealNow = () => {
    if (props.revealed || props.disabled) return;
    setHint(false);
    if (surface.current) surface.current.complete();
    else if (noCanvas) cb.current.onReveal();
  };

  const tap = () => {
    sfx.unlock();
    if (props.tapReveal || noCanvas) revealNow();
  };

  return (
    <div
      ref={wrap}
      className={`scratch-wrap ${props.className ?? ''} ${props.disabled ? 'locked' : ''} ${scratching ? 'is-scratching' : ''}`}
      onPointerDown={() => sfx.unlock()}
      onClick={tap}
      role={props.revealed || props.disabled ? undefined : 'button'}
      aria-label={props.revealed ? undefined : props.label ?? (props.tapReveal || noCanvas ? '轻点揭晓' : '用手指刮开涂层')}
      tabIndex={props.revealed || props.disabled ? -1 : 0}
      onKeyDown={(e) => {
        if (!props.revealed && !props.disabled && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          revealNow();
        }
      }}
    >
      {props.children}
      {!coverless && !noCanvas && <canvas ref={canvas} className="cover" data-testid="scratch-cover" />}
      {noCanvas && !props.revealed && <div className="cover veil">轻点揭晓</div>}
      {!props.revealed && hint && !props.disabled && <div className="hint-hand">{props.hintText ?? (props.tapReveal ? '轻点揭晓 👆' : '👆 用手指来回刮')}</div>}
    </div>
  );
}
