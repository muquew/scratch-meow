import { CHALLENGES, TALENTS, UPGRADES, type ChallengeDef, type UpgradeId } from '../../game/config';
import {
  brushFraction, catSpeedMult, earnedForFu, evFor, fuBonusPer, fuForEarned, manualMult, offlineCapSeconds,
  revealThreshold, upgradeCost, upgradeMax, GILD_STEP, probsFor, challengeDone, tierDef,
} from '../../game/economy';
import { canBuyTalent, challengeDef, prestigeGain, speedrunTarget } from '../../game/logic';
import type { GameState } from '../../game/state';
import { useStore } from '../../game/store';
import { formatDuration, formatMultiplier } from '../../game/format';
import { CoinIcon, FuIcon } from '../components/Icon';
import { UpgradeIcon } from '../components/UpgradeIcon';
import { useFmt, useMult } from '../components/Num';

const times = (x: number, _fmt: (n: number) => string) => formatMultiplier(x, useStore.getState().settings.numberFormat);

/** Human-readable "now → next" for each upgrade. */
function effectText(g: GameState, id: UpgradeId, fmt: (n: number) => string): [string, string] {
  const lv = g.upgrades[id];
  const next = { ...g, upgrades: { ...g.upgrades, [id]: lv + 1 } } as GameState;
  switch (id) {
    case 'paw':
      return [`手刮奖金 ×${manualMult(g)}`, `×${manualMult(next)}`];
    case 'blade':
      return [`刮痕宽 ${Math.round(brushFraction(g) * 100)}% 卡宽 · 每个图案刮出 ${Math.round(revealThreshold(g) * 100)}% 就算`, `${Math.round(brushFraction(next) * 100)}% · ${Math.round(revealThreshold(next) * 100)}%`];
    case 'luck': {
      const w = (x: GameState) => Math.round((1 - probsFor(x)[0]) * 100);
      return [`平均返还 ${evFor(g).toFixed(2)} 倍 · 均衡型中奖率 ${w(g)}%`, `${evFor(next).toFixed(2)} 倍 · ${w(next)}%`];
    }
    case 'catfood':
      return [`猫速 ×${times(catSpeedMult(g, 0, false), fmt)}`, `×${times(catSpeedMult(next, 0, false), fmt)}`];
    case 'gild':
      return [`奖金 ×${times(GILD_STEP ** lv, fmt)}`, `×${times(GILD_STEP ** (lv + 1), fmt)}`];
    case 'radar':
      return [`间隔 ×${(0.88 ** lv).toFixed(2)}`, `×${(0.88 ** (lv + 1)).toFixed(2)}`];
    case 'pillow':
      return [`离线上限 ${formatDuration(offlineCapSeconds(g))}`, formatDuration(offlineCapSeconds(next))];
  }
  return ['', ''];
}

function Upgrades() {
  const fmt = useFmt();
  const game = useStore((s) => s.game);
  const buyUpgrade = useStore((s) => s.buyUpgrade);
  return (
    <>
      {UPGRADES.map((u) => {
        const lv = game.upgrades[u.id];
        const max = upgradeMax(game, u.id);
        const maxed = lv >= max;
        const cost = upgradeCost(u.id, lv, game);
        const [now, next] = effectText(game, u.id, fmt);
        const barred = game.challenge === 'noupgrades' || (u.id === 'luck' && game.challenge === 'noluck');
        return (
          <div key={u.id} className="panel upg" data-testid={`upg-${u.id}`}>
            <div className="ic" aria-hidden>
              <UpgradeIcon id={u.id} />
            </div>
            <div>
              <div className="t">
                {u.name} <span className="lv">Lv.{lv}{Number.isFinite(max) ? `/${max}` : ''}</span>
              </div>
              <div className="d">{u.desc}</div>
              <div className="d" style={{ color: 'var(--ink)' }}>
                {now}
                {!maxed && <> → <b>{next}</b></>}
              </div>
              {barred && (
                <div className="d" style={{ color: 'var(--bad)', fontWeight: 800 }} data-testid="upg-barred">
                  挑战「{challengeDef(game.challenge!).name}」中，这一轮不能买（放弃挑战就能恢复）
                </div>
              )}
            </div>
            <button
              className={`btn small ${game.coins >= cost && !maxed && !barred ? 'primary' : ''}`}
              disabled={maxed || barred || game.coins < cost}
              onClick={() => buyUpgrade(u.id)}
              aria-label={maxed ? `${u.name} 已满级` : `升级 ${u.name} ${fmt(cost)}`}
            >
              {maxed ? (
                '已满级'
              ) : (
                <span className="cost">
                  <CoinIcon />
                  {fmt(cost)}
                </span>
              )}
            </button>
          </div>
        );
      })}
    </>
  );
}

