import { useEffect, useState } from 'react';
import { ACHIEVEMENTS, ECON, LEVEL_NAMES, PRIZE_MULTS, RISK_NAMES, TIERS, type RiskProfile } from '../../game/config';
import { achievementCount, bonusAchievementCount, collectionComplete, evFor, probsFor, totalCats } from '../../game/economy';
import { formatChance, formatDuration, type NumberFormat } from '../../game/format';
import { statValue } from '../../game/logic';
import { useStore } from '../../game/store';
import { Icon } from '../components/Icon';
import { useFmt, useGameNow } from '../components/Num';
import { copyText, isNative, requestReminderPermission, storageGet, storageRemove } from '../../platform/native';
import { BACKUP_KEY } from '../../game/save';
import { INSTALL_STEPS, promptInstall, useInstallWay } from '../../platform/install';
import { chooseLang, langChoice, t, type LangChoice } from '../../i18n';

/** Published odds: exactly what the game rolls, at the player's current luck, for each risk profile. */
function Odds() {
  const game = useStore((s) => s.game);
  const luck = game.upgrades.luck;
  const profiles: RiskProfile[] = ['steady', 'balanced', 'volatile'];
  const tierOf = (r: RiskProfile) => TIERS.find((t) => t.risk === r)!.id;
  const tables = profiles.map((r) => probsFor(game, tierOf(r)));
  return (
    <div className="panel">
      <h2>概率公示</h2>
      <p className="muted" style={{ marginTop: 0 }}>
        好运铃铛 Lv.{luck} · 买卡时结果已定 · 没中的卡面随机生成 · 游戏道具，无现金价值
      </p>
      {/* on a narrow screen or with large text the table scrolls sideways instead of being cut off */}
      <div className="table-scroll" tabIndex={0} role="region" aria-label="各奖级概率">
      <table className="odds-table" data-testid="odds">
        <thead>
          <tr>
            <th>奖级</th>
            {profiles.map((r) => (
              <th key={r}>{RISK_NAMES[r]}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {PRIZE_MULTS.map((m, i) => (
            <tr key={i}>
              <td>
                {LEVEL_NAMES[i]}
                {i > 0 ? ` ${m}倍` : ''}
              </td>
              {tables.map((p, j) => (
                <td key={j}>{formatChance(p[i], tables.map((t) => t[i]))}</td>
              ))}
            </tr>
          ))}
          <tr className="sum">
            <td>平均返还</td>
            {profiles.map((r) => (
              <td key={r}>{evFor(game, tierOf(r)).toFixed(2)} 倍</td>
            ))}
          </tr>
        </tbody>
      </table>
      </div>
      <p className="muted" style={{ marginBottom: 0, fontSize: 12 }}>
        {profiles.map((r) => `${RISK_NAMES[r]}：${TIERS.filter((t) => t.risk === r).map((t) => t.name).join('、')}`).join('；')}
      </p>
    </div>
  );
}

function Collection() {
  const game = useStore((s) => s.game);
  const done = TIERS.filter((t) => collectionComplete(game, t.id)).length;
  return (
    <>
      <div className="panel">
        <h2>刮卡图鉴</h2>
        <p className="muted" style={{ margin: 0 }}>
          集齐 7 个奖级，该卡奖金永久 ×{1 + ECON.COLLECTION_BONUS} · {done}/{TIERS.length}
        </p>
      </div>
      <div className="coll">
        {TIERS.map((t) => {
          const ts = game.tiers[t.id - 1];
          const seen = ts.unlocked || ts.found > 0;
          const complete = collectionComplete(game, t.id);
          return (
            <div key={t.id} className="panel coll-row" style={{ marginBottom: 0 }}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <b>{seen ? t.name : '？？？'}</b>
                {complete && <span className="pill gold">已集齐 ×1.5</span>}
              </div>
              <div className="syms">
                {[1, 2, 3, 4, 5, 6, 7].map((l) => {
                  const on = (ts.found & (1 << l)) !== 0;
                  return (
                    <span key={l} className={on ? '' : 'off'} title={`${LEVEL_NAMES[l]} ${PRIZE_MULTS[l]}倍`}>
                      {/* symbols stand for prize levels only on 三连 and 寻宝 cards; elsewhere show the prize itself */}
                      {seen && t.mechanic !== 'match3' && t.mechanic !== 'treasure' ? (
                        <b className="lvname">{LEVEL_NAMES[l]}</b>
                      ) : (
                        <i className="sym">{seen ? t.symbols[l] : '?'}</i>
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
          成就 {n}/{ACHIEVEMENTS.length}
        </h2>
        <p className="muted" style={{ margin: 0 }}>
          每个奖金 +{ECON.ACHIEVEMENT_BONUS * 100}% · 合计 +{Math.round(bonus * ECON.ACHIEVEMENT_BONUS * 100)}%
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
                <b>{a.name}</b>
                <small>
                  {a.desc}
                  {a.badge ? ' · 纪念徽章' : ''}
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
  const sessionRows: [string, string][] = [
    ['这次玩了', formatDuration(Math.max(0, now - session.start) / 1000)],
    ['这次亲手刮', `${fmt(g.stats.handCards - session.handCards)} 张`],
    ['这次赚到', fmt(g.stats.lifetimeEarned - session.earned)],
  ];
  const rows: [string, string][] = [
    ['累计赚到', fmt(g.stats.lifetimeEarned)],
    ['本轮赚到', fmt(g.runEarned)],
    ['亲手刮开', `${fmt(g.stats.handCards)} 张`],
    ['猫咪刮开', `${fmt(g.stats.catCards)} 张`],
    ['亲手刮的最大单笔', fmt(g.stats.biggestWin)],
    ['亲手刮的最高倍数', g.stats.bestMult ? `${g.stats.bestMult} 倍` : '—'],
    ['头奖次数（含猫咪）', String(g.stats.jackpots)],
    ['金卡', `${g.stats.goldenCards} 张`],
    ['抢到红包', `${g.stats.eventsCaught} 个`],
    ['最高连刮', `${g.stats.bestCombo} 层`],
    ['现有猫咪', `${totalCats(g)} 只`],
    ['转运次数', String(g.prestiges)],
    ['游戏时长', formatDuration(g.stats.timePlayedMs / 1000)],
    ['做过的卡', `${g.stats.giftsMade} 张`],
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
        <h2>这次游玩</h2>
        {list(sessionRows)}
      </div>
      <div className="panel">
        <h2>统计</h2>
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
      <h2>读不出来的旧存档</h2>
      <p className="muted" style={{ margin: 0 }}>之前有一份存档损坏、没能读取，原始数据保存在这里（{raw.length} 字）。</p>
      <button
        className="btn block"
        onClick={async () => {
          const ok = await copyText(raw);
          toast(ok ? { icon: '📋', title: '原始数据已复制', tone: 'good' } : { icon: '⚠️', title: '复制失败', tone: 'info' });
        }}
      >
        <Icon name="copy" /> 复制原始数据
      </button>
      <button
        className="btn block"
        onClick={async () => {
          await storageRemove(BACKUP_KEY);
          setRaw(null);
        }}
      >
        <Icon name="trash" /> 删除这份备份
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
      <h2>放到手机桌面</h2>
      <p className="muted" style={{ marginTop: 0 }}>全屏打开，没网也能玩</p>
      {way === 'prompt' ? (
        <button
          className="btn primary block"
          data-testid="install-btn"
          onClick={async () => {
            if (await promptInstall()) toast({ icon: '📲', title: '已添加到桌面', tone: 'good' });
          }}
        >
          <Icon name="download" /> 添加到主屏幕
        </button>
      ) : steps ? (
        <p style={{ margin: 0, fontWeight: 700 }} data-testid="install-steps">
          {INSTALL_STEPS[way]}
        </p>
      ) : (
        <button className="btn block" data-testid="install-btn" onClick={() => setSteps(true)}>
          <Icon name="download" /> 怎么添加到主屏幕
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
        <h2>设置</h2>
        <Toggle id="set-sound" label="音效" checked={settings.sound} onChange={(v) => setSetting('sound', v)} />
        <Toggle id="set-haptics" label="震动反馈" hint={isNative ? undefined : '网页版仅部分安卓浏览器支持'} checked={settings.haptics} onChange={(v) => setSetting('haptics', v)} />
        <Toggle id="set-motion" label="减少动效" hint="减少粒子和晃动" checked={settings.reduceMotion} onChange={(v) => setSetting('reduceMotion', v)} />
        <Toggle id="set-tap" label="轻点揭晓" hint="不方便刮的时候，点一下卡面就能揭晓" checked={settings.tapReveal} onChange={(v) => setSetting('tapReveal', v)} />
        {isNative && (
          <Toggle
            id="set-notify"
            label="离开时的提醒"
            hint="离线收益攒满、每日福袋可领时提醒一次；默认关闭"
            checked={settings.notify}
            onChange={async (v) => {
              if (v && !(await requestReminderPermission())) {
                toast({ icon: '🔕', title: '没有通知权限', body: '可以在系统设置里允许「刮刮喵」发通知后再打开', tone: 'info' });
                return;
              }
              setSetting('notify', v);
            }}
          />
        )}
        <div className="setting">
          <label htmlFor="set-break">
            休息提醒
            <small>连续玩一段时间后轻轻提醒一下</small>
          </label>
          <select
            id="set-break"
            className="input"
            style={{ width: 'auto', minHeight: 40 }}
            value={settings.breakReminder}
            onChange={(e) => setSetting('breakReminder', Number(e.target.value) as 0 | 30 | 60)}
          >
            <option value={0}>不提醒</option>
            <option value={30}>每 30 分钟</option>
            <option value={60}>每 60 分钟</option>
          </select>
        </div>
        {/* (both names written in their own language, so either reader finds it) */}
        <div className="setting">
          <label htmlFor="set-lang">语言 · Language</label>
          <select id="set-lang" className="input" style={{ width: 'auto', minHeight: 40 }} defaultValue={langChoice()} onChange={(e) => chooseLang(e.target.value as LangChoice)} data-testid="set-lang">
            <option value="auto">{t('跟随系统')} · Auto</option>
            <option value="zh">中文</option>
            <option value="en">English</option>
          </select>
        </div>
        <div className="setting">
          <label htmlFor="set-format">
            数字显示
            <small>例：12.3万 / 123K / 1.23e5</small>
          </label>
          <select id="set-format" className="input" style={{ width: 'auto', minHeight: 40 }} value={settings.numberFormat} onChange={(e) => setSetting('numberFormat', e.target.value as NumberFormat)}>
            <option value="cn">万 / 亿</option>
            <option value="en">K / M / B</option>
            <option value="sci">科学计数</option>
          </select>
        </div>
      </div>
      <InstallPanel />
      <div className="panel" style={{ display: 'grid', gap: 10 }}>
        <h2>存档</h2>
        <p className="muted" style={{ margin: 0 }}>换设备时用存档码搬家</p>
        {saveFailed && (
          <p style={{ margin: 0, color: 'var(--bad)', fontWeight: 800 }} role="alert" data-testid="save-failed-note">
            ⚠️ 进度暂时存不进本机（存储空间满了，或浏览器禁止了本地存储，例如无痕模式）。游戏照常能玩，但关掉就没了：先导出存档码备份。
          </p>
        )}
        <button className="btn block" onClick={() => openModal({ kind: 'export' })}>
          <Icon name="copy" /> 导出存档码
        </button>
        <button className="btn block" onClick={() => openModal({ kind: 'import' })}>
          <Icon name="download" /> 导入存档码
        </button>
        <button className="btn block" style={{ color: 'var(--bad)' }} onClick={() => openModal({ kind: 'reset' })}>
          <Icon name="trash" /> 清空进度重新开始
        </button>
      </div>
      <BrokenSaveBackup />
      <div className="panel" style={{ display: 'grid', gap: 10 }}>
        <button className="btn block" onClick={() => openModal({ kind: 'tutorial' })}>
          <Icon name="info" /> 玩法说明
        </button>
        <button className="btn block" onClick={() => openModal({ kind: 'about' })}>
          <Icon name="cat" /> 关于刮刮喵
        </button>
      </div>
    </>
  );
}

type Seg = 'coll' | 'ach' | 'stats' | 'set';

export function MeScreen() {
  const [seg, setSeg] = useState<Seg>('coll');
  const unseen = useStore((s) => Object.keys(s.game.achievements).length - s.ui.seenAchievements);
  const labels: [Seg, string][] = [
    ['coll', '图鉴'],
    ['ach', '成就'],
    ['stats', '统计'],
    ['set', '设置'],
  ];
  return (
    <>
      <div className="seg" role="group" aria-label="我的">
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
