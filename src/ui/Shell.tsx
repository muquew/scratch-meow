import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { ECON, LEVEL_NAMES, PRIZE_MULTS, RISK_NAMES, TALENTS, UPGRADES } from '../game/config';
import { catCost, cheerBoost, cheering, evFor, manualMult, fuBonusPer, goldenMult, offlineEfficiency, price, prizeMult, probsFor, tierDef, totalIncome } from '../game/economy';
import { BINGO_PATTERNS, chancesToWin, generateLayout } from '../game/layouts';
import { seeded } from '../game/rng';
import { ruleText } from './components/Faces';
import { formatChance, formatDuration } from '../game/format';
import * as L from '../game/logic';
import { canBuyTalent, dailyAvailable, prestigeGain } from '../game/logic';
import { challengeGoalText, resetCleared } from './screens/UpgradesScreen';
import { exportCode, importCode } from '../game/save';
import { useStore, type Tab } from '../game/store';
import { bus } from '../game/bus';
import { sfx } from '../engine/audio';
import { fx, shake } from '../engine/fx';
import { copyText, hapticImpact, hapticSuccess, isNative, setHapticsEnabled } from '../platform/native';
import { shareBase } from '../gift/codec';
import { AnimatedNumber, useFmt, useGameNow, useMult } from './components/Num';
import { CatFace } from './components/CatFace';
import { CoinIcon, FuIcon, Icon } from './components/Icon';
import { lang, t } from '../i18n';

/* ---------------- HUD ---------------- */

export function Hud() {
  const fmt = useFmt();
  const coins = useStore((s) => s.game.coins);
  const fu = useStore((s) => s.game.fu);
  const fuTotal = useStore((s) => s.game.fuTotal);
  const combo = useStore((s) => s.game.combo);
  const lastRevealAt = useStore((s) => s.game.lastRevealAt);
  const frenzyUntil = useStore((s) => s.game.frenzyUntil);
  const updateReady = useStore((s) => s.ui.updateReady);
  const saveFailed = useStore((s) => s.ui.saveFailed);
  const openModal = useStore((s) => s.openModal);
  const game = useStore((s) => s.game);
  const now = useGameNow();
  const income = totalIncome(game, now);
  const frenzyLeft = Math.max(0, frenzyUntil - now);
  const comboLeft = combo > 0 ? Math.max(0, 1 - (now - lastRevealAt) / ECON.COMBO_WINDOW_MS) : 0;

  // Two rows of fixed height: badges coming and going (红包, 连刮, 福, buffs) never change the
  // header's height, so the card below never moves under a scratching finger.
  return (
    <header className="hud">
      <h1 className="sr-only">{t('刮刮喵')}</h1>
      {/* Badges that don't fit a narrow screen drop out whole, least important last in each group
          (wrapped onto a hidden second line): nothing is ever cut in half or pushed off the edge. */}
      <div className="hud-row">
        <div className="hud-coins" id="hud-coins">
          <CoinIcon className="coin-ic" />
          <AnimatedNumber value={coins} className="amount" />
        </div>
        <div className="hud-side">
          <div className="hud-pills fit">
            {saveFailed && (
              <button className="pill warn" onClick={() => openModal({ kind: 'export' })} data-testid="save-failed" title={t('进度没能保存：点这里导出存档码')}>
                ⚠️ {t('未保存')}
              </button>
            )}
            {updateReady && (
              <button className="pill gold" onClick={() => location.reload()} data-testid="update-ready" title={t('有新版本：点一下更新')}>
                ↻ {t('更新')}
              </button>
            )}
            {(fu > 0 || fuTotal > 0) && (
              <span className="pill" title={t('福气')} aria-label={`${t('福气')} ${fmt(fu)}`}>
                <FuIcon /> {fmt(fu)}
              </span>
            )}
          </div>
          {/* news sits here, beside the coin count: the total is never hidden */}
          <Toasts />
        </div>
      </div>
      <div className="hud-row sub">
        <div className="hud-rate num fit">
          {/* boosted income shows in gold (and ⚡ while the cats work overtime), even when there is no
              room for the boost's own label */}
          <span className={frenzyLeft > 0 || (cheering(game, now) && income > 0) ? 'frenzy' : undefined}>
            {frenzyLeft > 0 ? '⚡' : ''}
            {t('+{n}/秒', { n: fmt(income) })}
          </span>
          {frenzyLeft > 0 && (
            <span className="frenzy" title={t('猫咪集体加班：刮卡速度 ×{x}', { x: ECON.FRENZY_MULT })} data-testid="frenzy">
              {t('加班×{x} {s}s', { x: ECON.FRENZY_MULT, s: Math.ceil(frenzyLeft / 1000) })}
            </span>
          )}
          {cheering(game, now) && income > 0 && (
            <span className="frenzy" data-testid="cheering" title={t('猫咪助威：你在刮卡时猫咪刮得更快')}>
              {t('助威+{n}%', { n: Math.round(cheerBoost(game) * 100) })}
            </span>
          )}
        </div>
        <div className="hud-pills fit">
          <Envelope />
          {combo > 1 && comboLeft > 0 && (
            <span className="pill gold combo-pill" title={t('连刮：{s} 秒内接着刮，奖金更高', { s: ECON.COMBO_WINDOW_MS / 1000 })} data-testid="combo">
              🔥{t('连刮')} {combo}
              <i className="bar" style={{ width: `${comboLeft * 100}%` }} />
            </span>
          )}
        </div>
      </div>
    </header>
  );
}

