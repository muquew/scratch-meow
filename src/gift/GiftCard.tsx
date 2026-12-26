import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { foilPainter } from '../engine/foil';
import { seeded } from '../game/rng';
import { ScratchCard } from '../ui/components/ScratchCard';
import { PICK_BOXES, templateById, themeById } from './templates';
import { seedFromCode, type GiftPayload } from './codec';
import { t } from '../i18n';

const SESSION_SEED = Math.floor(Math.random() * 2 ** 31);

export { seedFromCode };

/* A pick card remembers, on the receiver's device, which box was chosen: reopening the link shows
   that box again instead of offering a fresh choice. */
const PICKS_KEY = 'guaguamiao.giftPicks';
/** How many cards' choices are kept (the oldest choice is forgotten first). */
const PICKS_KEPT = 100;

/* Keys start with a letter: an object lists integer-like keys in numeric order, not in the order
   they were added, which would make "forget the oldest" forget an arbitrary one instead. Keys from
   before that (bare numbers) are still read. */
const pickKey = (code: string) => `p${seedFromCode(code)}`;
const legacyKey = (code: string) => String(seedFromCode(code));

export function loadPick(code: string): number | undefined {
  try {
    const all = JSON.parse(localStorage.getItem(PICKS_KEY) ?? '{}') as Record<string, unknown>;
    const v = all[pickKey(code)] ?? all[legacyKey(code)];
    return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < PICK_BOXES ? v : undefined;
  } catch {
    return undefined;
  }
}

export function savePick(code: string, slot: number) {
  try {
    const all = JSON.parse(localStorage.getItem(PICKS_KEY) ?? '{}') as Record<string, number>;
    delete all[legacyKey(code)];
    delete all[pickKey(code)];
    all[pickKey(code)] = slot;
    // keep the most recent cards: legacy (numeric) keys are listed first, so they go first
    const keys = Object.keys(all);
    for (const k of keys.slice(0, Math.max(0, keys.length - PICKS_KEPT))) delete all[k];
    localStorage.setItem(PICKS_KEY, JSON.stringify(all));
  } catch {
    /* storage unavailable: the choice just isn't remembered */
  }
}

