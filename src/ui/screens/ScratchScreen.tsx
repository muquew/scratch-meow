import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type CSSProperties } from 'react';
import { TIERS } from '../../game/config';
import { brushFraction, canEverUnlock, hasTalent, price, revealThreshold, tierDef, totalIncome, unlockCost } from '../../game/economy';
import { generateLayout } from '../../game/layouts';
import { challengeDef, challengeProgress, dailyAvailable, freeCardAvailable } from '../../game/logic';
import { challengeGoalText } from './UpgradesScreen';
import { useStore } from '../../game/store';
import { foilPainter } from '../../engine/foil';
import { CardHead, GameCard } from '../components/GameCard';
import { Face, FaceOpen, Legend, TicketFooter } from '../components/Faces';
import { ScratchCard } from '../components/ScratchCard';
import { CoinIcon, Icon } from '../components/Icon';
import { useFmt, useGameNow } from '../components/Num';
import { seeded } from '../../game/rng';
import { t } from '../../i18n';

/** After a card opens, 再来一张 waits this long (a finger or mouse may still be rubbing). */
const REVEAL_GUARD_MS = 1100;

function TierStrip() {
  const fmt = useFmt();
  const tiers = useStore((s) => s.game.tiers);
  const manualTier = useStore((s) => s.game.manualTier);
  const coins = useStore((s) => s.game.coins);
  const setManualTier = useStore((s) => s.setManualTier);
  const openUnlock = useStore((s) => s.openUnlock);
  const openTalents = useStore((s) => s.openTalents);
  const game = useStore((s) => s.game);
  const ref = useRef<HTMLDivElement>(null);

  // a mouse wheel scrolls the strip sideways (on a desktop there is no swipe, and the bar is hidden)
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || el.scrollWidth <= el.clientWidth) return;
      const before = el.scrollLeft;
      el.scrollLeft += e.deltaY;
      // only take the wheel while the strip can still move that way; at its end the page scrolls
      if (el.scrollLeft !== before) e.preventDefault();
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const lastUnlocked = tiers.reduce((a, ts, i) => (ts.unlocked ? i + 1 : a), 1);
  const next = lastUnlocked < TIERS.length ? lastUnlocked + 1 : null;

  // the picked card type slides to the middle of the strip — sideways only: the page itself never
  // scrolls under the player (scrollIntoView would also move the page to show the strip)
  useEffect(() => {
    const strip = ref.current;
    const el = strip?.querySelector('[aria-pressed="true"]') as HTMLElement | null;
    if (!strip || !el) return;
    strip.scrollTo({ left: el.offsetLeft - (strip.clientWidth - el.offsetWidth) / 2, behavior: 'smooth' });
  }, [manualTier]);

  return (
    <div className="tier-strip" ref={ref} role="toolbar" aria-label={t('选择刮刮卡')}>
      {TIERS.map((def, i) =>
        tiers[i].unlocked ? (
          <button
            key={def.id}
            className="tier-chip"
            aria-pressed={manualTier === def.id}
            onClick={() => setManualTier(def.id)}
            style={coins < price(def.id) ? { opacity: 0.7 } : undefined}
          >
            <span className="sym">{def.icon}</span>
            <span className="meta">
              {t(def.name)}
              <small className="num">{t('{n} 一张', { n: fmt(price(def.id)) })}</small>
            </span>
          </button>
        ) : null,
      )}
      {next && (
        <button className="tier-chip locked" onClick={() => (canEverUnlock(game, next) ? openUnlock() : openTalents())} data-testid="next-tier-chip">
          <Icon name="lock" size={20} />
          <span className="meta">
            {t(tierDef(next).name)}
            <small className="num">
              {game.challenge === 'onetier'
                ? t('挑战中不能解锁')
                : canEverUnlock(game, next)
                  ? t('{n} 解锁', { n: fmt(unlockCost(next)) })
                  : t('需要天赋「{name}」', { name: t(tierDef(next).name) })}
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
  const painter = useMemo(() => foilPainter({ kind: 'silver', label: t('刮开有奖'), sub: t('{name} · 先买一张再刮', { name: t(def.name) }), seed: tier * 13 }), [def.name, tier]);
  // tickets print plain amounts (the player's bonuses apply when a card pays out)
  const unit = price(tier);
  const [paper, accent, onAccent] = def.colors;
  return (
    <div className="gcard" style={{ '--paper-c': paper, '--accent': accent, '--on-accent': onAccent } as CSSProperties} data-testid="card-back">
      <CardHead tier={tier} price={price(tier)} />
      <Legend layout={layout} tier={tier} unit={unit} />
      <div className="play">
        <FaceOpen layout={layout} unit={unit} tier={tier} revealed={false} />
        <ScratchCard key={`back-${tier}`} painter={painter} brushFraction={0.1} threshold={1} revealed={false} disabled onReveal={() => {}}>
          {/* the real face, hidden: it only sizes the foil */}
          <div style={{ visibility: 'hidden' }}>
            <Face layout={layout} unit={unit} tier={tier} revealed={false} />
          </div>
        </ScratchCard>
      </div>
      <TicketFooter tier={tier} uid={`back${tier}`} />
    </div>
  );
}

/**
 * Bring an element fully into the visible part of the scroll area, by its LAYOUT position: a new card
 * is still sliding in (transformed), so its on-screen box would put it ~40 px off where it settles.
 */
function scrollIntoScreen(el: HTMLElement) {
  const sc = el.closest<HTMLElement>('.screen');
  if (!sc) return;
  let top = 0;
  let node: HTMLElement | null = el;
  while (node && node !== sc) {
    top += node.offsetTop;
    node = node.offsetParent as HTMLElement | null;
  }
  if (node !== sc) {
    el.scrollIntoView({ block: 'nearest', behavior: 'instant' as ScrollBehavior });
    return;
  }
  const cs = getComputedStyle(sc);
  const padTop = parseFloat(cs.scrollPaddingTop) || 0;
  const padBottom = parseFloat(cs.scrollPaddingBottom) || 0;
  const viewTop = sc.scrollTop + padTop;
  const viewBottom = sc.scrollTop + sc.clientHeight - padBottom;
  const bottom = top + el.offsetHeight;
  let target = sc.scrollTop;
  if (top < viewTop) target = top - padTop;
  else if (bottom > viewBottom) target = Math.min(top - padTop, bottom - (sc.clientHeight - padBottom));
  if (target !== sc.scrollTop) sc.scrollTo({ top: target, behavior: 'instant' as ScrollBehavior });
}

/** While a challenge runs: its rule, goal and progress, and a way out. */
function ChallengeBanner() {
  const fmt = useFmt();
  const game = useStore((s) => s.game);
  const openModal = useStore((s) => s.openModal);
  if (!game.challenge) return null;
  const c = challengeDef(game.challenge);
  const pct = Math.round(challengeProgress(game) * 100);
  const left = c.goal.kind === 'fu' ? Math.max(0, c.goal.minutes * 60_000 - game.challengeElapsedMs) : null;
  return (
    <div className="panel challenge-banner" data-testid="challenge-banner">
      <div className="row">
        <span className="ic">{c.icon}</span>
        <div className="grow">
          <b>{t('挑战中：{name}', { name: t(c.name) })}</b>
          <div className="muted">
            {left === null ? `${t(c.rule)} · ` : ''}
            {t('目标：{goal}', { goal: challengeGoalText(c, game, fmt) })}
            {left !== null && ` · ${t('还剩 {time}', { time: `${Math.floor(left / 60000)}:${String(Math.floor((left % 60000) / 1000)).padStart(2, '0')}` })}`}
          </div>
        </div>
        <button className="btn small" onClick={() => openModal({ kind: 'abandon' })} data-testid="abandon-challenge">
          {t('放弃')}
        </button>
      </div>
      <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={t('挑战进度')}>
        <i style={{ width: `${pct}%` }} />
      </div>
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
  const now = useGameNow();

  // the card in play, or the last one opened (with its result) until the player buys or picks another
  // type — a 金卡 or 福袋 is often of another type than the one picked, and its result must still show
  const card = game.current;
  const tier = card && !card.revealed ? card.tier : game.manualTier;
  const income = totalIncome(game, now);
  const p = price(game.manualTier);
  const canAfford = game.coins >= p;
  const busy = !!card && !card.revealed;
  const free = freeCardAvailable(game, now);
  const daily = dailyAvailable(game, now);
  const autoNext = hasTalent(game, 'autonext');
  // a finger still scratching when the card opens must not buy the next card by accident
  // (the page also glides to show this button just after a card opens: a mouse still rubbing must not
  // land a fresh press on it as it arrives, so the pause lasts until well after that glide)
  const justRevealed = !!card?.revealed && now - game.lastRevealAt < REVEAL_GUARD_MS;

  // auto-buy the next card after a reveal (talent). Re-arms when a dialog closes or coins arrive.
  const modalOpen = useStore((s) => !!s.ui.modal);
  useEffect(() => {
    if (!autoNext || !card?.revealed || game.pending.length || modalOpen || !canAfford) return;
    const timer = setTimeout(() => {
      const st = useStore.getState();
      if (st.game.current?.revealed && st.game.coins >= price(st.game.manualTier) && !st.ui.modal && st.ui.tab === 'scratch') st.buyCard();
    }, 1400);
    return () => clearTimeout(timer);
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
    const playedTier = useStore.getState().game.current?.tier;
    reveal();
    markHint('firstReveal');
    // the full rule text stays on this tier's cards until the player has played one; then it lives behind "?"
    if (playedTier) markHint(`rules${playedTier}`);
  }, [reveal, markHint]);

  // keep the flow on screen on a phone: a new card brings its whole foil into view, and once it is
  // revealed the result and "再来一张" come into view (no hunting for the buy button below the fold)
  const stageRef = useRef<HTMLDivElement>(null);
  const buyRef = useRef<HTMLDivElement>(null);
  const firstCard = useRef(true);
  useLayoutEffect(() => {
    const first = firstCard.current;
    firstCard.current = false;
    if (!card || card.revealed) return;
    // instantly, before the card is painted: nothing moves under a finger that is about to scratch.
    // The whole play area comes into view when it fits (bingo calls, the word list sit above the foil),
    // otherwise the foil itself.
    const play = stageRef.current?.querySelector<HTMLElement>('[data-testid=game-card] .play');
    const foil = stageRef.current?.querySelector<HTMLElement>('[data-testid=game-card] .scratch-wrap');
    const screen = stageRef.current?.closest<HTMLElement>('.screen');
    if (play && screen && play.offsetHeight <= screen.clientHeight - 24) scrollIntoScreen(play);
    else if (foil) scrollIntoScreen(foil);
    // a keyboard player who bought it from the previous card (whose focus went with that card) is on the new foil
    if (!first && (document.activeElement === document.body || !document.activeElement)) {
      stageRef.current?.querySelector<HTMLElement>('[data-testid=game-card] [data-testid=scratch-cover]')?.focus({ preventScroll: true });
    }
    // the effect is for a new card only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card?.uid]);
  const revealedUid = card?.revealed ? card.uid : null;
  useEffect(() => {
    if (!revealedUid) return;
    const still = settings.reduceMotion || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
    const timer = window.setTimeout(() => buyRef.current?.scrollIntoView({ block: 'nearest', behavior: (still ? 'instant' : 'smooth') as ScrollBehavior }), 350);
    return () => window.clearTimeout(timer);
    // when a card has just been revealed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealedUid]);

  return (
    <>
      {game.challenge && <ChallengeBanner />}
      <TierStrip />
      <div className="stage" ref={stageRef}>
        {card ? (
          <GameCard
            key={card.uid}
            card={card}
            result={lastReveal}
            brushFraction={brushFraction(game)}
            threshold={revealThreshold(game)}
            tapReveal={settings.tapReveal}
            showHint={!game.hints.firstReveal}
            onReveal={onReveal}
            enter={!card.revealed}
          />
        ) : (
          <CardBack tier={tier} />
        )}

        {/* with no card in play the buy bar stays on screen, so 买一张 is never below the fold */}
        <div className={`buybar ${card ? '' : 'sticky'}`} ref={buyRef}>
          {free ? (
            <button className="btn big primary block" onClick={takeFreeCard} data-testid="free-card">
              <Icon name="gift" /> {t('金币不够了？领一张免费卡')}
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
                  <Icon name="hand" /> {settings.tapReveal ? t('轻点卡面揭晓') : t('先把这张刮开')}
                </>
              ) : (
                <>
                  <Icon name="ticket" />
                  {card?.revealed && card.tier === game.manualTier ? t('再来一张') : t('买一张')}
                  <span className="cost">
                    <CoinIcon />
                    {fmt(p)}
                  </span>
                </>
              )}
            </button>
          )}
          {!busy && !canAfford && !free && (
            <div className="muted" style={{ textAlign: 'center', color: '#fff3e3' }} data-testid="short-of-coins">
              {t('还差 {n} 金币', { n: fmt(p - game.coins) })}
              {income > 0 ? '' : ` · ${t('去「猫咪」雇只猫')}`}
            </div>
          )}
        </div>

        {(game.pending.length > 0 || daily) && (
          <div className="tray">
            {daily && (
              <button className="btn red" onClick={claimDaily} data-testid="daily">
                <Icon name="gift" /> {t('领取今日福袋')}
              </button>
            )}
            {game.pending.map((c) => (
              <button key={c.uid} className="btn primary" onClick={() => selectPending(c.uid)} data-testid="pending-card">
                {c.kind === 'golden' ? `🌟 ${t('金卡')}` : c.kind === 'daily' ? `👛 ${t('福袋')}` : `🎫 ${t('待刮')}`} · {t(tierDef(c.tier).name)}
              </button>
            ))}
          </div>
        )}

        <Feed />
      </div>
    </>
  );
}

/** "橘猫在「喵喵三连」刮中 大奖": one whole sentence per prize level, so each language can word it its own way. */
function feedLine(who: string, card: string, level: number): string {
  if (level >= 7) return t('{who}在「{card}」刮中 头奖', { who, card });
  if (level >= 6) return t('{who}在「{card}」刮中 巨奖', { who, card });
  return t('{who}在「{card}」刮中 大奖', { who, card });
}

function Feed() {
  const fmt = useFmt();
  const feed = useStore((s) => s.game.feed);
  if (!feed.length) return null;
  return (
    <div className="feed" aria-label={t('最近的大奖')}>
      {feed.slice(0, 4).map((f) => (
        <div key={f.id}>
          <span>{f.level >= 7 ? '👑' : f.by === 'cat' ? '🐱' : '✋'}</span>
          <span className="grow">{feedLine(f.by === 'cat' ? t(tierDef(f.tier).cat.breed) : t('你'), t(tierDef(f.tier).name), f.level)}</span>
          <b className="num">+{fmt(f.amount)}</b>
        </div>
      ))}
    </div>
  );
}