/* ---------------- tab bar ---------------- */

const TABS: [Tab, string, string][] = [
  ['scratch', '刮卡', 'ticket'],
  ['cats', '猫咪', 'cat'],
  ['upgrades', '升级', 'up'],
  ['gift', '送卡', 'gift'],
  ['me', '我的', 'user'],
];

export function TabBar() {
  const tab = useStore((s) => s.ui.tab);
  const setTab = useStore((s) => s.setTab);
  const g = useStore((s) => s.game);
  const seen = useStore((s) => s.ui.seenAchievements);
  const now = useGameNow();
  const dots: Partial<Record<Tab, boolean>> = {
    scratch: g.pending.length > 0 || dailyAvailable(g, now),
    // dots only point at things the player can actually do (a challenge's rule may forbid some)
    cats:
      (g.challenge !== 'nocats' && g.tiers.some((tr, i) => tr.unlocked && g.coins >= catCost(i + 1, tr.cats, 1))) ||
      g.tiers.some((_, i) => L.canUnlockTier(g, i + 1)),
    upgrades:
      UPGRADES.some((u) => L.canBuyUpgrade(g, u.id)) ||
      prestigeGain(g) >= Math.max(5, g.fuTotal) ||
      TALENTS.some((tal) => canBuyTalent(g, tal.id)),
    me: Object.keys(g.achievements).length > seen,
  };
  return (
    <nav className="tabbar" aria-label={t('主菜单')}>
      <div
        className="tablist"
        role="tablist"
        aria-label={t('主菜单')}
        // the arrow keys move between tabs (as a tab list does); Tab goes on to the page
        onKeyDown={(e) => {
          const i = TABS.findIndex(([id]) => id === tab);
          const to = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : -2;
          if (to === -2) return;
          e.preventDefault();
          const next = TABS[(to + TABS.length) % TABS.length][0];
          setTab(next);
          (e.currentTarget.querySelector(`[data-testid="tab-${next}"]`) as HTMLElement | null)?.focus();
        }}
      >
      {TABS.map(([id, label, icon]) => (
        <button
          key={id}
          className="tab"
          role="tab"
          aria-selected={tab === id}
          tabIndex={tab === id ? 0 : -1}
          onClick={() => {
            sfx.unlock();
            if (tab !== id) sfx.click();
            setTab(id);
          }}
          data-testid={`tab-${id}`}
        >
          <Icon name={icon} />
          {t(label)}
          {dots[id] && tab !== id && <span className="dot" aria-label={t('有新内容')} />}
        </button>
      ))}
      </div>
    </nav>
  );
}

/** The one line that says what the coins are (and aren't): in the tutorial, the rules and 关于. */
const noCash = () => t('喵币只在游戏里用：不能购买，不能提现，没有现金价值。');

/** The privacy policy page: on the public site (the apps open it in the browser), else next to this page. */
function privacyUrl(): string {
  return `${shareBase(isNative) ?? './'}privacy.html`;
}

/* ---------------- toasts ---------------- */


export function Toasts() {
  const toasts = useStore((s) => s.ui.toasts);
  const ref = useRef<HTMLDivElement>(null);
  // too long to sit beside the coin count: it takes the whole header row for its moment
  const [wide, setWide] = useState(false);
  const shown = toasts[toasts.length - 1]?.id;
  useLayoutEffect(() => {
    const el = ref.current;
    const side = el?.parentElement;
    if (!el || !side) return;
    // News sits beside the coin count when its words fit there; when they don't (a narrow phone, large
    // text, a long message) it takes the whole row for its moment rather than being cut off.
    const fit = () => {
      const toast = el.querySelector<HTMLElement>('.toast');
      const words = toast?.querySelector<HTMLElement>(':scope > div');
      if (!toast || !words) return setWide(false);
      // the words' own width (a line box stretches to the toast, so measure its text instead)
      const textWidth = (l: Element) => {
        const r = document.createRange();
        r.selectNodeContents(l);
        return r.getBoundingClientRect().width;
      };
      // around the words: padding, border, the icon and the gap (fixed, whichever mode it is in)
      const cs = getComputedStyle(toast);
      const px = (v: string) => parseFloat(v) || 0;
      const icon = toast.querySelector<HTMLElement>('.ic')?.offsetWidth ?? 0;
      const chrome = px(cs.paddingLeft) + px(cs.paddingRight) + px(cs.borderLeftWidth) + px(cs.borderRightWidth) + icon + px(cs.columnGap);
      const need = chrome + Math.max(0, ...[...words.children].map(textWidth)) + 1;
      setWide(need > side.getBoundingClientRect().width);
    };
    fit();
    // the room changes with the coin count's width, the screen and the text size
    const ro = new ResizeObserver(fit);
    ro.observe(side);
    return () => ro.disconnect();
  }, [shown]);
  // the whole row: laid out against the header row itself (no measured offset that could go stale
  // when the coin count changes width)
  useLayoutEffect(() => {
    const side = ref.current?.parentElement;
    side?.classList.toggle('news-wide', wide);
    return () => side?.classList.remove('news-wide');
  }, [wide]);
  return (
    // seen here; heard through NewsAnnouncer (this header is out of reach while a dialog is up)
    <div className="toasts" aria-hidden ref={ref}>
      {/* one at a time, beside the coin count: the rest wait their turn (see the store) */}
      {toasts.slice(-1).map((n) => (
        <div key={n.id} className={`toast ${n.tone}`}>
          <span className="ic">{n.icon}</span>
          <div>
            <b>{n.title}</b>
            {n.body && <small>{n.body}</small>}
          </div>
        </div>
      ))}
    </div>
  );
}

