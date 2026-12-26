import { useEffect, useState } from 'react';
import { ACHIEVEMENTS, ECON, LEVEL_NAMES, PRIZE_MULTS, RISK_NAMES, TIERS, UPGRADES, type RiskProfile } from '../../game/config';
import { achievementCount, bonusAchievementCount, collectionComplete, evFor, probsFor, totalCats } from '../../game/economy';
import { formatChance, formatDuration, type NumberFormat } from '../../game/format';
import { statValue } from '../../game/logic';
import { useStore } from '../../game/store';
import { Icon } from '../components/Icon';
import { useFmt, useGameNow } from '../components/Num';
import { copyText, isNative, requestReminderPermission, storageGet, storageRemove } from '../../platform/native';
import { BACKUP_KEY, NF_CHOSEN_KEY, numberFormatChosen } from '../../game/save';
import { INSTALL_STEPS, promptInstall, useInstallWay } from '../../platform/install';
import { chooseLang, lang, langChoice, t, type LangChoice } from '../../i18n';

/** A list in running text: 喵喵三连、翻倍喵 / Triple Meow, Multiplier Meow. */
const listSep = () => (lang() === 'en' ? ', ' : '、');

/** Published odds: exactly what the game rolls, at the player's current luck, for each risk profile. */
function Odds() {
  const game = useStore((s) => s.game);
  const luck = game.upgrades.luck;
  const profiles: RiskProfile[] = ['steady', 'balanced', 'volatile'];
  const tierOf = (r: RiskProfile) => TIERS.find((def) => def.risk === r)!.id;
  const tables = profiles.map((r) => probsFor(game, tierOf(r)));
  return (
    <div className="panel">
      <h2>{t('概率公示')}</h2>
      <p className="muted" style={{ marginTop: 0 }}>
        {t('{name} Lv.{lv} · 买卡时结果已定 · 没中的卡面随机生成 · 游戏道具，无现金价值', { name: t(UPGRADES.find((u) => u.id === 'luck')!.name), lv: luck })}
      </p>
      {/* on a narrow screen or with large text the table scrolls sideways instead of being cut off */}
      <div className="table-scroll" tabIndex={0} role="region" aria-label={t('各奖级概率')}>
      <table className="odds-table" data-testid="odds">
        <thead>
          <tr>
            <th>{t('奖级')}</th>
            {profiles.map((r) => (
              <th key={r}>{t(RISK_NAMES[r])}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {PRIZE_MULTS.map((m, i) => (
            <tr key={i}>
              <td>
                {t(LEVEL_NAMES[i])}
                {i > 0 ? ` ${t('{n}倍', { n: m })}` : ''}
              </td>
              {tables.map((p, j) => (
                <td key={j}>{formatChance(p[i], tables.map((tb) => tb[i]))}</td>
              ))}
            </tr>
          ))}
          <tr className="sum">
            <td>{t('平均返还')}</td>
            {profiles.map((r) => (
              <td key={r}>{t('{n} 倍', { n: evFor(game, tierOf(r)).toFixed(2) })}</td>
            ))}
          </tr>
        </tbody>
      </table>
      </div>
      <p className="muted" style={{ marginBottom: 0, fontSize: 12 }}>
        {profiles
          .map((r) => t('{risk}：{cards}', { risk: t(RISK_NAMES[r]), cards: TIERS.filter((def) => def.risk === r).map((def) => t(def.name)).join(listSep()) }))
          .join(lang() === 'en' ? '; ' : '；')}
      </p>
    </div>
  );
}

function Collection() {
  const game = useStore((s) => s.game);
  const done = TIERS.filter((def) => collectionComplete(game, def.id)).length;
  return (
    <>
      <div className="panel">
        <h2>{t('刮卡图鉴')}</h2>
        <p className="muted" style={{ margin: 0 }}>
          {t('集齐 7 个奖级，该卡奖金永久 ×{x} · {done}/{total}', { x: 1 + ECON.COLLECTION_BONUS, done, total: TIERS.length })}
        </p>
      </div>
      <div className="coll">
        {TIERS.map((def) => {
          const ts = game.tiers[def.id - 1];
          const seen = ts.unlocked || ts.found > 0;
          const complete = collectionComplete(game, def.id);
          return (
            <div key={def.id} className="panel coll-row" style={{ marginBottom: 0 }}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <b>{seen ? t(def.name) : t('？？？')}</b>
                {complete && <span className="pill gold">{t('已集齐 ×1.5')}</span>}
              </div>
              <div className="syms">
                {[1, 2, 3, 4, 5, 6, 7].map((l) => {
                  const on = (ts.found & (1 << l)) !== 0;
                  return (
                    <span key={l} className={on ? '' : 'off'} title={t('{level} {n}倍', { level: t(LEVEL_NAMES[l]), n: PRIZE_MULTS[l] })}>
                      {/* symbols stand for prize levels only on 三连 and 寻宝 cards; elsewhere show the prize itself */}
                      {seen && def.mechanic !== 'match3' && def.mechanic !== 'treasure' ? (
                        <b className="lvname">{t(LEVEL_NAMES[l] + '|short')}</b>
                      ) : (
                        <i className="sym">{seen ? def.symbols[l] : '?'}</i>
                      )}
                      <small>{PRIZE_MULTS[l]}×</small>
                    </span>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
      <div style={{ height: 14 }} />
      <Odds />
    </>
  );
}

function Achievements() {
  const fmt = useFmt();
  const game = useStore((s) => s.game);
  const markSeen = useStore((s) => s.markAchievementsSeen);
  useEffect(() => {
    markSeen();
  }, [markSeen, game.achievements]);
  const n = achievementCount(game);
  const bonus = bonusAchievementCount(game);
  return (
    <>
      <div className="panel">
        <h2>
          {t('成就')} {n}/{ACHIEVEMENTS.length}
        </h2>
        <p className="muted" style={{ margin: 0 }}>
          {t('每个奖金 +{each}% · 合计 +{total}%', { each: ECON.ACHIEVEMENT_BONUS * 100, total: Math.round(bonus * ECON.ACHIEVEMENT_BONUS * 100) })}
        </p>
      </div>
      <div className="ach-grid">
        {ACHIEVEMENTS.map((a) => {
          const on = !!game.achievements[a.id];
          const v = statValue(game, a.stat);
          return (
            <div key={a.id} className={`ach ${on ? '' : 'off'}`}>
              <span className="ic">{a.icon}</span>
              <div>
                <b>{t(a.name)}</b>
                <small>
                  {t(a.desc)}
                  {a.badge ? ` · ${t('纪念徽章')}` : ''}
                </small>
                {!on && a.goal > 1 && (
                  <small className="num">
                    {fmt(Math.min(v, a.goal))}/{fmt(a.goal)}
                  </small>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

function Stats() {
  const fmt = useFmt();
  const g = useStore((s) => s.game);
  const session = useStore((s) => s.ui.session);
  const now = useGameNow();
  // (the English labels are all different too: they key the rows)
  const sessionRows: [string, string][] = [
    [t('这次玩了'), formatDuration(Math.max(0, now - session.start) / 1000)],
    [t('这次亲手刮'), t('{n} 张', { n: fmt(g.stats.handCards - session.handCards) })],
    [t('这次赚到'), fmt(g.stats.lifetimeEarned - session.earned)],
  ];
  const rows: [string, string][] = [
    [t('累计赚到'), fmt(g.stats.lifetimeEarned)],
    [t('本轮赚到'), fmt(g.runEarned)],
    [t('亲手刮开'), t('{n} 张', { n: fmt(g.stats.handCards) })],
    [t('猫咪刮开'), t('{n} 张', { n: fmt(g.stats.catCards) })],
    [t('亲手刮的最大单笔'), fmt(g.stats.biggestWin)],
    [t('亲手刮的最高倍数'), g.stats.bestMult ? t('{n} 倍', { n: g.stats.bestMult }) : '—'],
    [t('头奖次数（含猫咪）'), String(g.stats.jackpots)],
    [t('金卡|stat'), t('{n} 张', { n: g.stats.goldenCards })],
    [t('抢到红包'), t('{n} 个', { n: g.stats.eventsCaught })],
    [t('最高连刮'), t('{n} 层', { n: g.stats.bestCombo })],
    [t('现有猫咪'), t('{n} 只', { n: totalCats(g) })],
    [t('转运次数'), String(g.prestiges)],
    [t('游戏时长'), formatDuration(g.stats.timePlayedMs / 1000)],
    [t('做过的卡'), t('{n} 张', { n: g.stats.giftsMade })],
  ];
  const list = (r: [string, string][]) => (
    <dl className="stats-list">
      {r.map(([k, v]) => (
        <div key={k} style={{ display: 'contents' }}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
  return (
    <>
      <div className="panel" data-testid="session-stats">
        <h2>{t('这次游玩')}</h2>
        {list(sessionRows)}
      </div>
      <div className="panel">
        <h2>{t('统计')}</h2>
        {list(rows)}
      </div>
    </>
  );
}

function Toggle({ id, label, hint, checked, onChange }: { id: string; label: string; hint?: string; checked: boolean; onChange(v: boolean): void }) {
  return (
    <div className="setting">
      <label htmlFor={id}>
        {label}
        {hint && <small>{hint}</small>}
      </label>
      <span className="switch">
        <input id={id} type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span />
      </span>
    </div>
  );
}

/** Shown only when a save could not be read: lets the player copy the raw data out (e.g. for support). */
function BrokenSaveBackup() {
  const toast = useStore((s) => s.toast);
  const [raw, setRaw] = useState<string | null>(null);
  useEffect(() => {
    void storageGet(BACKUP_KEY).then(setRaw);
  }, []);
  if (!raw) return null;
  return (
    <div className="panel" style={{ display: 'grid', gap: 10 }}>
      <h2>{t('读不出来的旧存档')}</h2>
      <p className="muted" style={{ margin: 0 }}>{t('之前有一份存档损坏、没能读取，原始数据保存在这里（{n} 字）。', { n: raw.length })}</p>
      <button
        className="btn block"
        onClick={async () => {
          const ok = await copyText(raw);
          toast(ok ? { icon: '📋', title: t('原始数据已复制'), tone: 'good' } : { icon: '⚠️', title: t('复制失败'), tone: 'info' });
        }}
      >
        <Icon name="copy" /> {t('复制原始数据')}
      </button>
      <button
        className="btn block"
        onClick={async () => {
          await storageRemove(BACKUP_KEY);
          setRaw(null);
        }}
      >
        <Icon name="trash" /> {t('删除这份备份')}
      </button>
    </div>
  );
}

/** 放到桌面: an icon on the home screen, full screen, opens offline. Only where the browser can. */
function InstallPanel() {
  const way = useInstallWay();
  const toast = useStore((s) => s.toast);
  const [steps, setSteps] = useState(false);
  if (!way) return null;
  return (
    <div className="panel" data-testid="install-panel">
      <h2>{t('放到手机桌面')}</h2>
      <p className="muted" style={{ marginTop: 0 }}>{t('全屏打开，没网也能玩')}</p>
      {way === 'prompt' ? (
        <button
          className="btn primary block"
          data-testid="install-btn"
          onClick={async () => {
            if (await promptInstall()) toast({ icon: '📲', title: t('已添加到桌面'), tone: 'good' });
          }}
        >
          <Icon name="download" /> {t('添加到主屏幕')}
        </button>
      ) : steps ? (
        <p style={{ margin: 0, fontWeight: 700 }} data-testid="install-steps">
          {t(INSTALL_STEPS[way])}
        </p>
      ) : (
        <button className="btn block" data-testid="install-btn" onClick={() => setSteps(true)}>
          <Icon name="download" /> {t('怎么添加到主屏幕')}
        </button>
      )}
    </div>
  );
}

function Settings() {
  const settings = useStore((s) => s.settings);
  const toast = useStore((s) => s.toast);
  const setSetting = useStore((s) => s.setSetting);
  const openModal = useStore((s) => s.openModal);
  const saveFailed = useStore((s) => s.ui.saveFailed);
  return (
    <>
      <div className="panel">
        <h2>{t('设置')}</h2>
        <Toggle id="set-sound" label={t('音效')} checked={settings.sound} onChange={(v) => setSetting('sound', v)} />
        <Toggle id="set-haptics" label={t('震动反馈')} hint={isNative ? undefined : t('网页版仅部分安卓浏览器支持')} checked={settings.haptics} onChange={(v) => setSetting('haptics', v)} />
        <Toggle id="set-motion" label={t('减少动效')} hint={t('减少粒子和晃动')} checked={settings.reduceMotion} onChange={(v) => setSetting('reduceMotion', v)} />
        <Toggle id="set-tap" label={t('轻点揭晓')} hint={t('不方便刮的时候，点一下卡面就能揭晓')} checked={settings.tapReveal} onChange={(v) => setSetting('tapReveal', v)} />
        {isNative && (
          <Toggle
            id="set-notify"
            label={t('离开时的提醒')}
            hint={t('离线收益攒满、每日福袋可领时提醒一次；默认关闭')}
            checked={settings.notify}
            onChange={async (v) => {
              if (v && !(await requestReminderPermission())) {
                toast({ icon: '🔕', title: t('没有通知权限'), body: t('可以在系统设置里允许「刮刮喵」发通知后再打开'), tone: 'info' });
                return;
              }
              setSetting('notify', v);
            }}
          />
        )}
        <div className="setting">
          <label htmlFor="set-break">
            {t('休息提醒')}
            <small>{t('连续玩一段时间后轻轻提醒一下')}</small>
          </label>
          <select
            id="set-break"
            className="input"
            style={{ width: 'auto', minHeight: 40 }}
            value={settings.breakReminder}
            onChange={(e) => setSetting('breakReminder', Number(e.target.value) as 0 | 30 | 60)}
          >
            <option value={0}>{t('不提醒')}</option>
            <option value={30}>{t('每 {n} 分钟', { n: 30 })}</option>
            <option value={60}>{t('每 {n} 分钟', { n: 60 })}</option>
          </select>
        </div>
        {/* (both names written in their own language, so either reader finds it) */}
        <div className="setting">
          <label htmlFor="set-lang">语言 · Language</label>
          <select id="set-lang" className="input" style={{ width: 'auto', minHeight: 40 }} defaultValue={langChoice()} onChange={(e) => {
              const choice = e.target.value as LangChoice;
              // numbers follow the language when they were the other language's style (万/亿 ↔ K/M/B)
              const next = choice === 'auto' ? (navigator.language?.toLowerCase().startsWith('zh') ? 'zh' : 'en') : choice;
              const nf = useStore.getState().settings.numberFormat;
              const chosen = numberFormatChosen();
              // only when the language really changes, and not over a style the player picked
              if (!chosen && next !== lang()) {
                if (next === 'en' && nf === 'cn') setSetting('numberFormat', 'en');
                if (next === 'zh' && nf === 'en') setSetting('numberFormat', 'cn');
              }
              chooseLang(choice);
            }} data-testid="set-lang">
            <option value="auto">{t('跟随系统')} · Auto</option>
            <option value="zh">中文</option>
            <option value="en">English</option>
          </select>
        </div>
        <div className="setting">
          <label htmlFor="set-format">
            {t('数字显示')}
            <small>{t('例：12.3万 / 123K / 1.23e5')}</small>
          </label>
          <select id="set-format" className="input" style={{ width: 'auto', minHeight: 40 }} value={settings.numberFormat} onChange={(e) => {
            setSetting('numberFormat', e.target.value as NumberFormat);
            try {
              localStorage.setItem(NF_CHOSEN_KEY, '1');
            } catch {
              /* not kept */
            }
          }}>
            <option value="cn">{t('万 / 亿')}</option>
            <option value="en">K / M / B</option>
            <option value="sci">{t('科学计数')}</option>
          </select>
        </div>
      </div>
      <InstallPanel />
      <div className="panel" style={{ display: 'grid', gap: 10 }}>
        <h2>{t('存档')}</h2>
        <p className="muted" style={{ margin: 0 }}>{t('换设备时用存档码搬家')}</p>
        {saveFailed && (
          <p style={{ margin: 0, color: 'var(--bad)', fontWeight: 800 }} role="alert" data-testid="save-failed-note">
            ⚠️ {t('进度暂时存不进本机（存储空间满了，或浏览器禁止了本地存储，例如无痕模式）。游戏照常能玩，但关掉就没了：先导出存档码备份。')}
          </p>
        )}
        <button className="btn block" onClick={() => openModal({ kind: 'export' })}>
          <Icon name="copy" /> {t('导出存档码')}
        </button>
        <button className="btn block" onClick={() => openModal({ kind: 'import' })}>
          <Icon name="download" /> {t('导入存档码')}
        </button>
        <button className="btn block" style={{ color: 'var(--bad)' }} onClick={() => openModal({ kind: 'reset' })}>
          <Icon name="trash" /> {t('清空进度重新开始')}
        </button>
      </div>
      <BrokenSaveBackup />
      <div className="panel" style={{ display: 'grid', gap: 10 }}>
        <button className="btn block" onClick={() => openModal({ kind: 'tutorial' })}>
          <Icon name="info" /> {t('玩法说明')}
        </button>
        <button className="btn block" onClick={() => openModal({ kind: 'about' })}>
          <Icon name="cat" /> {t('关于刮刮喵')}
        </button>
      </div>
    </>
  );
}

type Seg = 'coll' | 'ach' | 'stats' | 'set';

/** The part of 我的 on screen, kept for this visit: switching language (a reload) comes back to it. */
const SEG_KEY = 'guaguamiao.meSeg';
function savedSeg(): Seg {
  try {
    const v = sessionStorage.getItem(SEG_KEY);
    return v === 'ach' || v === 'stats' || v === 'set' ? v : 'coll';
  } catch {
    return 'coll';
  }
}


export function MeScreen() {
  const [seg, setSegState] = useState<Seg>(savedSeg);
  const setSeg = (s: Seg) => {
    setSegState(s);
    try {
      sessionStorage.setItem(SEG_KEY, s);
    } catch {
      /* not kept */
    }
  };
  const unseen = useStore((s) => Object.keys(s.game.achievements).length - s.ui.seenAchievements);
  const labels: [Seg, string][] = [
    ['coll', t('图鉴')],
    ['ach', t('成就')],
    ['stats', t('统计')],
    ['set', t('设置')],
  ];
  return (
    <>
      <div className="seg" role="group" aria-label={t('我的')}>
        {labels.map(([k, l]) => (
          <button key={k} aria-pressed={seg === k} onClick={() => setSeg(k)} data-testid={`me-${k}`}>
            {l}
            {k === 'ach' && unseen > 0 && seg !== 'ach' && <span className="dot" />}
          </button>
        ))}
      </div>
      {seg === 'coll' && <Collection />}
      {seg === 'ach' && <Achievements />}
      {seg === 'stats' && <Stats />}
      {seg === 'set' && <Settings />}
    </>
  );
}
