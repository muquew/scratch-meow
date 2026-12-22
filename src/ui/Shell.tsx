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
import { copyText, hapticImpact, hapticSuccess, setHapticsEnabled } from '../platform/native';
import { AnimatedNumber, useFmt, useGameNow, useMult } from './components/Num';
import { CatFace } from './components/CatFace';
import { CoinIcon, FuIcon, Icon } from './components/Icon';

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
      <h1 className="sr-only">刮刮喵</h1>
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
              <button className="pill warn" onClick={() => openModal({ kind: 'export' })} data-testid="save-failed" title="进度没能保存：点这里导出存档码">
                ⚠️ 未保存
              </button>
            )}
            {updateReady && (
              <button className="pill gold" onClick={() => location.reload()} data-testid="update-ready" title="有新版本：点一下更新">
                ↻ 更新
              </button>
            )}
            {(fu > 0 || fuTotal > 0) && (
              <span className="pill" title="福气" aria-label={`福气 ${fmt(fu)}`}>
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
            {frenzyLeft > 0 ? '⚡' : ''}+{fmt(income)}/秒
          </span>
          {frenzyLeft > 0 && (
            <span className="frenzy" title={`猫咪集体加班：刮卡速度 ×${ECON.FRENZY_MULT}`} data-testid="frenzy">
              加班×{ECON.FRENZY_MULT} {Math.ceil(frenzyLeft / 1000)}s
            </span>
          )}
          {cheering(game, now) && income > 0 && (
            <span className="frenzy" data-testid="cheering" title="猫咪助威：你在刮卡时猫咪刮得更快">
              助威+{Math.round(cheerBoost(game) * 100)}%
            </span>
          )}
        </div>
        <div className="hud-pills fit">
          <Envelope />
          {combo > 1 && comboLeft > 0 && (
            <span className="pill gold combo-pill" title="连刮：12 秒内接着刮，奖金更高" data-testid="combo">
              🔥连刮 {combo}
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
      (g.challenge !== 'nocats' && g.tiers.some((t, i) => t.unlocked && g.coins >= catCost(i + 1, t.cats, 1))) ||
      g.tiers.some((_, i) => L.canUnlockTier(g, i + 1)),
    upgrades:
      UPGRADES.some((u) => L.canBuyUpgrade(g, u.id)) ||
      prestigeGain(g) >= Math.max(5, g.fuTotal) ||
      TALENTS.some((t) => canBuyTalent(g, t.id)),
    me: Object.keys(g.achievements).length > seen,
  };
  return (
    <nav className="tabbar" aria-label="主菜单">
      <div
        className="tablist"
        role="tablist"
        aria-label="主菜单"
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
          {label}
          {dots[id] && tab !== id && <span className="dot" aria-label="有新内容" />}
        </button>
      ))}
      </div>
    </nav>
  );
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
      {toasts.slice(-1).map((t) => (
        <div key={t.id} className={`toast ${t.tone}`}>
          <span className="ic">{t.icon}</span>
          <div>
            <b>{t.title}</b>
            {t.body && <small>{t.body}</small>}
          </div>
        </div>
      ))}
    </div>
  );
}

/** The news, for screen readers: outside the part of the page a dialog makes inert, so news raised
 *  while a dialog is up (e.g. "存档码已复制") is still announced. */