/** The news, for screen readers: outside the part of the page a dialog makes inert, so news raised
 *  while a dialog is up (e.g. "存档码已复制") is still announced. */
export function NewsAnnouncer() {
  const n = useStore((s) => s.ui.toasts[s.ui.toasts.length - 1]);
  return (
    <div className="sr-only" role="status" aria-live="polite" data-testid="news-announcer">
      {n ? (n.body ? t('{title}，{body}', { title: n.title, body: n.body }) : n.title) : ''}
    </div>
  );
}

/* ---------------- red envelope ---------------- */

/** The red envelope sits in the header row as a pill: it never covers a card, a result, the gift
 *  editor or the other pills, and it is in the same place every time. */
export function Envelope() {
  const ev = useStore((s) => s.game.event);
  const catchEvent = useStore((s) => s.catchEvent);
  const first = useStore((s) => s.game.stats.eventsCaught === 0);
  if (!ev) return null;
  return (
    <button
      key={ev.id}
      className="pill envelope"
      onClick={(e) => {
        sfx.unlock();
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
        fx.sparkle(r.left + r.width / 2, r.top + r.height / 2, 18, '#FFD54A');
        catchEvent();
      }}
      // its full name for screen readers (抢红包 in Chinese); on the pill a short word beside the envelope
      aria-label={t('抢{envelope}', { envelope: t('红包') })}
      data-testid="envelope"
    >
      <svg viewBox="0 0 66 84" width="18" height="23" aria-hidden>
        <rect x="3" y="3" width="60" height="78" rx="9" fill="#E8302A" stroke="#2b1a14" strokeWidth="5" />
        <path d="M3 26c10 12 50 12 60 0" fill="#C92019" stroke="#2b1a14" strokeWidth="5" />
        <circle cx="33" cy="34" r="12" fill="#FFC83D" stroke="#2b1a14" strokeWidth="5" />
      </svg>
      {first ? t('抢红包!') : t('抢红包')}
      <EnvelopeTimer until={ev.until} />
    </button>
  );
}

/** The envelope's time bar: one animation over the time it really has left, started once. (Setting
 *  the duration again on every tick restarted the bar each time, so it ran out at half the time.) */
function EnvelopeTimer({ until }: { until: number }) {
  const [left] = useState(() => Math.max(0, until - Date.now()) / 1000);
  return (
    <span className="timer">
      <i style={{ '--life': `${left}s` } as React.CSSProperties} />
    </span>
  );
}

/* ---------------- modals ---------------- */

/** A prize level as the card itself names it: 宾果 by its pattern, 集字 by how many words it takes. */
function prizeLabel(mechanic: string, level: number): string {
  const name = t(LEVEL_NAMES[level]);
  if (mechanic === 'bingo') return t('{pattern}（{level}）', { pattern: t(BINGO_PATTERNS.find((p) => p.level === level)?.name ?? LEVEL_NAMES[level]), level: name });
  if (mechanic === 'words') return level === 1 ? t('拼成 1 个词（{level}）', { level: name }) : t('拼成 {n} 个词（{level}）', { n: level, level: name });
  return name;
}

/** A bingo pattern's name, as the board's legend shows it. */
const patternName = (level: number) => t(BINGO_PATTERNS.find((p) => p.level === level)?.name ?? '');

/** The code is taken once when the dialog opens, so it can be selected and copied by hand. */
function ExportBox() {
  const close = useStore((s) => s.closeModal);
  const toast = useStore((s) => s.toast);
  const [code] = useState(() => exportCode(useStore.getState().snapshot()));
  return (
    <>
      <h2>{t('导出存档码')}</h2>
      <p className="muted">{t('复制下面整段文字，在新设备的「我的 › 设置 › 导入存档码」里粘贴。')}</p>
      <textarea className="input" readOnly value={code} onFocus={(e) => e.currentTarget.select()} style={{ fontSize: 12, minHeight: 120 }} data-testid="export-code" />
      <div className="actions">
        <button
          className="btn primary big"
          onClick={async () => {
            const ok = await copyText(code);
            toast(ok ? { icon: '📋', title: t('存档码已复制'), tone: 'good' } : { icon: '⚠️', title: t('复制失败'), body: t('请长按手动复制'), tone: 'info' });
          }}
        >
          <Icon name="copy" /> {t('复制')}
        </button>
        <button className="btn" onClick={close}>
          {t('关闭')}
        </button>
      </div>
    </>
  );
}

