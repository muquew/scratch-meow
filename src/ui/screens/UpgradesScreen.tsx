import { CHALLENGES, TALENTS, UPGRADES, type ChallengeDef, type UpgradeId } from '../../game/config';
import {
  brushFraction, catSpeedMult, earnedForFu, evFor, fuBonusPer, fuForEarned, manualMult, offlineCapSeconds,
  revealThreshold, upgradeCost, upgradeMax, GILD_STEP, probsFor, challengeDone, tierDef,
} from '../../game/economy';
import { canBuyTalent, challengeDef, prestigeGain, speedrunTarget } from '../../game/logic';
import type { GameState } from '../../game/state';
import { useStore } from '../../game/store';
import { formatMultiplier } from '../../game/format';
import { CoinIcon, FuIcon } from '../components/Icon';
import { UpgradeIcon } from '../components/UpgradeIcon';
import { useFmt, useMult } from '../components/Num';
import { lang, t } from '../../i18n';

const times = (x: number, _fmt: (n: number) => string) => formatMultiplier(x, useStore.getState().settings.numberFormat);

/** A list in running text: 金币、猫咪 / coins, cats. */
const listSep = () => (lang() === 'en' ? ', ' : '、');

/** An upgrade's name, by id (its English comes with the game data). */
const upgradeName = (id: UpgradeId) => t(UPGRADES.find((u) => u.id === id)!.name);

