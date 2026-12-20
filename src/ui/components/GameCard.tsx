import { memo, useMemo, useRef, type CSSProperties, type ReactElement } from 'react';
import { PRIZE_MULTS, LEVEL_NAMES } from '../../game/config';
import { tierDef } from '../../game/economy';
import { winningCells, winningLines, type Layout } from '../../game/layouts';
import type { CardInstance } from '../../game/state';
import type { RevealSummary } from '../../game/bus';
import { foilPainter } from '../../engine/foil';
import { ScratchCard } from './ScratchCard';
import { CoinIcon } from './Icon';
import { useFmt } from './Num';

/** The prize-level symbol that best matches an amount (in units). */
function symbolFor(units: number): number {
  let idx = 1;
  PRIZE_MULTS.forEach((m, i) => {
    if (i > 0 && units >= m) idx = i;
  });
  return idx;
}

/*
 * Judgement zones (`data-zone`) sit on the information itself — the symbol glyph, the number, the
 * amount — never on the cell's background. Cells are display; zones are the exact key content.
 */
function Face({ layout, unit, tier, revealed }: { layout: Layout; unit: number; tier: number; revealed: boolean }) {
  const fmt = useFmt();
  const def = tierDef(tier);
  const winners = revealed ? new Set(winningCells(layout)) : new Set<number>();
  const anyWin = winners.size > 0;
  const cls = (i: number) => (revealed ? (winners.has(i) ? 'win' : anyWin ? 'dim' : '') : '');

  switch (layout.kind) {
    case 'match3':
      return (
        <div className="face m3">
          {layout.cells.map((s, i) => (
            <div key={i} className={`cell ${cls(i)}`}>
              <span className="zi" data-zone>
                {def.symbols[s]}
              </span>
            </div>
          ))}
        </div>
      );
    case 'numbers':
      return (
        <div className="face nums">
          <div className="row-label">幸运号码</div>
          <div className="lucky">
            {layout.winning.map((n) => (
              <div key={n} className="ball">
                <span className="zi" data-zone>
                  {n}
                </span>
              </div>
            ))}
          </div>
          <div className="row-label">我的号码 · 对上即得下方奖金</div>
          <div className="mine">
            {layout.mine.map((m, i) => (
              <div key={i} className={`slot ${cls(i)}`}>
                <span className="zi" data-zone>
                  <b>{m.n}</b>
                  <small>{fmt(m.units * unit)}</small>
                </span>
              </div>
            ))}
          </div>
        </div>
      );
    case 'treasure':
      return (
        <div className="face chest">
          {layout.boxes.map((b, i) => (
            <div key={i} className={`cell ${cls(i)}`}>
              <span className="zi" data-zone>
                <span>{b > 0 ? def.symbols[symbolFor(b)] : '🦴'}</span>
                <b>{b > 0 ? fmt(b * unit) : '空'}</b>
              </span>
            </div>
          ))}
        </div>
      );
    case 'multiplier':
      return (
        <div className="face mult">
          {layout.amounts.map((a, i) => (
            <div key={i} className={`amt ${cls(i)}`}>
              <span className="zi" data-zone>
                <span style={{ fontSize: 26 }}>{a > 0 ? '💰' : '🥣'}</span>
                <b>{a > 0 ? fmt(a * unit) : '空碗'}</b>
              </span>
            </div>
          ))}
          <div className="x">
            <span>奖金合计 ×</span>
            <b className="zi" data-zone>
              {layout.mult}
            </b>
          </div>
        </div>
      );
    case 'lines': {
      const lines = revealed ? new Set(winningLines(layout)) : new Set<number>();
      // line prize labels: rows on the right, columns along the bottom, diagonals in the corner
      const lp = (i: number) => (
        <div key={`l${i}`} className={`lp ${lines.has(i) ? 'on' : ''}`}>
          {i === 6 ? '↘' : i === 7 ? '↙' : ''}
          {fmt(layout.prizes[i] * unit)}
        </div>
      );
      const cells: ReactElement[] = [];
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
          const i = r * 3 + c;
          cells.push(
            <div key={i} className={`cell ${cls(i)}`}>
              {/* a fixed 1em box either way: an empty cell must be scratched like a paw, or the zones would give the paws away */}
              <span className="zi pawbox" data-zone>
                {layout.paws[i] ? '🐾' : <span style={{ opacity: 0.25 }}>·</span>}
              </span>
            </div>,
          );
        }
        cells.push(lp(r));
      }
      cells.push(lp(3), lp(4), lp(5));
      cells.push(
        <div key="diag" className="lp" style={{ flexDirection: 'column' }}>
          <span className={lines.has(6) ? 'on' : ''}>↘{fmt(layout.prizes[6] * unit)}</span>
          <span className={lines.has(7) ? 'on' : ''}>↙{fmt(layout.prizes[7] * unit)}</span>
        </div>,
      );
      return <div className="face lines">{cells}</div>;
    }
  }
}