function Prestige() {
  const fmt = useFmt();
  const game = useStore((s) => s.game);
  const openModal = useStore((s) => s.openModal);
  const buyTalent = useStore((s) => s.buyTalent);
  const gain = prestigeGain(game);
  const have = fuForEarned(game.runEarned);
  const nextAt = earnedForFu(have + 1);
  const prevAt = earnedForFu(have);
  const pct = Math.min(100, ((game.runEarned - prevAt) / Math.max(1, nextAt - prevAt)) * 100);
  const per = Math.round(fuBonusPer(game) * 100);
  const mult = useMult();
  const recommended = gain >= Math.max(5, game.fuTotal);

  return (
    <>
      <div className="panel fu-hero">
        <div className="muted">现有福气（可用于天赋）</div>
        <div className="big num">
          <FuIcon /> {fmt(game.fu)}
        </div>
        <div className="muted">
          累计获得 {fmt(game.fuTotal)} 点 · 每点让所有奖金永久 +{per}%（当前 ×{mult(1 + fuBonusPer(game) * game.fuTotal)}）
        </div>
      </div>

      <div className="panel">
        <h2>转运</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          关店重开：{resetCleared(game)}清零，换来福气。成就、图鉴、天赋和福气永久保留。本轮赚得越多，福气越多。
        </p>
        <div className="row" style={{ justifyContent: 'space-between', fontWeight: 900 }}>
          <span>本轮已赚</span>
          <span className="num">{fmt(game.runEarned)}</span>
        </div>
        <div className="row" style={{ justifyContent: 'space-between', fontWeight: 900, marginTop: 4 }}>
          <span>现在转运可得</span>
          <span className="num" style={{ color: 'var(--red)' }}>
            <FuIcon /> {fmt(gain)}
          </span>
        </div>
        <div style={{ margin: '8px 0 4px' }} className="progress">
          <i style={{ width: `${pct}%` }} />
        </div>
        <div className="muted">再赚 {fmt(Math.max(0, nextAt - game.runEarned))} 金币多得 1 点福气</div>
        <button
          className={`btn big block ${recommended ? 'red' : ''}`}
          style={{ marginTop: 12 }}
          disabled={gain < 1}
          onClick={() => openModal({ kind: 'prestige' })}
          data-testid="prestige"
        >
          {gain < 1 ? `本轮赚到 ${fmt(earnedForFu(1))} 才能转运` : recommended ? `转运！获得 ${fmt(gain)} 点福气` : `转运（可得 ${fmt(gain)} 点福气）`}
        </button>
        {gain >= 1 && !recommended && <div className="muted" style={{ marginTop: 6 }}>小提示：福气能翻倍时再转运最划算（至少 {fmt(Math.max(5, game.fuTotal))} 点）。</div>}
      </div>

      <div className="section-title">
        天赋 <span className="muted">用福气点亮，永久生效</span>
      </div>
      <div className="talents">
        {TALENTS.map((t) => {
          const owned = !!game.talents[t.id];
          const locked = !!t.requires && !game.talents[t.requires];
          const can = canBuyTalent(game, t.id);
          return (
            <button
              key={t.id}
              className={`talent ${owned ? 'owned' : ''} ${locked ? 'locked' : ''}`}
              disabled={owned || !can}
              onClick={() => buyTalent(t.id)}
              data-testid={`talent-${t.id}`}
            >
              <div className="top">
                <span className="ic">{t.icon}</span>
                {t.name}
              </div>
              <p>{t.desc}</p>
              <div className="cost">
                {owned ? (game.challenge === 'notalents' ? '已点亮 · 挑战中暂停' : '✔ 已点亮') : locked ? `需先点亮「${TALENTS.find((x) => x.id === t.requires)?.name}」` : (
                  <>
                    <FuIcon /> {t.cost}
                  </>
                )}
              </div>
            </button>
          );
        })}
      </div>
      <Challenges />
      <div className="muted" style={{ color: '#fff3e3', margin: '12px 4px' }}>
        本轮赚得越多福气越多：赚到 {fmt(earnedForFu(1))} 得 1 点、{fmt(earnedForFu(2))} 得 2 点、{fmt(earnedForFu(3))} 得 3 点……（多赚 8 倍，福气翻倍{challengeDone(game, 'speedrun') ? '；闪电转运奖励再 ×1.2' : ''}）。转运后前面的卡会飞快重来，新的卡种需要天赋解锁。
      </div>
    </>
  );
}

