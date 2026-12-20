import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ScratchSurface, type CoverPainter } from '../../engine/scratch';
import { sfx } from '../../engine/audio';
import { fx } from '../../engine/fx';
import { hapticTick } from '../../platform/native';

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

/** A face (children) under a scratchable foil. Remount with a new `key` for a new card. */
export function ScratchCard(props: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const surface = useRef<ScratchSurface | null>(null);
  const cb = useRef(props);
  cb.current = props;
  const [scratching, setScratching] = useState(false);
  const [hint, setHint] = useState(!!props.showHint);
  // Only a card that is already revealed when it mounts skips the cover; one revealed while
  // mounted keeps its (faded-out) canvas so the fade can play.
  const [coverless] = useState(props.revealed);

  useEffect(() => {
    if (coverless || !canvas.current || !wrap.current) return;
    let travelled = 0;
    let lastFlake = 0;
    const s = new ScratchSurface(canvas.current, props.painter, {
      brush: 20,
      threshold: props.threshold,
      disabled: props.disabled,
      onFirstScratch: () => {
        setHint(false);
        cb.current.onFirstScratch?.();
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
        if (now - lastFlake > 28) {
          lastFlake = now;
          fx.flakes(clientX, clientY, 2 + Math.round(Math.min(3, speed * 2)), cb.current.gold);
        }
      },
      onStrokeEnd: () => {
        setScratching(false);
        sfx.scratchStop();
      },
      onComplete: () => {
        sfx.scratchStop();
        cb.current.onReveal();
      },
    });
    surface.current = s;
    const el = wrap.current;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      s.cfg.brush = Math.max(12, r.width * cb.current.brushFraction);
      s.resize(r.width, r.height);
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      s.destroy();
      surface.current = null;
      sfx.scratchStop();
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
    const r = wrap.current?.getBoundingClientRect();
    if (r) s.cfg.brush = Math.max(12, r.width * props.brushFraction);
  }, [props.threshold, props.disabled, props.brushFraction]);

  const tap = () => {
    sfx.unlock();
    if (!props.tapReveal || props.disabled || props.revealed) return;
    setHint(false);
    surface.current?.complete();
  };

  return (
    <div
      ref={wrap}
      className={`scratch-wrap ${props.className ?? ''} ${props.disabled ? 'locked' : ''} ${scratching ? 'is-scratching' : ''}`}
      onPointerDown={() => sfx.unlock()}
      onClick={tap}
      role={props.revealed || props.disabled ? undefined : 'button'}
      aria-label={props.revealed ? undefined : props.label ?? (props.tapReveal ? '轻点揭晓' : '用手指刮开涂层')}
      tabIndex={props.revealed || props.disabled ? -1 : 0}
      onKeyDown={(e) => {
        if (!props.revealed && !props.disabled && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          surface.current?.complete();
        }
      }}
    >
      {props.children}
      {!coverless && <canvas ref={canvas} className="cover" data-testid="scratch-cover" />}
      {!props.revealed && hint && !props.disabled && <div className="hint-hand">{props.hintText ?? (props.tapReveal ? '轻点揭晓 👆' : '👆 用手指来回刮')}</div>}
    </div>
  );
}