function ImportBox() {
  const replaceAll = useStore((s) => s.replaceAll);
  const close = useStore((s) => s.closeModal);
  const toast = useStore((s) => s.toast);
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  return (
    <>
      <h2>{t('导入存档码')}</h2>
      <p className="muted">{t('粘贴从其他设备导出的存档码。当前进度会被覆盖。')}</p>
      <textarea className="input" id="import-code" value={text} onChange={(e) => setText(e.target.value)} placeholder="GGM1:..." />
      {err && <p style={{ color: 'var(--bad)', fontWeight: 800 }}>{err}</p>}
      <div className="actions">
        <button
          className="btn primary big"
          disabled={!text.trim()}
          onClick={() => {
            const save = importCode(text, Date.now());
            if (!save) {
              setErr(t('存档码无效，请确认复制完整（以 GGM1: 开头）'));
              return;
            }
            replaceAll(save);
            toast({ icon: '📦', title: t('存档已导入'), tone: 'good' });
          }}
        >
          {t('导入')}
        </button>
        <button className="btn" onClick={close}>
          {t('取消')}
        </button>
      </div>
    </>
  );
}

export function Modals() {
  const fmt = useFmt();
  const mult = useMult();
  const modal = useStore((s) => s.ui.modal);
  const close = useStore((s) => s.closeModal);
  const game = useStore((s) => s.game);
  const prestige = useStore((s) => s.prestige);
  const startChallenge = useStore((s) => s.startChallenge);
  const abandonChallenge = useStore((s) => s.abandonChallenge);
  const resetAll = useStore((s) => s.resetAll);
  const selectPending = useStore((s) => s.selectPending);
  const toast = useStore((s) => s.toast);
  if (!modal) return null;

  let body: React.ReactNode = null;
  switch (modal.kind) {
    case 'offline': {
      const r = modal.report;
      body = (
        <>
          <div className="hero">
            <CatFace look={tierDef(1).cat} size={96} sleeping />
          </div>
          <h2>{t('欢迎回来！')}</h2>
          <p style={{ textAlign: 'center' }}>
            {t('离开了 {d}', { d: formatDuration(r.elapsed) })}
            {r.elapsed > r.seconds + 1 && <> · {t('最多算 {d}', { d: formatDuration(r.seconds) })}</>}
          </p>
          <div className="amount">
            <CoinIcon /> +{fmt(r.earned)}
          </div>
          <p className="muted" style={{ textAlign: 'center' }}>{t('效率 {n}%', { n: Math.round(offlineEfficiency(game) * 100) })}</p>
          <div className="actions">
            <button className="btn primary big" onClick={close} data-testid="offline-ok">
              {t('收下')}
            </button>
          </div>
        </>
      );
      break;
    }
    case 'prestige': {
      const gain = prestigeGain(game);
      const pendingCount = game.pending.length + (game.current && !game.current.revealed ? 1 : 0);
      body = (
        <>
          <div className="hero">🔄</div>
          <h2>{t('确定转运吗？')}</h2>
          <div className="amount">
            <FuIcon /> +{fmt(gain)}
          </div>
          <p>
            <b>{t('会清零：')}</b>
            {resetCleared(game)}
          </p>
          <p>
            <b>{t('会保留：')}</b>
            {t('福气、天赋、成就、图鉴、统计、送出的卡')}
          </p>
          <p>
            {t('转运后所有奖金 ×{after}（现在 ×{now}）', {
              after: mult(1 + (game.talents.fortune ? 0.1 : ECON.FU_BONUS) * (game.fuTotal + gain)),
              now: mult(1 + fuBonusPer(game) * game.fuTotal),
            })}
          </p>
          {game.challenge && (
            <p style={{ color: 'var(--bad)', fontWeight: 800 }}>{t('转运会结束正在进行的挑战「{name}」，之后随时可以再开。', { name: t(L.challengeDef(game.challenge).name) })}</p>
          )}
          {pendingCount > 0 && <p style={{ color: 'var(--bad)', fontWeight: 800 }}>{t('注意：还有 {n} 张没刮的卡，转运后会作废。', { n: pendingCount })}</p>}
          <div className="actions">
            <button
              className="btn red big"
              data-testid="prestige-confirm"
              onClick={() => {
                close();
                const g = prestige();
                if (g > 0) {
                  const here = useStore.getState().ui.tab === 'upgrades';
                  toast({ icon: '🔄', title: t('转运成功，获得 {n} 点福气', { n: fmt(g) }), body: here ? t('下面就能点亮天赋') : t('新的一轮开始了'), tone: 'gold' });
                }
              }}
            >
              {t('转运')}
            </button>
            <button className="btn" onClick={close}>
              {t('再想想')}
            </button>
          </div>
        </>
      );
      break;
    }
    case 'reward': {
      const r = modal.reward;
      body =
        r.kind === 'golden' ? (
          <>
            <div className="hero">🌟</div>
            <h2>{t('抢到一张金卡！')}</h2>
            <p style={{ textAlign: 'center' }}>
              {t('「{name}」金卡必中，奖金 ×{x}，还要亲手刮才算数。', { name: t(tierDef(r.card.tier).name), x: goldenMult(game) })}
            </p>
            <div className="actions">
              <button
                className="btn primary big"
                data-testid="golden-now"
                onClick={() => {
                  close();
                  if (game.pending.some((c) => c.uid === r.card.uid)) selectPending(r.card.uid);
                }}
              >
                {t('马上刮')}
              </button>
              <button className="btn" onClick={close}>
                {t('放进待刮区')}
              </button>
            </div>
          </>
        ) : r.kind === 'frenzy' ? (
          <>
            <div className="hero">⚡</div>
            <h2>{t('猫咪集体加班！')}</h2>
            <p style={{ textAlign: 'center' }}>{t('接下来 {s} 秒，所有猫咪刮卡速度 ×{x}', { s: r.seconds, x: ECON.FRENZY_MULT })}</p>
            <div className="actions">
              <button className="btn primary big" onClick={close}>
                {t('冲！')}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="hero">🧧</div>
            <h2>{t('红包到账')}</h2>
            <div className="amount">
              <CoinIcon /> +{fmt(r.amount)}
            </div>
            <div className="actions">
              <button className="btn primary big" onClick={close}>
                {t('收下')}
              </button>
            </div>
          </>
        );
      break;
    }
    case 'bigwin': {
      const s = modal.summary;
      const title = s.prize > 0 ? (s.level >= 7 ? t('头奖！！！') : s.level >= 6 ? t('巨奖！') : s.level >= 5 ? t('大奖！') : t(LEVEL_NAMES[s.level] + '|title')) : t('红利到手');
      body = (
        <>
          <div className="hero">{s.level >= 7 ? '👑' : s.level >= 5 ? '🎉' : s.kind === 'golden' ? '🌟' : '🎁'}</div>
          <h2>{title}</h2>
          <div className="amount">
            <CoinIcon /> +{fmt(s.payout)}
          </div>
          <div className="breakdown">
            {s.prize > 0 && (
              <span>
                {t('票面')} {fmt(s.base)}
              </span>
            )}
            {s.prize > 0 && s.bonus > 1 && (
              <span>
                {t('加成')} ×{mult(s.bonus)}
              </span>
            )}
            {s.prize > 0 && s.manual > 1 && (
              <span>
                {t('手刮')} ×{s.manual}
              </span>
            )}
            {s.kindMult > 1 && (
              <span>
                {s.kind === 'golden' ? t('金卡') : t('福袋')} ×{s.kindMult}
              </span>
            )}
            {s.comboMult > 1 && (
              <span>
                {t('连刮')} ×{mult(s.comboMult)}
              </span>
            )}
            {s.cheer > 0 && (
              <span>
                {s.kind === 'golden' ? t('金卡红利') : t('福袋红利')} +{fmt(s.cheer)}
              </span>
            )}
          </div>
          <div className="actions">
            <button className="btn primary big" onClick={close} data-testid="bigwin-ok">
              {t('太棒了')}
            </button>
          </div>
        </>
      );
      break;
    }
    case 'export':
      body = <ExportBox />;
      break;
    case 'import':
      body = <ImportBox />;
      break;
    case 'reset':
      body = (
        <>
          <div className="hero">⚠️</div>
          <h2>{t('清空全部进度？')}</h2>
          <p>{t('金币、猫咪、福气、天赋、成就、图鉴和做过的卡都会删除，无法恢复。建议先导出存档码。')}</p>
          <div className="actions">
            <button
              className="btn red big"
              onClick={() => {
                resetAll();
                toast({ icon: '🧹', title: t('已重新开始'), tone: 'info' });
              }}
            >
              {t('确认清空')}
            </button>
            <button className="btn" onClick={close}>
              {t('取消')}
            </button>
          </div>
        </>
      );
      break;
    case 'about':
      body = (
        <>
          <div className="hero">
            <CatFace look={tierDef(12).cat} size={96} />
          </div>
          <h2>{t('刮刮喵')}</h2>
          <p>{t('猫咪开的刮卡小铺：亲手刮、雇猫刮，再把惊喜卡送给朋友。娱乐卡，非彩票。')}</p>
          <p className="muted">{t('{nocash}概率在「我的 › 图鉴」公示。', { nocash: noCash() })}</p>
          <p className="muted">{t('进度只存在你的设备上。版本 {v}', { v: __APP_VERSION__ })}</p>
          <p className="muted">
            <a className="text-link" href={privacyUrl() + (lang() === 'en' ? '#en' : '')} target="_blank" rel="noopener" data-testid="privacy-link">
              {t('隐私政策')}
            </a>
          </p>
          <div className="actions">
            <button className="btn primary" onClick={close}>
              {t('好的')}
            </button>
          </div>
        </>
      );
      break;
    case 'break': {
      const session = useStore.getState().ui.session;
      body = (
        <>
          <div className="hero">🍵</div>
          <h2>{t('歇一会儿吧')}</h2>
          <p>{t('连续玩了 {n} 分钟，起来走走吧。', { n: modal.minutes })}</p>
          <p className="muted">
            {t('这次亲手刮了 {cards} 张 · 赚了 {coins}', { cards: fmt(game.stats.handCards - session.handCards), coins: fmt(game.stats.lifetimeEarned - session.earned) })}
          </p>
          <div className="actions">
            <button className="btn primary" onClick={close} data-testid="break-ok">
              {t('好的')}
            </button>
          </div>
        </>
      );
      break;
    }
    case 'ending':
      body = (
        <>
          <div className="hero">🏆</div>
          <h2>{t('大结局：十二金卡老店')}</h2>
          <p>{t('十二种卡的每个奖级都刮出来了！')}</p>
          <dl className="stats-list">
            <dt>{t('游戏时长')}</dt>
            <dd>{formatDuration(game.stats.timePlayedMs / 1000)}</dd>
            <dt>{t('亲手刮开')}</dt>
            <dd>{t('{n} 张', { n: fmt(game.stats.handCards) })}</dd>
            <dt>{t('猫咪刮开')}</dt>
            <dd>{t('{n} 张', { n: fmt(game.stats.catCards) })}</dd>
            <dt>{t('转运|count')}</dt>
            <dd>{t('{n} 次', { n: game.prestiges })}</dd>
            <dt>{t('完成挑战')}</dt>
            <dd>{t('{n} 个', { n: Object.keys(game.challengesDone).length })}</dd>
          </dl>
          <div className="actions">
            <button className="btn primary big" onClick={close} data-testid="ending-ok">
              {t('继续经营')}
            </button>
          </div>
        </>
      );
      break;
    case 'abandon': {
      const c = game.challenge ? L.challengeDef(game.challenge) : null;
      body = c ? (
        <>
          <div className="hero">🏳️</div>
          <h2>{t('放弃挑战「{name}」？', { name: t(c.name) })}</h2>
          <p>{t('限制会立刻解除，这一轮照常继续：金币、猫咪、升级都不受影响。这个挑战以后随时可以再开。')}</p>
          <div className="actions">
            <button
              className="btn red big"
              onClick={() => {
                close();
                abandonChallenge();
              }}
              data-testid="confirm-abandon"
            >
              {t('放弃挑战')}
            </button>
            <button className="btn" onClick={close}>
              {t('继续挑战')}
            </button>
          </div>
        </>
      ) : (
        <>
          <h2>{t('这个挑战已经结束了')}</h2>
          <p className="muted">{t('不用再放弃了，这一轮照常继续。')}</p>
          <div className="actions">
            <button className="btn primary" onClick={close}>
              {t('好的')}
            </button>
          </div>
        </>
      );
      break;
    }
    case 'challenge': {
      const c = L.challengeDef(modal.id);
      const gain = prestigeGain(game);
      const unscratched = game.pending.length + (game.current && !game.current.revealed ? 1 : 0);
      body = (
        <>
          <div className="hero">{c.icon}</div>
          <h2>{t('挑战「{name}」', { name: t(c.name) })}</h2>
          <p>
            <b>{t('规则：')}</b>
            {t(c.rule)}
          </p>
          <p>
            <b>{t('目标：')}</b>
            {challengeGoalText(c, game, fmt)}
          </p>
          <p>
            <b>{t('奖励：')}</b>
            {t(c.reward)}
          </p>
          <p className="muted">
            {gain >= 1
              ? t('开始后会像转运一样重开这一轮：金币、猫咪、升级和卡种清零，本轮可得的 {n} 点福气照常领取。挑战中随时可以放弃：放弃后限制解除、这一轮照常继续。', { n: fmt(gain) })
              : t('开始后会像转运一样重开这一轮：金币、猫咪、升级和卡种清零。挑战中随时可以放弃：放弃后限制解除、这一轮照常继续。')}
          </p>
          {game.challenge && game.challenge !== c.id && (
            <p style={{ color: 'var(--bad)', fontWeight: 800 }}>{t('正在进行的挑战「{name}」会结束。', { name: t(L.challengeDef(game.challenge).name) })}</p>
          )}
          {unscratched > 0 && (
            <p style={{ color: 'var(--bad)', fontWeight: 800 }}>{t('注意：还有 {n} 张没刮的卡，开始挑战后会作废。先刮完再开始也可以。', { n: unscratched })}</p>
          )}
          <div className="actions">
            <button
              className="btn primary big"
              onClick={() => {
                close();
                const got = startChallenge(c.id);
                // it starts like a 转运: the 福 it credits is news too
                if (got > 0) toast({ icon: '🔄', title: t('转运获得 {n} 点福气', { n: fmt(got) }), body: t('挑战「{name}」开始', { name: t(c.name) }), tone: 'gold' });
              }}
              data-testid="confirm-challenge"
            >
              {t('开始挑战')}
            </button>
            <button className="btn" onClick={close}>
              {t('再想想')}
            </button>
          </div>
        </>
      );
      break;
    }
    case 'rules': {
      const def = tierDef(modal.tier);
      const unit = price(modal.tier); // printed amounts; bonuses below
      const p = probsFor(game, modal.tier);
      const winRate = 1 - p[0];
      body = (
        <>
          <h2>{t('{name} · 玩法与奖级', { name: t(def.name) })}</h2>
          <p>{ruleText(generateLayout(def.mechanic, 0, seeded(modal.tier)))}</p>
          {def.mechanic === 'bingo' && (
            <p className="muted" data-testid="bingo-patterns">
              {t(
                '图案：{row}、{col}、{diag}是任意一整排、一整列、一条对角线（各五格）；{corners}是四个角；{cross}是正中的横排加竖列；{x}是两条对角线；{frame}是最外一圈十六格。免费格算已标记。',
                { row: patternName(1), col: patternName(2), diag: patternName(3), corners: patternName(4), cross: patternName(5), x: patternName(6), frame: patternName(7) },
              )}
            </p>
          )}
          <p className="muted">
            {t('每张 {price} · {risk} · {n} 次中奖机会 · 中奖率约 1:{odds}', {
              price: fmt(price(modal.tier)),
              risk: t(RISK_NAMES[def.risk]),
              n: chancesToWin(def.mechanic),
              odds: (1 / winRate).toFixed(2),
            })}
          </p>
          <p className="muted">
            {t('表里是卡面奖金，你的加成另算：奖金 ×{bonus}（福气、镀金、成就、图鉴、挑战），亲手刮再 ×{hand}。', { bonus: mult(prizeMult(game, modal.tier)), hand: manualMult(game) })}
          </p>
          <dl className="stats-list" data-testid="rules-table">
            <div style={{ display: 'contents' }}>
              <dt>{t('未中奖')}</dt>
              <dd>{formatChance(p[0])}</dd>
            </div>
            {PRIZE_MULTS.map((m, i) =>
              i === 0 ? null : (
                <div key={i} style={{ display: 'contents' }}>
                  <dt>
                    {prizeLabel(def.mechanic, i)} · {fmt(m * unit)}
                  </dt>
                  <dd>{formatChance(p[i])}</dd>
                </div>
              ),
            )}
            <div style={{ display: 'contents' }}>
              <dt>{t('平均每张返还（按票价）')}</dt>
              <dd>{Math.round(evFor(game, modal.tier) * 100)}%</dd>
            </div>
          </dl>
          <p className="muted" style={{ fontSize: 13 }}>{noCash()}</p>
          <div className="actions">
            <button className="btn primary" onClick={close}>
              {t('知道了')}
            </button>
          </div>
        </>
      );
      break;
    }
    case 'tutorial':
      body = (
        <>
          <h2>{t('怎么玩')}</h2>
          <ol style={{ paddingLeft: 20, margin: '6px 0', display: 'grid', gap: 6 }}>
            <li>{t('用手指来回抹，刮开涂层')}</li>
            <li>{t('亲手刮，奖金翻倍')}</li>
            <li>{t('{s} 秒内接着刮，奖金越叠越高', { s: ECON.COMBO_WINDOW_MS / 1000 })}</li>
            <li>{t('雇猫咪自动刮，红包点一下就拿')}</li>
          </ol>
          <p className="muted" style={{ margin: '6px 0 0', fontSize: 12 }} data-testid="no-cash">
            {noCash()}
          </p>
          <div className="actions">
            <button className="btn primary big" onClick={close} data-testid="tutorial-ok">
              {t('开刮！')}
            </button>
          </div>
        </>
      );
      break;
  }

  return (
    // a tap beside the dialog closes it, except for the two that undo a lot (a stray tap is easy there)
    <div className="modal-back" onClick={(e) => e.target === e.currentTarget && modal.kind !== 'prestige' && modal.kind !== 'reset' && close()}>
      <DialogFrame key={modal.kind} kind={modal.kind} onClose={close}>
        {body}
      </DialogFrame>
    </div>
  );
}

