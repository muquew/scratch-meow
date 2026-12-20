import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { TIERS } from '../../game/config';
import { brushFraction, canEverUnlock, hasTalent, price, prizeMult, revealThreshold, tierDef, unlockCost } from '../../game/economy';
import { generateLayout } from '../../game/layouts';
import { dailyAvailable, freeCardAvailable } from '../../game/logic';
import { useStore } from '../../game/store';
import { foilPainter } from '../../engine/foil';
import { GameCard, Legend } from '../components/GameCard';
import { ScratchCard } from '../components/ScratchCard';
import { CoinIcon, Icon } from '../components/Icon';
import { useFmt } from '../components/Num';
import { seeded } from '../../game/rng';

function TierStrip() {
  const fmt = useFmt();
  const tiers = useStore((s) => s.game.tiers);
  const manualTier = useStore((s) => s.game.manualTier);
  const coins = useStore((s) => s.game.coins);
  const setManualTier = useStore((s) => s.setManualTier);
  const setTab = useStore((s) => s.setTab);
  const game = useStore((s) => s.game);
  const ref = useRef<HTMLDivElement>(null);

  const lastUnlocked = tiers.reduce((a, t, i) => (t.unlocked ? i + 1 : a), 1);
  const next = lastUnlocked < TIERS.length ? lastUnlocked + 1 : null;

  useEffect(() => {
    const el = ref.current?.querySelector('[aria-pressed="true"]') as HTMLElement | null;
    el?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }, [manualTier]);

  return (
    <div className="tier-strip" ref={ref} role="toolbar" aria-label="选择刮刮卡">
      {TIERS.map((def, i) =>
        tiers[i].unlocked ? (
          <button
            key={def.id}
            className="tier-chip"
            aria-pressed={manualTier === def.id}
            onClick={() => setManualTier(def.id)}
            style={coins < price(def.id) ? { opacity: 0.7 } : undefined}
          >
            <span className="sym">{def.symbols[7]}</span>
            <span className="meta">
              {def.name}
              <small className="num">{fmt(price(def.id))} 一张</small>
            </span>
          </button>
        ) : null,
      )}
      {next && (
        <button className="tier-chip locked" onClick={() => setTab('cats')} data-testid="next-tier-chip">
          <Icon name="lock" size={20} />
          <span className="meta">
            {tierDef(next).name}
            <small className="num">
              {canEverUnlock(game, next) ? `${fmt(unlockCost(next))} 解锁` : `需要天赋「${tierDef(next).name}」`}
            </small>
          </span>
        </button>
      )}
    </div>
  );
}

/** Card shown before you buy: the real card design under an untouched foil. */
function CardBack({ tier }: { tier: number }) {
  const def = tierDef(tier);
  const layout = useMemo(() => generateLayout(def.mechanic, 0, seeded(tier)), [def.mechanic, tier]);
  const painter = useMemo(() => foilPainter({ kind: 'silver', label: '刮开有奖', sub: def.name, seed: tier * 13 }), [def.name, tier]);
  const fmt = useFmt();
  const unit = useStore((s) => price(tier) * prizeMult(s.game, tier));
  const [paper, accent, onAccent] = def.colors;
  return (
    <div className="gcard" style={{ '--paper-c': paper, '--accent': accent, '--on-accent': onAccent } as CSSProperties} data-testid="card-back">
      <div className="gcard-head">
        <span style={{ fontSize: 30, lineHeight: 1 }}>{def.symbols[7]}</span>
        <div>
          <div className="title">{def.name}</div>
          <div className="slogan">{def.slogan}</div>
        </div>
        <div className="price">
          每张
          <b className="num">{fmt(price(tier))}</b>
        </div>
      </div>
      <Legend tier={tier} unit={unit} />
      <div className="play">
        <ScratchCard key={`back-${tier}`} painter={painter} brushFraction={0.1} threshold={1} revealed={false} disabled onReveal={() => {}}>
          <div style={{ visibility: 'hidden' }}>
            <FacePlaceholder kind={layout.kind} />
          </div>
        </ScratchCard>
      </div>
    </div>
  );
}

function FacePlaceholder({ kind }: { kind: string }) {
  const cls = kind === 'match3' ? 'm3' : kind === 'numbers' ? 'nums' : kind === 'treasure' ? 'chest' : kind === 'multiplier' ? 'mult' : 'lines';
  const n = kind === 'numbers' ? 0 : kind === 'multiplier' ? 4 : kind === 'lines' ? 16 : kind === 'treasure' ? 6 : 9;
  if (kind === 'numbers')
    return (
      <div className="face nums">
        <div className="row-label">.</div>
        <div className="lucky">
          <div className="ball" />
          <div className="ball" />
        </div>
        <div className="row-label">.</div>
        <div className="mine">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="slot">
              <b>0</b>
              <small>0</small>
            </div>
          ))}
        </div>
      </div>
    );
  return (
    <div className={`face ${cls}`}>
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className={kind === 'multiplier' && i === 3 ? 'x' : kind === 'multiplier' ? 'amt' : 'cell'}>
          <b>0</b>
          <span>·</span>
        </div>
      ))}
    </div>
  );
}