/** Human-readable "now → next" for each upgrade. */
function effectText(g: GameState, id: UpgradeId, fmt: (n: number) => string): [string, string] {
  const lv = g.upgrades[id];
  const next = { ...g, upgrades: { ...g.upgrades, [id]: lv + 1 } } as GameState;
  switch (id) {
    case 'paw':
      return [t('手刮奖金 ×{n}', { n: manualMult(g) }), `×${manualMult(next)}`];
    case 'blade':
      return [
        t('刮痕 {brush}% · 刮出 {open}% 即算', { brush: Math.round(brushFraction(g) * 100), open: Math.round(revealThreshold(g) * 100) }),
        `${Math.round(brushFraction(next) * 100)}% · ${Math.round(revealThreshold(next) * 100)}%`,
      ];
    case 'luck': {
      const w = (x: GameState) => Math.round((1 - probsFor(x)[0]) * 100);
      return [t('返还 {ev} 倍 · 中奖率 {w}%', { ev: evFor(g).toFixed(2), w: w(g) }), t('{ev} 倍 · {w}%', { ev: evFor(next).toFixed(2), w: w(next) })];
    }
    case 'catfood':
      return [t('猫咪速度 ×{n}', { n: times(catSpeedMult(g, 0, false), fmt) }), `×${times(catSpeedMult(next, 0, false), fmt)}`];
    case 'gild':
      return [t('奖金 ×{n}', { n: times(GILD_STEP ** lv, fmt) }), `×${times(GILD_STEP ** (lv + 1), fmt)}`];
    case 'radar':
      return [t('红包间隔 ×{n}', { n: (0.88 ** lv).toFixed(2) }), `×${(0.88 ** (lv + 1)).toFixed(2)}`];
    case 'pillow':
      return [t('离开最多攒 {n} 小时', { n: Math.round(offlineCapSeconds(g) / 3600) }), t('{n} 小时', { n: Math.round(offlineCapSeconds(next) / 3600) })];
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
                {t(u.name)} <span className="lv">Lv.{lv}{Number.isFinite(max) ? `/${max}` : ''}</span>
              </div>
              <div className="d" style={{ color: 'var(--ink)' }}>
                {now}
                {!maxed && <> → <b>{next}</b></>}
              </div>
              {barred && (
                <div className="d" style={{ color: 'var(--bad)', fontWeight: 800 }} data-testid="upg-barred">
                  {t('挑战「{name}」中不能买', { name: t(challengeDef(game.challenge!).name) })}
                </div>
              )}
            </div>
            <button
              className={`btn small ${game.coins >= cost && !maxed && !barred ? 'primary' : ''}`}
              disabled={maxed || barred || game.coins < cost}
              onClick={() => buyUpgrade(u.id)}
              aria-label={maxed ? t('{name} 已满级', { name: t(u.name) }) : t('升级 {name} {cost}', { name: t(u.name), cost: fmt(cost) })}
            >
              {maxed ? (
                t('已满级')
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
        <div className="muted">{t('福气')}</div>
        <div className="big num">
          <FuIcon /> {fmt(game.fu)}
        </div>
        <div className="muted">
          {t('每点奖金 +{per}% · 当前 ×{mult}', { per, mult: mult(1 + fuBonusPer(game) * game.fuTotal) })}
        </div>
      </div>

      <div className="panel">
        <h2>{t('转运')}</h2>
        <p className="muted" style={{ marginTop: 0 }}>{t('{list}清零，换福气', { list: resetCleared(game) })}</p>
        <div className="row" style={{ justifyContent: 'space-between', fontWeight: 900 }}>
          <span>{t('本轮已赚')}</span>
          <span className="num">{fmt(game.runEarned)}</span>
        </div>
        <div className="row" style={{ justifyContent: 'space-between', fontWeight: 900, marginTop: 4 }}>
          <span>{t('现在转运可得')}</span>
          <span className="num" style={{ color: 'var(--red)' }}>
            <FuIcon /> {fmt(gain)}
          </span>
        </div>
        <div style={{ margin: '8px 0 4px' }} className="progress">
          <i style={{ width: `${pct}%` }} />
        </div>
        <div className="muted">{t('再赚 {n} 金币多得 1 点福气', { n: fmt(Math.max(0, nextAt - game.runEarned)) })}</div>
        <button
          className={`btn big block ${recommended ? 'red' : ''}`}
          style={{ marginTop: 12 }}
          disabled={gain < 1}
          onClick={() => openModal({ kind: 'prestige' })}
          data-testid="prestige"
        >
          {gain < 1
            ? t('本轮赚到 {n} 才能转运', { n: fmt(earnedForFu(1)) })
            : recommended
              ? t('转运！获得 {n} 点福气', { n: fmt(gain) })
              : t('转运（可得 {n} 点福气）', { n: fmt(gain) })}
        </button>
        {gain >= 1 && !recommended && (
          <div className="muted" style={{ marginTop: 6 }}>
            {t('攒到 {n} 点再转更划算', { n: fmt(Math.max(5, game.fuTotal)) })}
          </div>
        )}
      </div>

      <div className="section-title">{t('天赋')}</div>
      <div className="talents">
        {TALENTS.map((tal) => {
          const owned = !!game.talents[tal.id];
          const locked = !!tal.requires && !game.talents[tal.requires];
          const can = canBuyTalent(game, tal.id);
          return (
            <button
              key={tal.id}
              className={`talent ${owned ? 'owned' : ''} ${locked ? 'locked' : ''}`}
              disabled={owned || !can}
              onClick={() => buyTalent(tal.id)}
              data-testid={`talent-${tal.id}`}
            >
              <div className="top">
                <span className="ic">{tal.icon}</span>
                {t(tal.name)}
              </div>
              <p>{t(tal.desc)}</p>
              <div className="cost">
                {owned ? (game.challenge === 'notalents' ? t('已点亮 · 挑战中暂停') : t('✔ 已点亮')) : locked ? t('需先点亮「{name}」', { name: t(TALENTS.find((x) => x.id === tal.requires)?.name ?? '') }) : (
                  <>
                    <FuIcon /> {tal.cost}
                  </>
                )}
              </div>
            </button>
          );
        })}
      </div>
      <Challenges />
    </>
  );
}

/** What a 转运 clears, in words — with what the player's talents keep or hand back straight away. */
export function resetCleared(game: GameState): string {
  const has = game.talents; // a 转运 ends any challenge first, so every talent applies afterwards
  // (the bare words are the game's fixed terms — capitalised in English as tab names, lower case here mid-sentence)
  return [
    has.starter ? t('金币（之后自带 2000）') : t('金币').toLowerCase(),
    has.veterans ? t('猫咪（前三个柜台各自带 10 只）') : t('猫咪').toLowerCase(),
    has.keeper ? t('升级（{a}、{b}、{c}保留）', { a: upgradeName('blade'), b: upgradeName('radar'), c: upgradeName('pillow') }) : t('升级').toLowerCase(),
    has.veterans ? t('已解锁的卡（前三种直接解锁）') : has.starter ? t('已解锁的卡（{name}直接解锁）', { name: t(tierDef(2).name) }) : t('已解锁的卡'),
  ].join(listSep());
}

/** Goal of a challenge in words (闪电转运's target depends on the 福 collected so far). */
export function challengeGoalText(c: ChallengeDef, game: GameState, fmt: (n: number) => string): string {
  const g = c.goal;
  if (g.kind === 'tier') return t('解锁第 {n} 种卡「{name}」', { n: g.tier, name: t(tierDef(g.tier).name) });
  if (g.kind === 'earn') return t('这一轮赚到 {n} 金币', { n: fmt(g.coins) });
  // before it starts, count the 福 that starting it credits (it starts like a 转运)
  const gain = prestigeGain(game);
  const target = game.challenge === c.id ? game.challengeTarget : speedrunTarget(game.fuTotal + (gain >= 1 ? gain : 0));
  return t('{m} 分钟内，让这一轮可转运的福气达到 {n} 点', { m: g.minutes, n: fmt(target) });
}

function Challenges() {
  const fmt = useFmt();
  const game = useStore((s) => s.game);
  const openModal = useStore((s) => s.openModal);
  const done = Object.keys(game.challengesDone).length;
  return (
    <>
      <div className="section-title">
        {t('挑战')}{' '}
        <span className="muted">
          {done}/{CHALLENGES.length}
        </span>
      </div>
      {game.prestiges === 0 ? (
        <div className="panel muted">{t('第一次转运后开放')}</div>
      ) : (
        <div className="challenges">
          {CHALLENGES.map((c) => {
            const isDone = challengeDone(game, c.id);
            const active = game.challenge === c.id;
            return (
              <div key={c.id} className={`panel challenge ${isDone ? 'done' : ''} ${active ? 'active' : ''}`} data-testid={`challenge-${c.id}`}>
                <div className="top">
                  <span className="ic">{c.icon}</span>
                  <b>{t(c.name)}</b>
                  {isDone && <span className="tag">{t('✔ 已完成')}</span>}
                  {active && <span className="tag on">{t('进行中')}</span>}
                </div>
                <p>
                  <b>{t('规则')}</b> {t(c.rule)}
                </p>
                <p>
                  <b>{t('目标')}</b> {challengeGoalText(c, game, fmt)}
                </p>
                <p>
                  <b>{t('奖励')}</b> {t(c.reward)}
                </p>
                {!isDone &&
                  (active ? (
                    <button className="btn small" onClick={() => openModal({ kind: 'abandon' })} data-testid={`abandon-${c.id}`}>
                      {t('放弃挑战')}
                    </button>
                  ) : (
                    <button className="btn small primary" onClick={() => openModal({ kind: 'challenge', id: c.id })} data-testid={`start-${c.id}`}>
                      {t('开始挑战')}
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
  const canPrestige = prestigeGain(game) >= Math.max(5, game.fuTotal) || TALENTS.some((tal) => canBuyTalent(game, tal.id));
  return (
    <>
      <div className="seg" role="group" aria-label={t('升级与转运')}>
        <button aria-pressed={seg === 'upg'} onClick={() => setSeg('upg')}>
          {t('升级')}
        </button>
        <button aria-pressed={seg === 'fu'} onClick={() => setSeg('fu')} data-testid="seg-prestige">
          {t('转运 · 天赋')}
          {canPrestige && seg !== 'fu' && <span className="dot" />}
        </button>
      </div>
      {seg === 'upg' ? <Upgrades /> : <Prestige />}
    </>
  );
}