/** Dialogs where the first focus goes to the way out, not to the button that changes everything. */
const CAREFUL = new Set(['prestige', 'reset', 'abandon', 'challenge']);

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Where focus was before the first dialog of a run of dialogs opened: it goes back there afterwards. */
let opener: HTMLElement | null = null;

/**
 * A dialog for keyboard and screen-reader users too: it takes focus when it opens, Tab stays inside
 * it, Esc closes it, it is named by its heading, and focus returns to where it was when the last
 * dialog closes. (The page behind is made inert by the app while a dialog is up.)
 */
function DialogFrame({ kind, onClose, children }: { kind: string; onClose(): void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const closeRef = useRef(onClose);
  useLayoutEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!opener) {
      const a = document.activeElement;
      opener = a instanceof HTMLElement && a !== document.body ? a : null;
    }
    const h = el.querySelector('h2');
    if (h) {
      h.id = titleId;
      el.setAttribute('aria-labelledby', titleId);
    }
    const buttons = [...el.querySelectorAll<HTMLElement>('.actions button:not([disabled])')];
    const field = el.querySelector<HTMLElement>('textarea:not([readonly]), input:not([type=hidden])');
    const first = field ?? (CAREFUL.has(kind) ? buttons[buttons.length - 1] : buttons[0]) ?? el;
    first.focus({ preventScroll: true });
    return () => {
      // another dialog may follow straight away (the queue): only the last one gives focus back
      queueMicrotask(() => {
        if (document.querySelector('.modal[role=dialog]')) return;
        const back = opener;
        opener = null;
        if (back?.isConnected && !back.closest('[inert]')) back.focus({ preventScroll: true });
      });
    };
  }, [kind, titleId]);

  // Esc closes the dialog wherever focus is (the dialog's own close/cancel path)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault();
        closeRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const trap = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab' || !ref.current) return;
    const items = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null || x === document.activeElement);
    if (!items.length) {
      e.preventDefault();
      return;
    }
    const firstItem = items[0];
    const lastItem = items[items.length - 1];
    if (e.shiftKey && (document.activeElement === firstItem || document.activeElement === ref.current)) {
      e.preventDefault();
      lastItem.focus();
    } else if (!e.shiftKey && document.activeElement === lastItem) {
      e.preventDefault();
      firstItem.focus();
    }
  };

  return (
    <div className="modal" role="dialog" aria-modal="true" ref={ref} tabIndex={-1} onKeyDown={trap} data-testid={`dialog-${kind}`}>
      {children}
    </div>
  );
}

