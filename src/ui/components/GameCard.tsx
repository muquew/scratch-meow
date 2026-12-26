import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { LEVEL_NAMES } from '../../game/config';
import { tierDef } from '../../game/economy';
import { useStore } from '../../game/store';
import type { CardInstance } from '../../game/state';
import type { RevealSummary } from '../../game/bus';
import { foilPainter } from '../../engine/foil';
import { provenWins } from '../../game/layouts';
import { sfx } from '../../engine/audio';
import { hapticSuccess } from '../../platform/native';
import { ScratchCard } from './ScratchCard';
import { lang, t } from '../../i18n';
import { CoinIcon } from './Icon';
import { useFmt, useMult } from './Num';
import { Face, FaceOpen, Legend, TicketFooter } from './Faces';

interface Props {
  card: CardInstance;
  result: RevealSummary | null;
  brushFraction: number;
  threshold: number;
  tapReveal: boolean;
  showHint: boolean;
  onReveal(): void;
  enter?: boolean;
}

/*
 * Two words whose English depends on where they sit, so it can't come from the dictionary by their
 * Chinese key: the stamp on a winning card (中奖 is also the prize level "Medium"), and the sash
 * across a special card's corner, which has room for one short word only (a longer one runs over the
 * card's 「?」; elsewhere 金卡 / 福袋 are "Golden card" / "Lucky bag").
 */
const sealText = () => (lang() === 'en' ? 'WIN' : '中奖');
function sashText(kind: CardInstance['kind']): string | null {
  const en = lang() === 'en';
  if (kind === 'golden') return en ? 'Golden' : '金卡';
  if (kind === 'daily') return en ? 'Daily' : '福袋';
  return kind === 'free' ? t('免费') : null;
}

/** Title row shared by a bought card and the card shown before buying. */
export function CardHead({ tier, price, kindLabel }: { tier: number; price: number; kindLabel?: string | null }) {
  const fmt = useFmt();
  const def = tierDef(tier);
  const openModal = useStore((s) => s.openModal);
  return (
    <div className="gcard-head">
      <span style={{ fontSize: 30, lineHeight: 1 }}>{def.icon}</span>
      <div>
        <div className="title">{t(def.name)}</div>
        <div className="slogan">{t(def.slogan)}</div>
      </div>
      {!kindLabel && (
        <div className="price">
          {t('每张')}
          <b className="num">{fmt(price)}</b>
        </div>
      )}
      <button className="rules-btn" aria-label={t('{name} 玩法与奖级', { name: t(def.name) })} onClick={() => openModal({ kind: 'rules', tier })} data-testid="rules-btn">
        ?
      </button>
    </div>
  );
}