export function NewsAnnouncer() {
  const t = useStore((s) => s.ui.toasts[s.ui.toasts.length - 1]);
  return (
    <div className="sr-only" role="status" aria-live="polite" data-testid="news-announcer">
      {t ? `${t.title}${t.body ? `，${t.body}` : ''}` : ''}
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
      aria-label="抢红包"
      data-testid="envelope"
    >
      <svg viewBox="0 0 66 84" width="18" height="23" aria-hidden>
        <rect x="3" y="3" width="60" height="78" rx="9" fill="#E8302A" stroke="#2b1a14" strokeWidth="5" />
        <path d="M3 26c10 12 50 12 60 0" fill="#C92019" stroke="#2b1a14" strokeWidth="5" />
        <circle cx="33" cy="34" r="12" fill="#FFC83D" stroke="#2b1a14" strokeWidth="5" />
      </svg>
      {first ? '抢红包!' : '抢红包'}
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
  if (mechanic === 'bingo') return `${BINGO_PATTERNS.find((p) => p.level === level)?.name ?? LEVEL_NAMES[level]}（${LEVEL_NAMES[level]}）`;
  if (mechanic === 'words') return `拼成 ${level} 个词（${LEVEL_NAMES[level]}）`;
  return LEVEL_NAMES[level];
}

/** The code is taken once when the dialog opens, so it can be selected and copied by hand. */
function ExportBox() {
  const close = useStore((s) => s.closeModal);
  const toast = useStore((s) => s.toast);
  const [code] = useState(() => exportCode(useStore.getState().snapshot()));
  return (
    <>
      <h2>导出存档码</h2>
      <p className="muted">复制下面整段文字，在新设备的「我的 › 设置 › 导入存档码」里粘贴。</p>
      <textarea className="input" readOnly value={code} onFocus={(e) => e.currentTarget.select()} style={{ fontSize: 12, minHeight: 120 }} data-testid="export-code" />
      <div className="actions">
        <button
          className="btn primary big"
          onClick={async () => {
            const ok = await copyText(code);
            toast(ok ? { icon: '📋', title: '存档码已复制', tone: 'good' } : { icon: '⚠️', title: '复制失败，请长按手动复制', tone: 'info' });
          }}
        >
          <Icon name="copy" /> 复制
        </button>
        <button className="btn" onClick={close}>
          关闭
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
      <h2>导入存档码</h2>
      <p className="muted">粘贴从其他设备导出的存档码。当前进度会被覆盖。</p>
      <textarea className="input" id="import-code" value={text} onChange={(e) => setText(e.target.value)} placeholder="GGM1:..." />
      {err && <p style={{ color: 'var(--bad)', fontWeight: 800 }}>{err}</p>}
      <div className="actions">
        <button
          className="btn primary big"
          disabled={!text.trim()}
          onClick={() => {
            const save = importCode(text, Date.now());
            if (!save) {
              setErr('存档码无效，请确认复制完整（以 GGM1: 开头）');
              return;
            }
            replaceAll(save);
            toast({ icon: '📦', title: '存档已导入', tone: 'good' });
          }}
        >
          导入
        </button>
        <button className="btn" onClick={close}>
          取消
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
          <h2>欢迎回来！</h2>
          <p style={{ textAlign: 'center' }}>
            你离开了 {formatDuration(r.elapsed)}，猫咪们一直在刮卡
            {r.elapsed > r.seconds + 1 && <>（离线最多记 {formatDuration(r.seconds)}）</>}
          </p>
          <div className="amount">
            <CoinIcon /> +{fmt(r.earned)}
          </div>
          <p className="muted" style={{ textAlign: 'center' }}>
            离线效率 {Math.round(offlineEfficiency(game) * 100)}% · 在「升级」里加长午睡软垫可以存更久
          </p>
          <div className="actions">
            <button className="btn primary big" onClick={close} data-testid="offline-ok">
              收下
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
          <h2>确定转运吗？</h2>
          <div className="amount">
            <FuIcon /> +{fmt(gain)}
          </div>
          <p>
            <b>会清零：</b>
            {resetCleared(game)}
          </p>
          <p>
            <b>会保留：</b>福气、天赋、成就、图鉴、统计、送出的卡
          </p>
          <p>
            转运后所有奖金 ×{mult(1 + (game.talents.fortune ? 0.1 : ECON.FU_BONUS) * (game.fuTotal + gain))}
            （现在 ×{mult(1 + fuBonusPer(game) * game.fuTotal)}）
          </p>
          {game.challenge && (
            <p style={{ color: 'var(--bad)', fontWeight: 800 }}>转运会结束正在进行的挑战「{L.challengeDef(game.challenge).name}」，之后随时可以再开。</p>
          )}
          {pendingCount > 0 && <p style={{ color: 'var(--bad)', fontWeight: 800 }}>注意：还有 {pendingCount} 张没刮的卡，转运后会作废。</p>}
          <div className="actions">
            <button
              className="btn red big"
              data-testid="prestige-confirm"
              onClick={() => {
                close();
                const g = prestige();
                if (g > 0) {
                  const here = useStore.getState().ui.tab === 'upgrades';
                  toast({ icon: '🔄', title: `转运成功，获得 ${fmt(g)} 点福气`, body: here ? '下面就能点亮天赋' : '新的一轮开始了', tone: 'gold' });
                }
              }}
            >
              转运
            </button>
            <button className="btn" onClick={close}>
              再想想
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
            <h2>抢到一张金卡！</h2>
            <p style={{ textAlign: 'center' }}>
              「{tierDef(r.card.tier).name}」金卡必中，奖金 ×{goldenMult(game)}，还要亲手刮才算数。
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
                马上刮
              </button>
              <button className="btn" onClick={close}>
                放进待刮区
              </button>
            </div>
          </>
        ) : r.kind === 'frenzy' ? (
          <>
            <div className="hero">⚡</div>
            <h2>猫咪集体加班！</h2>
            <p style={{ textAlign: 'center' }}>
              接下来 {r.seconds} 秒，所有猫咪刮卡速度 ×{ECON.FRENZY_MULT}
            </p>
            <div className="actions">
              <button className="btn primary big" onClick={close}>
                冲！
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="hero">🧧</div>
            <h2>红包到账</h2>
            <div className="amount">
              <CoinIcon /> +{fmt(r.amount)}
            </div>
            <div className="actions">
              <button className="btn primary big" onClick={close}>
                收下
              </button>
            </div>
          </>
        );
      break;
    }
    case 'bigwin': {
      const s = modal.summary;
      const title = s.prize > 0 ? (s.level >= 7 ? '头奖！！！' : s.level >= 6 ? '巨奖！' : s.level >= 5 ? '大奖！' : LEVEL_NAMES[s.level]) : '红利到手';
      body = (
        <>
          <div className="hero">{s.level >= 7 ? '👑' : s.level >= 5 ? '🎉' : s.kind === 'golden' ? '🌟' : '🎁'}</div>
          <h2>{title}</h2>
          <div className="amount">
            <CoinIcon /> +{fmt(s.payout)}
          </div>
          <div className="breakdown">
            {s.prize > 0 && <span>票面 {fmt(s.base)}</span>}
            {s.prize > 0 && s.bonus > 1 && <span>加成 ×{mult(s.bonus)}</span>}
            {s.prize > 0 && s.manual > 1 && <span>手刮 ×{s.manual}</span>}
            {s.kindMult > 1 && <span>{s.kind === 'golden' ? '金卡' : '福袋'} ×{s.kindMult}</span>}
            {s.comboMult > 1 && <span>连刮 ×{mult(s.comboMult)}</span>}
            {s.cheer > 0 && <span>{s.kind === 'golden' ? '金卡' : '福袋'}红利 +{fmt(s.cheer)}</span>}
          </div>
          <div className="actions">
            <button className="btn primary big" onClick={close} data-testid="bigwin-ok">
              太棒了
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
          <h2>清空全部进度？</h2>
          <p>金币、猫咪、福气、天赋、成就、图鉴和做过的卡都会删除，无法恢复。建议先导出存档码。</p>
          <div className="actions">
            <button
              className="btn red big"
              onClick={() => {
                resetAll();
                toast({ icon: '🧹', title: '已重新开始', tone: 'info' });
              }}
            >
              确认清空
            </button>
            <button className="btn" onClick={close}>
              取消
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
          <h2>刮刮喵</h2>
          <p>一家由猫咪经营的刮刮卡小铺：亲手刮卡、雇猫自动刮、升级、转运，再把惊喜刮刮卡送给朋友。</p>
          <p className="muted">
            纯娱乐小游戏。金币只是游戏里的数字：不能充值、不能购买、不能兑换任何东西。每种卡的中奖概率点卡头的「?」就能看，「我的 › 图鉴」底部有完整的概率公示，没有暗改。
          </p>
          <p className="muted">进度只保存在你的设备上，不上传任何服务器。版本 {__APP_VERSION__}</p>
          <div className="actions">
            <button className="btn primary" onClick={close}>
              好的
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
          <h2>歇一会儿吧</h2>
          <p>你已经连续玩了 {modal.minutes} 分钟。起来走走、喝口水，猫咪会帮你看店，离开期间的收益照常累积。</p>
          <p className="muted">
            这次一共亲手刮了 {fmt(game.stats.handCards - session.handCards)} 张，赚到 {fmt(game.stats.lifetimeEarned - session.earned)} 金币。提醒间隔可以在「我的 › 设置」里改或关掉。
          </p>
          <div className="actions">
            <button className="btn primary" onClick={close} data-testid="break-ok">
              好的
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
          <h2>大结局：十二金卡老店</h2>
          <p>
            十二种刮刮卡的每一个奖级，都被你和猫咪们刮出来过了。小小的刮卡铺，成了远近闻名的老店。谢谢你一路刮到这里！
          </p>
          <dl className="stats-list">
            <dt>游戏时长</dt>
            <dd>{formatDuration(game.stats.timePlayedMs / 1000)}</dd>
            <dt>亲手刮开</dt>
            <dd>{fmt(game.stats.handCards)} 张</dd>
            <dt>猫咪刮开</dt>
            <dd>{fmt(game.stats.catCards)} 张</dd>
            <dt>转运</dt>
            <dd>{game.prestiges} 次</dd>
            <dt>完成挑战</dt>
            <dd>{Object.keys(game.challengesDone).length} 个</dd>
          </dl>
          <p className="muted">游戏会继续：没完成的挑战、成就和更大的数字都还在。想休息也完全可以，店会一直在这里。</p>
          <div className="actions">
            <button className="btn primary big" onClick={close} data-testid="ending-ok">
              继续经营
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
          <h2>放弃挑战「{c.name}」？</h2>
          <p>限制会立刻解除，这一轮照常继续：金币、猫咪、升级都不受影响。这个挑战以后随时可以再开。</p>
          <div className="actions">
            <button
              className="btn red big"
              onClick={() => {
                close();
                abandonChallenge();
              }}
              data-testid="confirm-abandon"
            >
              放弃挑战
            </button>
            <button className="btn" onClick={close}>
              继续挑战
            </button>
          </div>
        </>
      ) : (
        <>
          <h2>这个挑战已经结束了</h2>
          <p className="muted">不用再放弃了，这一轮照常继续。</p>
          <div className="actions">
            <button className="btn primary" onClick={close}>
              好的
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
          <h2>挑战「{c.name}」</h2>
          <p>
            <b>规则：</b>
            {c.rule}
          </p>
          <p>
            <b>目标：</b>
            {challengeGoalText(c, game, fmt)}
          </p>
          <p>
            <b>奖励：</b>
            {c.reward}
          </p>
          <p className="muted">
            开始后会像转运一样重开这一轮：金币、猫咪、升级和卡种清零{gain >= 1 ? `，本轮可得的 ${fmt(gain)} 点福气照常领取` : ''}。挑战中随时可以放弃：放弃后限制解除、这一轮照常继续。
          </p>
          {game.challenge && game.challenge !== c.id && (
            <p style={{ color: 'var(--bad)', fontWeight: 800 }}>正在进行的挑战「{L.challengeDef(game.challenge).name}」会结束。</p>
          )}
          {unscratched > 0 && <p style={{ color: 'var(--bad)', fontWeight: 800 }}>注意：还有 {unscratched} 张没刮的卡，开始挑战后会作废。先刮完再开始也可以。</p>}
          <div className="actions">
            <button
              className="btn primary big"
              onClick={() => {
                close();
                const got = startChallenge(c.id);
                // it starts like a 转运: the 福 it credits is news too
                if (got > 0) toast({ icon: '🔄', title: `转运获得 ${fmt(got)} 点福气`, body: `挑战「${c.name}」开始`, tone: 'gold' });
              }}
              data-testid="confirm-challenge"
            >
              开始挑战
            </button>
            <button className="btn" onClick={close}>
              再想想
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
          <h2>{def.name} · 玩法与奖级</h2>
          <p>{ruleText(generateLayout(def.mechanic, 0, seeded(modal.tier)))}</p>
          {def.mechanic === 'bingo' && (
            <p className="muted" data-testid="bingo-patterns">
              图案：横线、竖线、斜线是任意一整排、一整列、一条对角线（各五格）；四角是四个角；十字是正中的横排加竖列；X 形是两条对角线；外框是最外一圈十六格。免费格算已标记。
            </p>
          )}
          <p className="muted">
            每张 {fmt(price(modal.tier))} · {RISK_NAMES[def.risk]} · {chancesToWin(def.mechanic)} 次中奖机会 · 中奖率约 1:{(1 / winRate).toFixed(2)}
          </p>
          <p className="muted">
            下表是票面印的奖金。你的加成在兑奖时另算：奖金 ×{mult(prizeMult(game, modal.tier))}（福气、镀金、成就、图鉴、挑战），亲手刮再 ×{manualMult(game)}。
          </p>
          <dl className="stats-list" data-testid="rules-table">
            <div style={{ display: 'contents' }}>
              <dt>未中奖</dt>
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
              <dt>平均每张返还（按票价）</dt>
              <dd>{Math.round(evFor(game, modal.tier) * 100)}%</dd>
            </div>
          </dl>
          <p className="muted" style={{ fontSize: 13 }}>
            和现实不一样：现实中的即开型彩票，每张平均只返还票价的六到七成（国内法定返奖率 65%），大约每三四张才中一次奖，买得越多平均亏得越多。这里为了好玩，奖金调得远比现实慷慨；金币也只是游戏里的数字，不能兑换任何东西。
          </p>
          <div className="actions">
            <button className="btn primary" onClick={close}>
              知道了
            </button>
          </div>
        </>
      );
      break;
    }
    case 'tutorial':
      body = (
        <>
          <h2>怎么玩</h2>
          <ol style={{ paddingLeft: 20, margin: '6px 0', display: 'grid', gap: 6 }}>
            <li>
              <b>买卡、刮卡：</b>用手指来回抹（点一下不算）。卡上的图案、号码、金额都刮出来，这张卡就刮完了。亲手刮的奖金翻倍。
            </li>
            <li>
              <b>连着刮：</b>{ECON.COMBO_WINDOW_MS / 1000} 秒内刮下一张，奖金一层层往上加。
            </li>
            <li>
              <b>雇猫咪：</b>猫咪会自己买卡刮卡，奖金都归你；你在刮的时候它们干得更快。
            </li>
            <li>
              <b>抢红包：</b>顶上时不时飘来红包，点一下就是你的。
            </li>
          </ol>
          <p className="muted" style={{ margin: '6px 0 0' }}>升级、新卡、转运、挑战和送卡，玩到了会一个个告诉你。每张卡的玩法点卡头的「?」就能看。</p>
          <div className="actions">
            <button className="btn primary big" onClick={close} data-testid="tutorial-ok">
              开刮！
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