export function Legend({ tier, unit }: { tier: number; unit: number }) {
  const fmt = useFmt();
  const def = tierDef(tier);
  if (def.mechanic === 'match3') {
    return (
      <div className="legend" aria-label="奖金表">
        {[7, 6, 5, 4, 3, 2, 1].map((l) => (
          <span key={l}>
            {def.symbols[l]}
            {def.symbols[l]}
            {def.symbols[l]}={fmt(PRIZE_MULTS[l] * unit)}
          </span>
        ))}
      </div>
    );
  }
  const text: Record<string, string> = {
    numbers: '「我的号码」里有和幸运号码相同的，就赢得它下面的奖金',
    treasure: '刮出的金额全部相加，就是你的奖金',
    multiplier: '刮出的奖金相加，再乘以下方的倍数',
    lines: '三个爪印连成一线（横、竖、斜），赢得这条线末端的奖金',
  };
  return <div className="legend">{text[def.mechanic]}</div>;
}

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

/** Memoised: only re-renders when the card itself (or its result) changes, not on every game tick. */
export const GameCard = memo(function GameCard({ card, result, brushFraction, threshold, tapReveal, showHint, onReveal, enter }: Props) {
  const fmt = useFmt();
  const def = tierDef(card.tier);
  const painter = useMemo(
    () =>
      foilPainter({
        kind: card.kind === 'golden' ? 'gold' : card.kind === 'daily' ? 'holo' : 'silver',
        label: card.kind === 'golden' ? '金卡 · 必中' : card.kind === 'daily' ? '每日福袋' : '刮开有奖',
        sub: def.name,
        seed: parseInt(card.uid.slice(0, 6), 36) || 7,
      }),
    [card.uid, card.kind, def.name],
  );
  const [paper, accent, onAccent] = def.colors;
  const style = { '--paper-c': paper, '--accent': accent, '--on-accent': onAccent } as CSSProperties;
  const kindLabel = card.kind === 'golden' ? '金卡' : card.kind === 'daily' ? '福袋' : card.kind === 'free' ? '免费' : null;
  // the whole card catches strokes: a finger may land on the frame or legend and slide onto the foil
  const cardRef = useRef<HTMLDivElement>(null);

  return (
    <div className={`gcard ${card.kind} ${enter ? 'enter' : ''}`} style={style} data-testid="game-card" data-tier={card.tier} data-level={card.level} ref={cardRef}>
      {kindLabel && <div className="gcard-kind">{kindLabel}</div>}
      <div className="gcard-head">
        <span style={{ fontSize: 30, lineHeight: 1 }}>{def.symbols[7]}</span>
        <div>
          <div className="title">{def.name}</div>
          <div className="slogan">{def.slogan}</div>
        </div>
        {!kindLabel && (
          <div className="price">
            每张
            <b className="num">{fmt(card.paid)}</b>
          </div>
        )}
      </div>
      <Legend tier={card.tier} unit={card.unit} />
      <div className="play">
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
        >
          <Face layout={card.layout} unit={card.unit} tier={card.tier} revealed={card.revealed} />
        </ScratchCard>
      </div>
      {card.revealed && result && result.uid === card.uid && <ResultBadge r={result} />}
    </div>
  );
});

function ResultBadge({ r }: { r: RevealSummary }) {
  const fmt = useFmt();
  if (r.payout <= 0) {
    return (
      <div className="result lose" data-testid="result">
        <div className="big">这张没中</div>
        <div className="why">别灰心，下一张也许就是了</div>
      </div>
    );
  }
  const parts: string[] = [];
  if (r.prize > 0) {
    parts.push(`${PRIZE_MULTS[r.level]}倍奖`);
    if (r.manual > 1) parts.push(`手刮×${r.manual}`);
    if (r.kindMult > 1) parts.push(`${r.kind === 'golden' ? '金卡' : '福袋'}×${r.kindMult}`);
  }
  if (r.comboMult > 1) parts.push(`连刮×${r.comboMult.toFixed(2)}`);
  if (r.cheer > 0) parts.push(`猫咪助威+${fmt(r.cheer)}`);
  return (
    <div className="result" data-testid="result">
      <div className="lvl">{r.prize > 0 ? LEVEL_NAMES[r.level] : '没中，但猫咪给你助威'}</div>
      <div className="big">
        <CoinIcon />+{fmt(r.payout)}
      </div>
      <div className="why">{parts.join(' · ')}</div>
    </div>
  );
}