/* ---------------- presentation bridge: sounds, particles, haptics ---------------- */

export function FxBridge({ rootRef }: { rootRef: React.RefObject<HTMLDivElement | null> }) {
  const settings = useStore((s) => s.settings);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    sfx.setEnabled(settings.sound);
    setHapticsEnabled(settings.haptics);
    // the phone's own "reduce motion" always counts, whatever the in-game switch says
    const system = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    fx.reduced = settings.reduceMotion || system;
    rootRef.current?.classList.toggle('reduce-motion', settings.reduceMotion || system);
  }, [settings.sound, settings.haptics, settings.reduceMotion, rootRef]);

  useEffect(() => {
    if (canvasRef.current) fx.attach(canvasRef.current);
    const hudPoint = () => {
      const el = document.getElementById('hud-coins')?.getBoundingClientRect();
      return el ? { x: el.left + 22, y: el.top + el.height / 2 } : { x: 40, y: 40 };
    };
    const cardPoint = () => {
      const el = document.querySelector('[data-testid="game-card"]')?.getBoundingClientRect();
      return el ? { x: el.left + el.width / 2, y: el.top + el.height * 0.55 } : { x: innerWidth / 2, y: innerHeight / 2 };
    };
    const off = bus.on((e) => {
      switch (e.type) {
        case 'reveal': {
          const s = e.summary;
          const c = cardPoint();
          // only a card that won a prize is celebrated: the cats' cheer on a losing card is income,
          // not a win, and is never dressed up as one (no win sound, coins or success buzz)
          if (s.prize <= 0) {
            sfx.lose();
            hapticImpact('light');
            break;
          }
          const lvl = s.level;
          sfx.win(lvl);
          hapticSuccess(lvl >= 5);
          const to = hudPoint();
          fx.coins(c.x, c.y, to.x, to.y, Math.min(24, 4 + lvl * 3), () => sfx.coin());
          if (lvl >= 3 || s.kind !== 'normal') fx.confetti(c.x, c.y, 30 + lvl * 15, 0.6 + lvl * 0.12);
          if (lvl >= 5) {
            shake(rootRef.current, lvl >= 6 ? 'big' : 'small');
            fx.rain(lvl >= 7 ? 220 : 110);
          }
          break;
        }
        case 'achievement':
        case 'collection':
          sfx.sparkle();
          hapticSuccess();
          break;
        case 'milestone': {
          sfx.sparkle();
          break;
        }
        case 'purchase':
          sfx.buy();
          hapticImpact('light');
          if (e.what === 'cat' && Math.random() < 0.25) setTimeout(() => sfx.meow(), 120);
          if (e.what === 'unlock' || e.what === 'talent') {
            const p = hudPoint();
            fx.confetti(innerWidth / 2, p.y + 120, 50, 1);
          }
          break;
        case 'denied':
          sfx.denied();
          hapticImpact('medium');
          break;
        case 'event':
          sfx.envelope();
          hapticSuccess();
          break;
        case 'prestige':
          sfx.prestige();
          fx.rain(200);
          hapticSuccess(true);
          break;
        case 'daily':
          sfx.sparkle();
          break;
        case 'bigwin':
          if (e.by === 'cat') sfx.coin(3);
          break;
      }
    });
    return () => {
      off();
      fx.detach();
    };
  }, [rootRef]);

  return <canvas ref={canvasRef} className="fx-layer" aria-hidden />;
}