/** What a 转运 clears, in words — with what the player's talents keep or hand back straight away. */
export function resetCleared(game: GameState): string {
  const t = game.talents; // a 转运 ends any challenge first, so every talent applies afterwards
  return [
    t.starter ? '金币（之后自带 2000）' : '金币',
    t.veterans ? '猫咪（前三个柜台各自带 10 只）' : '猫咪',
    t.keeper ? '升级（金刚刮片、红包雷达、午睡软垫保留）' : '升级',
    t.veterans ? '已解锁的卡（前三种直接解锁）' : t.starter ? '已解锁的卡（幸运号码直接解锁）' : '已解锁的卡',
  ].join('、');
}

/** Goal of a challenge in words (闪电转运's target depends on the 福 collected so far). */
export function challengeGoalText(c: ChallengeDef, game: GameState, fmt: (n: number) => string): string {
  const g = c.goal;
  if (g.kind === 'tier') return `解锁第 ${g.tier} 种卡「${tierDef(g.tier).name}」`;
  if (g.kind === 'earn') return `这一轮赚到 ${fmt(g.coins)} 金币`;
  // before it starts, count the 福 that starting it credits (it starts like a 转运)
  const gain = prestigeGain(game);
  const target = game.challenge === c.id ? game.challengeTarget : speedrunTarget(game.fuTotal + (gain >= 1 ? gain : 0));
  return `${g.minutes} 分钟内，让这一轮可转运的福气达到 ${fmt(target)} 点`;
}

function Challenges() {
  const fmt = useFmt();
  const game = useStore((s) => s.game);
  const openModal = useStore((s) => s.openModal);
  const done = Object.keys(game.challengesDone).length;
  return (
    <>
      <div className="section-title">
        挑战{' '}
        <span className="muted">
          有限制的一轮，完成目标得永久奖励 · {done}/{CHALLENGES.length}
        </span>
      </div>
      {game.prestiges === 0 ? (
        <div className="panel muted">第一次转运之后开放。挑战不限时开放、不会过期，随时可以放弃。</div>
      ) : (
        <div className="challenges">
          {CHALLENGES.map((c) => {
            const isDone = challengeDone(game, c.id);
            const active = game.challenge === c.id;
            return (
              <div key={c.id} className={`panel challenge ${isDone ? 'done' : ''} ${active ? 'active' : ''}`} data-testid={`challenge-${c.id}`}>
                <div className="top">
                  <span className="ic">{c.icon}</span>
                  <b>{c.name}</b>
                  {isDone && <span className="tag">✔ 已完成</span>}
                  {active && <span className="tag on">进行中</span>}
                </div>
                <p>
                  <b>规则</b> {c.rule}
                </p>
                <p>
                  <b>目标</b> {challengeGoalText(c, game, fmt)}
                </p>
                <p>
                  <b>奖励</b> {c.reward}
                </p>
                {!isDone &&
                  (active ? (
                    <button className="btn small" onClick={() => openModal({ kind: 'abandon' })} data-testid={`abandon-${c.id}`}>
                      放弃挑战
                    </button>
                  ) : (
                    <button className="btn small primary" onClick={() => openModal({ kind: 'challenge', id: c.id })} data-testid={`start-${c.id}`}>
                      开始挑战
                    </button>
                  ))}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

export function UpgradesScreen() {
  // kept in the store, so 去看看天赋 and the locked-card shortcut can open the 天赋 half directly
  const seg = useStore((s) => s.ui.upgradesSeg);
  const setSeg = useStore((s) => s.setUpgradesSeg);
  const game = useStore((s) => s.game);
  const canPrestige = prestigeGain(game) >= Math.max(5, game.fuTotal) || TALENTS.some((t) => canBuyTalent(game, t.id));
  return (
    <>
      <div className="seg" role="group" aria-label="升级与转运">
        <button aria-pressed={seg === 'upg'} onClick={() => setSeg('upg')}>
          升级
        </button>
        <button aria-pressed={seg === 'fu'} onClick={() => setSeg('fu')} data-testid="seg-prestige">
          转运 · 天赋
          {canPrestige && seg !== 'fu' && <span className="dot" />}
        </button>
      </div>
      {seg === 'upg' ? <Upgrades /> : <Prestige />}
    </>
  );
}
