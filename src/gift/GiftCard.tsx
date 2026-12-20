import { useMemo, useRef, useState, type CSSProperties } from 'react';
import { foilPainter } from '../engine/foil';
import { seeded } from '../game/rng';
import { ScratchCard } from '../ui/components/ScratchCard';
import { templateById, themeById } from './templates';
import type { GiftPayload } from './codec';

const SESSION_SEED = Math.floor(Math.random() * 2 ** 31);

/** Random-looking option index for a round, stable while the page is open. */
function drawIndex(round: number, n: number): number {
  return Math.floor(seeded(SESSION_SEED + round * 7919)() * n);
}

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
  // a new draw every round: a per-page-load seed mixed with the round keeps render pure
  const options = payload.o;
  const choice = options?.length ? options[(pickIndex ?? drawIndex(round, options.length)) % options.length] : null;
  const painter = useMemo(
    () => foilPainter({ kind: payload.th === 'gold' ? 'gold' : payload.th === 'violet' || payload.th === 'night' ? 'holo' : 'silver', label: payload.c, seed: round + 3 }),
    [payload.c, payload.th, round],
  );
  const style = { '--gift-paper': theme.paper, '--gift-accent': theme.accent, '--gift-ink': theme.ink } as CSSProperties;
  const cardRef = useRef<HTMLDivElement>(null);

  return (
    <div className="giftcard" style={style} data-testid="gift-card" ref={cardRef}>
      <div className="gc-head">
        {payload.to ? `给 ${payload.to} 的` : '一张'}
        {tpl.mode === 'random' ? '随机签' : '刮刮卡'}
      </div>
      <div className="gc-area">
        <ScratchCard
          key={coverKey}
          touchTarget={cardRef}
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
            {payload.e && (
              <div className="e" data-zone>
                {payload.e}
              </div>
            )}
            <div className="h" data-zone>
              {choice ?? payload.h}
            </div>
            {payload.m && (
              <div className="m" data-zone>
                {payload.m}
              </div>
            )}
          </div>
        </ScratchCard>
      </div>
      {payload.fr && <div className="gc-foot">—— {payload.fr}</div>}
    </div>
  );
}