/** Which option sits in which box: shuffled by the link's seed, so the sender can't steer it. */
function boxOrder(n: number, seed: number): number[] {
  const rnd = seeded((seed ^ 0x5bd1e995) >>> 0);
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const BOX_LABELS = ['1', '2', '3'];

/** Random-looking option index for a round: fixed by the link's seed (the editor preview uses a per-page one). */
function drawIndex(round: number, n: number, seed: number): number {
  let idx = Math.floor(seeded(seed)() * n);
  // 再刮一次 always lands on a different answer than the round before
  for (let r = 1; r <= round && n > 1; r++) idx = (idx + 1 + Math.floor(seeded(seed + r * 7919)() * (n - 1))) % n;
  return idx;
}

/** The scratchable surprise card used by the editor preview and the receiver page. */
export function GiftCard({
  payload,
  onReveal,
  round = 0,
  tapReveal = false,
  pickIndex,
  seed = SESSION_SEED,
  remembered,
  onPick,
}: {
  payload: GiftPayload;
  onReveal?(choice: string | null): void;
  /** bump to get a fresh cover (and a fresh random draw) */
  round?: number;
  tapReveal?: boolean;
  /** force a particular option (tests / preview); otherwise random per round */
  pickIndex?: number;
  /** a sent card's seed (from its link): the same link always draws the same answers */
  seed?: number;
  /** pick cards: the box this device chose before (shown already open) */
  remembered?: number;
  /** pick cards: a box was chosen (its first scratch) */
  onPick?(slot: number): void;
}) {
  const tpl = templateById(payload.t);
  if (tpl.mode === 'pick') {
    return <PickCard payload={payload} round={round} tapReveal={tapReveal} seed={seed} remembered={remembered} onPick={onPick} onReveal={onReveal} />;
  }
  return <SingleCard payload={payload} round={round} tapReveal={tapReveal} seed={seed} pickIndex={pickIndex} onReveal={onReveal} />;
}

function foilKind(th: GiftPayload['th']) {
  return th === 'gold' ? 'gold' : th === 'violet' || th === 'night' ? 'holo' : 'silver';
}

function SingleCard({
  payload,
  onReveal,
  round,
  tapReveal,
  pickIndex,
  seed,
}: {
  payload: GiftPayload;
  onReveal?(choice: string | null): void;
  round: number;
  tapReveal: boolean;
  pickIndex?: number;
  seed: number;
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
  // the draw is a pure function of the link (or the editor's page seed) and the round: reopening a
  // link can't reroll it, and 再刮一次 (where a template allows it) is the only way to a new answer
  const options = payload.o;
  const choice = options?.length ? options[(pickIndex ?? drawIndex(round, options.length, seed)) % options.length] : null;
  const painter = useMemo(
    () => foilPainter({ kind: foilKind(payload.th), label: payload.c, seed: round + 3 }),
    [payload.c, payload.th, round],
  );
  const style = { '--gift-paper': theme.paper, '--gift-accent': theme.accent, '--gift-ink': theme.ink } as CSSProperties;
  const cardRef = useRef<HTMLDivElement>(null);

  return (
    <div className="giftcard" style={style} data-testid="gift-card" ref={cardRef}>
      <div className="gc-head">
        {tpl.mode === 'random'
          ? payload.to
            ? t('给 {to} 的随机签', { to: payload.to })
            : t('一张随机签')
          : payload.to
            ? t('给 {to} 的刮刮卡', { to: payload.to })
            : t('一张刮刮卡')}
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
          hintText={tapReveal ? t('轻点揭晓 👆') : t('👆 刮开看看')}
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
      {payload.fr && <div className="gc-foot">{t('—— {name}', { name: payload.fr })}</div>}
      <div className="gc-mark" data-testid="not-lottery">{t('刮刮喵 · 娱乐卡 · 非彩票')}</div>
    </div>
  );
}

/**
 * 三选一: three small foils, one prize under each. The first box rubbed is the choice — the other
 * two lock at once (nothing of them can be scratched or peeked at) until the chosen one is open.
 */
function PickCard({
  payload,
  onReveal,
  round,
  tapReveal,
  seed,
  remembered,
  onPick,
}: {
  payload: GiftPayload;
  onReveal?(choice: string | null): void;
  round: number;
  tapReveal: boolean;
  seed: number;
  remembered?: number;
  onPick?(slot: number): void;
}) {
  const theme = themeById(payload.th);
  const options = payload.o ?? [];
  const order = useMemo(() => boxOrder(PICK_BOXES, seed + round * 7919), [seed, round]);
  const coverKey = `${round}|${payload.c}|${payload.th}|${options.join('|')}`;
  const [picked, setPicked] = useState<number | null>(remembered ?? null);
  const [open, setOpen] = useState<number | null>(remembered ?? null);
  const [peek, setPeek] = useState(false);
  // the peek button goes away once pressed: keyboard focus moves to the status line, not to nowhere
  const statusRef = useRef<HTMLDivElement>(null);
  const [lastKey, setLastKey] = useState(coverKey);
  if (coverKey !== lastKey) {
    setLastKey(coverKey);
    setPicked(null);
    setOpen(null);
    setPeek(false);
  }
  // the choice, synchronously: two fingers landing on two boxes at once must not both get through
  // before React re-renders the locks
  const chosen = useRef<number | null>(picked);
  useLayoutEffect(() => {
    chosen.current = picked;
  }, [picked]);
  const painters = useMemo(
    () => BOX_LABELS.map((label, i) => foilPainter({ kind: foilKind(payload.th), label, seed: round * 3 + i + 11 })),
    [payload.th, round],
  );
  const style = { '--gift-paper': theme.paper, '--gift-accent': theme.accent, '--gift-ink': theme.ink } as CSSProperties;
  const mayOpen = (slot: number) => chosen.current === null || chosen.current === slot;
  const choose = (slot: number) => {
    if (chosen.current !== null) return;
    chosen.current = slot;
    setPicked(slot);
    onPick?.(slot);
  };
  const status =
    open !== null
      ? t('你选了第 {n} 个', { n: BOX_LABELS[open] })
      : picked !== null
        ? t('选定第 {n} 个，刮开它', { n: BOX_LABELS[picked] })
        : tapReveal
          ? t('三个格子只能点开一个，选好再点')
          : t('三个格子只能刮一个，选好再下手');

  return (
    <div className="giftcard pick" style={style} data-testid="gift-card">
      <div className="gc-head">
        {payload.to ? t('给 {to} 的三选一盲盒', { to: payload.to }) : t('一张三选一盲盒')}
      </div>
      <div className="gc-cover-text">{payload.c}</div>
      <div className="gc-pick-status" data-testid="pick-status" aria-live="polite" ref={statusRef} tabIndex={-1}>
        {status}
      </div>
      <div className="gc-boxes">
        {order.map((oi, slot) => {
          const locked = picked !== null && picked !== slot;
          return (
            <div key={slot} className={`gc-box ${locked && !peek ? 'off' : ''} ${picked === slot ? 'chosen' : ''} ${peek && locked ? 'missed' : ''}`} data-testid={`pick-box-${slot}`}>
              <ScratchCard
                key={`${coverKey}|${slot}`}
                painter={painters[slot]}
                brushFraction={0.16}
                threshold={0.5}
                revealed={open === slot || (peek && locked)}
                tapReveal={tapReveal}
                disabled={locked}
                label={t('第 {n} 个格子', { n: BOX_LABELS[slot] })}
                canStart={() => mayOpen(slot)}
                onFirstScratch={() => choose(slot)}
                onReveal={() => {
                  if (!mayOpen(slot)) return;
                  choose(slot);
                  setOpen(slot);
                  onReveal?.(options[oi] ?? null);
                }}
              >
                <div className="gc-box-face" data-testid="pick-face">
                  <div className="t" data-zone>
                    {options[oi]}
                  </div>
                </div>
              </ScratchCard>
            </div>
          );
        })}
      </div>
      {open !== null && payload.m && <div className="gc-pick-msg">{payload.m}</div>}
      {open !== null && !peek && (
        <div style={{ textAlign: 'center', padding: '0 14px 12px' }}>
          <button
            className="btn small"
            onClick={() => {
              setPeek(true);
              statusRef.current?.focus({ preventScroll: true });
            }}
            data-testid="pick-peek"
          >
            {t('看看另外两个是什么')}
          </button>
        </div>
      )}
      {payload.fr && <div className="gc-foot">{t('—— {name}', { name: payload.fr })}</div>}
      <div className="gc-mark" data-testid="not-lottery">{t('刮刮喵 · 娱乐卡 · 非彩票')}</div>
    </div>
  );
}