/** Memoised: only re-renders when the card itself (or its result) changes, not on every game tick. */
export const GameCard = memo(function GameCard({ card, result, brushFraction, threshold, tapReveal, showHint, onReveal, enter }: Props) {
  const def = tierDef(card.tier);
  // zones scratched open so far: the open part of the ticket (bingo board, word list) follows them
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
  const onZoneOpen = useCallback((key: string) => {
    if (key) setOpened((prev) => new Set(prev).add(key));
  }, []);
  // a win already scratched into view (a matching number, three alike…) shows at once — the rest of
  // the card can still be scratched for more
  const proven = useMemo(() => {
    const p = provenWins(card.layout, opened);
    return { cells: new Set(p.cells), lines: new Set(p.lines) };
  }, [card.layout, opened]);
  const seenWin = proven.cells.size > 0;
  const mountedAt = useRef(0);
  useEffect(() => {
    mountedAt.current = performance.now();
  }, []);
  useEffect(() => {
    // the moment it is spotted (not when a half-scratched card comes back already showing it)
    if (!seenWin || card.revealed || !mountedAt.current || performance.now() - mountedAt.current < 400) return;
    sfx.sparkle();
    hapticSuccess(false);
  }, [seenWin, card.revealed]);
  const sealed = card.revealed ? card.level > 0 : seenWin;
  const painter = useMemo(
    () =>
      foilPainter({
        kind: card.kind === 'golden' ? 'gold' : card.kind === 'daily' ? 'holo' : 'silver',
        label: card.kind === 'golden' ? t('金卡 · 必中') : card.kind === 'daily' ? t('每日福袋') : t('刮开有奖'),
        sub: t(def.name),
        seed: parseInt(card.uid.slice(0, 6), 36) || 7,
      }),
    [card.uid, card.kind, def.name],
  );
  const [paper, accent, onAccent] = def.colors;
  const style = { '--paper-c': paper, '--accent': accent, '--on-accent': onAccent } as CSSProperties;
  const kindLabel = sashText(card.kind);
  // the whole card catches strokes: a finger may land on the frame or legend and slide onto the foil
  const cardRef = useRef<HTMLDivElement>(null);

  return (
    <div className={`gcard ${card.kind} ${enter ? 'enter' : ''}`} style={style} data-testid="game-card" data-tier={card.tier} data-level={card.level} ref={cardRef}>
      {kindLabel && <div className="gcard-kind">{kindLabel}</div>}
      <CardHead tier={card.tier} price={card.paid} kindLabel={kindLabel} />
      <Legend layout={card.layout} tier={card.tier} unit={card.unit} />
      <div className="play">
        {sealed && (
          <div className="seal" role="status" aria-label={t('中奖了')}>
            {sealText()}
          </div>
        )}
        <FaceOpen layout={card.layout} unit={card.unit} tier={card.tier} revealed={card.revealed} opened={opened} proven={proven} />
        <ScratchCard
          key={card.uid}
          touchTarget={cardRef}
          painter={painter}
          brushFraction={brushFraction}
          threshold={threshold}
          revealed={card.revealed}
          tapReveal={tapReveal}
          gold={card.kind === 'golden'}
          showHint={showHint}
          onReveal={onReveal}
          onZoneOpen={onZoneOpen}
          memoryKey={card.uid}
          className="patched"
        >
          <Face layout={card.layout} unit={card.unit} tier={card.tier} revealed={card.revealed} proven={proven} />
        </ScratchCard>
      </div>
      <TicketFooter tier={card.tier} uid={card.uid} />
      {card.revealed && (result && result.uid === card.uid ? <ResultBadge r={result} /> : <PlainResult card={card} />)}
    </div>
  );
});

/** After a reload the breakdown is gone, but what the card paid is still shown. */
function PlainResult({ card }: { card: CardInstance }) {
  const fmt = useFmt();
  // a losing card stays a losing card, whatever else it brought in
  if (!card.payout || card.level === 0) {
    return (
      <div className="result lose" data-testid="result">
        <div className="big">{t('这张没中')}</div>
      </div>
    );
  }
  return (
    <div className="result" data-testid="result">
      <div className="lvl">{t(LEVEL_NAMES[card.level])}</div>
      <div className="big">
        <CoinIcon />+{fmt(card.payout)}
      </div>
    </div>
  );
}

function ResultBadge({ r }: { r: RevealSummary }) {
  const fmt = useFmt();
  const mult = useMult();
  if (r.prize <= 0) {
    // a losing card stays a losing card: the cats' cheer income is noted plainly, never as a win
    return (
      <div className="result lose" data-testid="result">
        <div className="big">{t('这张没中')}</div>
      </div>
    );
  }
  const parts: string[] = [];
  parts.push(t('票面 {n}', { n: fmt(r.base) }));
  if (r.bonus > 1) parts.push(t('加成×{x}', { x: mult(r.bonus) }));
  if (r.manual > 1) parts.push(t('手刮×{x}', { x: r.manual }));
  if (r.kindMult > 1) parts.push(r.kind === 'golden' ? t('金卡×{x}', { x: r.kindMult }) : t('福袋×{x}', { x: r.kindMult }));
  if (r.comboMult > 1) parts.push(t('连刮×{x}', { x: mult(r.comboMult) }));
  if (r.cheer > 0) parts.push(r.kind === 'golden' ? t('金卡红利+{n}', { n: fmt(r.cheer) }) : t('福袋红利+{n}', { n: fmt(r.cheer) }));
  return (
    <div className="result" data-testid="result">
      <div className="lvl">{t(LEVEL_NAMES[r.level])}</div>
      <div className="big">
        <CoinIcon />+{fmt(r.payout)}
      </div>
      {/* each part stays on one line (no "Combo / ×1.4") */}
      <div className="why">{parts.map((p) => p.replace(/ /g, '\u00a0')).join(' · ')}</div>
    </div>
  );
}
