import { useEffect, useRef, useState } from 'react';
import { formatMultiplier, formatNumber } from '../../game/format';
import { useStore } from '../../game/store';

/** "Now" for rendering: the clock as of the last tick (keeps render pure; countdowns refresh with the tick).
 *  It is the same clock the game's actions use — not the game's own never-backwards clock, which
 *  would freeze countdowns (and show buttons whose action then refuses) after the device clock is set back. */
export function useGameNow(): number {
  return useStore((s) => s.ui.now);
}

export function useFmt() {
  const style = useStore((s) => s.settings.numberFormat);
  return (n: number) => formatNumber(n, style);
}

/** Multipliers (×1.69, ×2.56 …): two decimals while small, the chosen number format once big. */
export function useMult() {
  const style = useStore((s) => s.settings.numberFormat);
  return (n: number) => formatMultiplier(n, style);
}

export function Num({ value, className }: { value: number; className?: string }) {
  const fmt = useFmt();
  return <span className={`num ${className ?? ''}`}>{fmt(value)}</span>;
}

/** A change of at most this share of the new value is a "tick" and is shown at once. */
const SMALL_STEP = 0.05;

/** Number that glides toward its target (used for the coin counter and win amounts). */
export function AnimatedNumber({ value, className, duration = 450 }: { value: number; className?: string; duration?: number }) {
  const fmt = useFmt();
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  const start = useRef(0);
  const target = useRef(value);
  const raf = useRef(0);
  const shownRef = useRef(value);

  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  useEffect(() => {
    if (value === target.current) return;
    // a glide in progress simply aims at the new value (restarting it on every tick would never let it end)
    if (raf.current) {
      target.current = value;
      return;
    }
    target.current = value;
    // big jumps glide; the steady trickle of income just follows, with no animation running: a glide
    // on every tick would keep the page drawing at full frame rate for as long as it is open (battery)
    const small = Math.abs(value - shownRef.current) <= Math.abs(value) * SMALL_STEP;
    from.current = shownRef.current;
    start.current = performance.now();
    const step = (now: number) => {
      const t = small ? 1 : Math.min(1, (now - start.current) / duration);
      const e = 1 - (1 - t) ** 3;
      const v = from.current + (target.current - from.current) * e;
      shownRef.current = v;
      setShown(v);
      raf.current = t < 1 ? requestAnimationFrame(step) : 0;
    };
    raf.current = requestAnimationFrame(step);
  }, [value, duration]);

  return <span className={`num ${className ?? ''}`}>{fmt(shown)}</span>;
}
