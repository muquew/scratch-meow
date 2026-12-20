import { useMemo, useState, type CSSProperties } from 'react';
import { foilPainter } from '../engine/foil';
import { ScratchCard } from '../ui/components/ScratchCard';
import { templateById, themeById } from './templates';
import type { GiftPayload } from './codec';

/** The scratchable surprise card used by the editor preview and the receiver page. */
export function GiftCard({
  payload,
  onReveal,
  round = 0,
  tapReveal = false,
  pickIndex,
}: {
  payload: GiftPayload;
  onReveal?(choice: string | null): void;
  /** bump to get a fresh cover (and a fresh random draw) */
  round?: number;
  tapReveal?: boolean;
  /** force a particular option (tests / preview); otherwise random per round */
  pickIndex?: number;
}) {
  const theme = themeById(payload.th);
  const tpl = templateById(payload.t);
  const [revealed, setRevealed] = useState(false);
  // a new round, or new cover text / colours in the editor, puts a fresh cover on
  const coverKey = `${round}|${payload.c}|${payload.th}`;
  const [lastKey, setLastKey] = useState(coverKey);
  if (coverKey !== lastKey) {
    setLastKey(coverKey);
    setRevealed(false);
  }
  const choice = useMemo(() => {
    if (!payload.o?.length) return null;
    const i = pickIndex ?? Math.floor(Math.random() * payload.o.length);
    return payload.o[i % payload.o.length];
    // a new draw every round
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round, payload.o?.join('|'), pickIndex]);
  const painter = useMemo(
    () => foilPainter({ kind: payload.th === 'gold' ? 'gold' : payload.th === 'violet' || payload.th === 'night' ? 'holo' : 'silver', label: payload.c, seed: round + 3 }),
    [payload.c, payload.th, round],
  );
  const style = { '--gift-paper': theme.paper, '--gift-accent': theme.accent, '--gift-ink': theme.ink } as CSSProperties;

  return (
    <div className="giftcard" style={style} data-testid="gift-card">
      <div className="gc-head">
        {payload.to ? `给 ${payload.to} 的` : '一张'}
        {tpl.mode === 'random' ? '随机签' : '刮刮卡'}
      </div>
      <div className="gc-area">
        <ScratchCard
          key={coverKey}
          painter={painter}
          brushFraction={0.09}
          threshold={0.5}
          revealed={revealed}
          tapReveal={tapReveal}
          showHint
          hintText={tapReveal ? '轻点揭晓 👆' : '👆 刮开看看'}
          onReveal={() => {
            setRevealed(true);
            onReveal?.(choice);
          }}
        >
          <div className="gc-face" data-testid="gift-face">
            {payload.e && <div className="e">{payload.e}</div>}
            <div className="h">{choice ?? payload.h}</div>
            {payload.m && <div className="m">{payload.m}</div>}
          </div>
        </ScratchCard>
      </div>
      {payload.fr && <div className="gc-foot">—— {payload.fr}</div>}
    </div>
  );
}
