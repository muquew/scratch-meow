import { useEffect, useRef, useState } from 'react';
import { formatNumber } from '../../game/format';
import { useStore } from '../../game/store';

/** "Now" for rendering: the game clock, advanced on every tick (keeps render pure; countdowns refresh with the tick). */
export function useGameNow(): number {
  return useStore((s) => s.game.lastSeen);
}

export function useFmt() {
  const style = useStore((s) => s.settings.numberFormat);
  return (n: number) => formatNumber(n, style);
}

export function Num({ value, className }: { value: number; className?: string }) {
  const fmt = useFmt();
  return <span className={`num ${className ?? ''}`}>{fmt(value)}</span>;
}

/** Number that glides toward its target (used for the coin counter and win amounts). */
export function AnimatedNumber({ value, className, duration = 450 }: { value: number; className?: string; duration?: number }) {
  const fmt = useFmt();
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  const start = useRef(0);
  const target = useRef(value);
  const raf = useRef(0);
  const shownRef = useRef(value);

  useEffect(() => {
    if (value === target.current) return;
    // big jumps animate; tiny tick increments just follow
    from.current = shownRef.current;
    target.current = value;
    start.current = performance.now();
    cancelAnimationFrame(raf.current);
    const step = (now: number) => {
      const t = Math.min(1, (now - start.current) / duration);
      const e = 1 - (1 - t) ** 3;
      const v = from.current + (target.current - from.current) * e;
      shownRef.current = v;
      setShown(v);
      if (t < 1) raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf.current);
  }, [value, duration]);

  return <span className={`num ${className ?? ''}`}>{fmt(shown)}</span>;
}