export function ScratchScreen() {
  const fmt = useFmt();
  const game = useStore((s) => s.game);
  const settings = useStore((s) => s.settings);
  const lastReveal = useStore((s) => s.ui.lastReveal);
  const buyCard = useStore((s) => s.buyCard);
  const reveal = useStore((s) => s.reveal);
  const selectPending = useStore((s) => s.selectPending);
  const claimDaily = useStore((s) => s.claimDaily);
  const takeFreeCard = useStore((s) => s.takeFreeCard);
  const markHint = useStore((s) => s.markHint);
  const [enterUid, setEnterUid] = useState<string | null>(null);
  const now = Date.now();

  const card = game.current;
  const tier = card && !card.revealed ? card.tier : game.manualTier;
  const p = price(game.manualTier);
  const canAfford = game.coins >= p;
  const busy = !!card && !card.revealed;
  const free = freeCardAvailable(game, now);
  const daily = dailyAvailable(game, now);
  const autoNext = hasTalent(game, 'autonext');
  // a finger still scratching when the card opens must not buy the next card by accident
  const justRevealed = !!card?.revealed && now - game.lastRevealAt < 500;

  useEffect(() => {
    if (card && !card.revealed) setEnterUid(card.uid);
  }, [card?.uid]); // eslint-disable-line react-hooks/exhaustive-deps

  // auto-buy the next card after a reveal (talent). Re-arms when a dialog closes or coins arrive.
  const modalOpen = useStore((s) => !!s.ui.modal);
  useEffect(() => {
    if (!autoNext || !card?.revealed || game.pending.length || modalOpen || !canAfford) return;
    const t = setTimeout(() => {
      const st = useStore.getState();
      if (st.game.current?.revealed && st.game.coins >= price(st.game.manualTier) && !st.ui.modal && st.ui.tab === 'scratch') st.buyCard();
    }, 1400);
    return () => clearTimeout(t);
  }, [autoNext, card?.revealed, card?.uid, game.pending.length, modalOpen, canAfford]);

  // keyboard: space / enter buys the next card on desktop
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // the card itself handles Enter/Space (reveal) and marks the event as handled
      if (e.defaultPrevented || e.repeat) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const st = useStore.getState();
      if (st.ui.modal || st.ui.tab !== 'scratch') return;
      if ((e.key === ' ' || e.key === 'Enter') && (!st.game.current || st.game.current.revealed)) {
        if ((e.target as HTMLElement)?.tagName === 'BUTTON') return;
        e.preventDefault();
        st.buyCard();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const onReveal = useCallback(() => {
    reveal();
    markHint('firstReveal');
  }, [reveal, markHint]);

  return (
    <>
      <TierStrip />
      <div className="stage">
        {card ? (
          <GameCard
            card={card}
            result={lastReveal}
            brushFraction={brushFraction(game)}
            threshold={revealThreshold(game)}
            tapReveal={settings.tapReveal}
            showHint={!game.hints.firstReveal}
            onReveal={onReveal}
            enter={enterUid === card.uid && !card.revealed}
          />
        ) : (
          <CardBack tier={tier} />
        )}

        <div className="buybar">
          {free ? (
            <button className="btn big primary block" onClick={takeFreeCard} data-testid="free-card">
              <Icon name="gift" /> 金币不够了？领一张免费卡
            </button>
          ) : (
            <button
              className={`btn big primary block ${!busy && canAfford && card?.revealed ? 'affordable' : ''}`}
              disabled={busy || !canAfford || justRevealed}
              onClick={() => buyCard()}
              data-testid="buy-card"
            >
              {busy ? (
                <>
                  <Icon name="hand" /> {settings.tapReveal ? '轻点卡面揭晓' : '先把这张刮开'}
                </>
              ) : (
                <>
                  <Icon name="ticket" />
                  {card?.revealed ? '再来一张' : '买一张'}
                  <span className="cost">
                    <CoinIcon />
                    {fmt(p)}
                  </span>
                </>
              )}
            </button>
          )}
          {!busy && !canAfford && !free && (
            <div className="muted" style={{ textAlign: 'center', color: '#fff3e3' }}>
              还差 {fmt(p - game.coins)} 金币 · 猫咪正在努力赚钱
            </div>
          )}
        </div>

        {(game.pending.length > 0 || daily) && (
          <div className="tray">
            {daily && (
              <button className="btn red" onClick={claimDaily} data-testid="daily">
                <Icon name="gift" /> 领取今日福袋
              </button>
            )}
            {game.pending.map((c) => (
              <button key={c.uid} className="btn primary" onClick={() => selectPending(c.uid)} data-testid="pending-card">
                {c.kind === 'golden' ? '🌟 金卡' : c.kind === 'daily' ? '📅 福袋' : '🎫 待刮'} · {tierDef(c.tier).name}
              </button>
            ))}
          </div>
        )}

        <Feed />
      </div>
    </>
  );
}

function Feed() {
  const fmt = useFmt();
  const feed = useStore((s) => s.game.feed);
  if (!feed.length) return null;
  return (
    <div className="feed" aria-label="最近的大奖">
      {feed.slice(0, 4).map((f) => (
        <div key={f.id}>
          <span>{f.level >= 7 ? '👑' : f.by === 'cat' ? '🐱' : '✋'}</span>
          <span className="grow">
            {f.by === 'cat' ? `${tierDef(f.tier).cat.breed}` : '你'}在「{tierDef(f.tier).name}」刮中 {f.level >= 7 ? '头奖' : f.level >= 6 ? '巨奖' : '大奖'}
          </span>
          <b className="num">+{fmt(f.amount)}</b>
        </div>
      ))}
    </div>
  );
}
