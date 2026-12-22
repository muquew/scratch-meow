import { memo, useEffect, useState } from 'react';
import { sfx } from '../../engine/audio';
import { TALENTS, TIERS } from '../../game/config';
import {
  canEverUnlock, catCost, catSpeedBase, catSpeedMult, maxAffordableCats, nextMilestone, offlineCapSeconds, offlineEfficiency, prevMilestone, price,
  tierCardsPerSec, tierIncome, totalIncome, unlockCost,
} from '../../game/economy';
import { useStore } from '../../game/store';
import { CatFace } from '../components/CatFace';
import { CoinIcon, Icon } from '../components/Icon';
import { useFmt, useGameNow } from '../components/Num';

/** One counter. Memoised on plain values so the game tick doesn't redraw every cat. */
const CounterRow = memo(function CounterRow({
  t, cats, n, cost, affordable, income, cps, perCat, onBuy,
}: {
  t: number;
  cats: number;
  n: number;
  cost: number;
  affordable: boolean;
  income: number;
  cps: number;
  perCat: number;
  onBuy(tier: number, count: number): void;
}) {
  const fmt = useFmt();
  const def = TIERS[t - 1];
  const nm = nextMilestone(cats);
  const pm = prevMilestone(cats);
  const [petted, setPetted] = useState(0);
  return (
    <div className="panel counter" data-testid={`counter-${t}`}>
      <button
        className={`avatar ${petted % 2 ? 'pet-a' : petted ? 'pet-b' : ''}`}
        aria-label={cats > 0 ? `${cats} 只${def.cat.breed}，摸一摸` : `摸一摸${def.cat.breed}`}
        onClick={() => {
          sfx.unlock();
          sfx.meow();
          setPetted((n) => n + 1);
        }}
      >
        <span aria-hidden>
          <CatFace look={def.cat} working={cats > 0} />
          {cats > 0 && <span className="badge num">{cats}</span>}
        </span>
      </button>
      <div className="info">
        <div className="name">
          {def.name} <small>{def.cat.breed}</small>
        </div>
        <div className="stats">
          <span>{cats > 0 ? `每秒 ${cps >= 10 ? fmt(cps) : cps.toFixed(2)} 张` : `每只每秒刮 ${perCat.toFixed(3)} 张`}</span>
          <span className="num">
            <CoinIcon /> {fmt(income)}/秒
          </span>
        </div>
        {nm && (
          <div>
            <div className="progress" role="progressbar" aria-valuemin={pm} aria-valuemax={nm} aria-valuenow={cats} aria-label={`再雇 ${nm - cats} 只速度翻倍`}>
              <i style={{ width: `${((cats - pm) / (nm - pm)) * 100}%` }} />
            </div>
            <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>
              再雇 {nm - cats} 只 · 速度 ×2
            </div>
          </div>
        )}
      </div>
      <div className="actions">
        <button className={`btn ${affordable ? 'primary' : ''}`} disabled={!affordable} onClick={() => onBuy(t, n)} data-testid={`buy-cat-${t}`}>
          雇 {n} 只
          <span className="cost">
            <CoinIcon />
            {fmt(cost)}
          </span>
        </button>
      </div>
    </div>
  );
});

export function CatsScreen() {
  const fmt = useFmt();
  const game = useStore((s) => s.game);
  const mode = useStore((s) => s.settings.buyMode);
  const setSetting = useStore((s) => s.setSetting);
  const buyCats = useStore((s) => s.buyCats);
  const unlockTier = useStore((s) => s.unlockTier);
  const openTalents = useStore((s) => s.openTalents);
  const jump = useStore((s) => s.ui.jump);
  const clearJump = useStore((s) => s.clearJump);
  const now = useGameNow();
  // arriving from the locked card in the 刮卡 strip: bring the card to unlock into view
  useEffect(() => {
    if (jump !== 'unlock') return;
    // after the app has put the new tab at the top (its effect runs after this one): next frame
    const id = requestAnimationFrame(() => {
      document.querySelector<HTMLElement>('[data-testid=screen-cats] .counter.locked')?.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior });
      clearJump();
    });
    return () => cancelAnimationFrame(id);
  }, [jump, clearJump]);
  const income = totalIncome(game, now);
  const frenzy = game.frenzyUntil > now;
  const lastUnlocked = game.tiers.reduce((a, t, i) => (t.unlocked ? i + 1 : a), 1);

  return (
    <>
      {(game.challenge === 'nocats' || game.challenge === 'onetier') && (
        <div className="panel muted" data-testid="challenge-rule-cats">
          挑战中：{game.challenge === 'nocats' ? '这一轮不能雇猫。' : '这一轮只经营第 1 种卡，不能解锁新卡。'}放弃挑战就能恢复（刮卡页顶部的「放弃」）。
        </div>
      )}
      <div className="panel" style={{ display: 'grid', gap: 8 }}>
        <div className="row">
          <div className="grow">
            <h2 style={{ margin: 0 }}>猫咪刮卡铺</h2>
          </div>
        </div>
        {/* with large text the buy-amount buttons go under the income instead of off the edge */}
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', rowGap: 8 }}>
          <div>
            <div className="muted">全店每秒收入</div>
            <div style={{ fontSize: 24, fontWeight: 900 }} className="num">
              <CoinIcon /> {fmt(income)}
              {frenzy && <span style={{ color: 'var(--red)', fontSize: 14 }}> 加班中 ×6</span>}
            </div>
            {/* how much the shop earns while nobody's here: capped (see applyOffline) */}
            <div className="muted" style={{ fontSize: 12 }} data-testid="away-cap">
              离开后最多攒 {Math.round(offlineCapSeconds(game) / 3600)} 小时 · 效率 {Math.round(offlineEfficiency(game) * 100)}%
            </div>
          </div>
          <div className="seg" style={{ margin: 0, background: 'rgba(0,0,0,.08)' }} role="group" aria-label="购买数量">
            {([1, 10, 'max'] as const).map((m) => (
              <button
                key={String(m)}
                aria-pressed={mode === m}
                onClick={() => setSetting('buyMode', m)}
                style={{ color: mode === m ? undefined : 'var(--ink)', minWidth: 48 }}
              >
                {m === 'max' ? '最多' : `×${m}`}
              </button>
            ))}
          </div>
        </div>
      </div>

      {TIERS.map((def, i) => {
        const t = def.id;
        const ts = game.tiers[i];
        if (!ts.unlocked) {
          if (t !== lastUnlocked + 1) return null;
          const ok = canEverUnlock(game, t);
          const cost = unlockCost(t);
          const talent = TALENTS.find((x) => x.id === def.talent);
          return (
            <div key={t} className="panel counter locked" data-testid={`counter-${t}`}>
              <div className="avatar" style={{ filter: 'grayscale(1)', opacity: 0.6 }}>
                <CatFace look={def.cat} sleeping />
              </div>
              <div className="info">
                <div className="name">
                  {def.name} <small>{def.cat.breed} · 每张 {fmt(price(t))}</small>
                </div>
                <div className="muted">{ok ? def.slogan : `需要先在「升级 › 转运」点亮天赋「${talent?.name ?? def.name}」`}</div>
              </div>
              <div className="actions">
                {ok ? (
                  <button className="btn primary" disabled={game.coins < cost || game.challenge === 'onetier'} onClick={() => unlockTier(t)} data-testid={`unlock-${t}`}>
                    <Icon name="lock" /> 解锁新卡
                    <span className="cost">
                      <CoinIcon />
                      {fmt(cost)}
                    </span>
                  </button>
                ) : (
                  <button className="btn" onClick={openTalents} data-testid="goto-talents">
                    去看看天赋
                  </button>
                )}
              </div>
            </div>
          );
        }
        const n = mode === 'max' ? Math.max(1, maxAffordableCats(t, ts.cats, game.coins)) : mode;
        const cost = catCost(t, ts.cats, n);
        const noCats = game.challenge === 'nocats';
        return (
          <CounterRow
            key={t}
            t={t}
            cats={ts.cats}
            n={n}
            cost={cost}
            affordable={!noCats && game.coins >= cost}
            income={tierIncome(game, t, now, false)}
            cps={tierCardsPerSec(game, t, now, false)}
            perCat={catSpeedBase(t) * catSpeedMult(game, now, false)}
            onBuy={buyCats}
          />
        );
      })}

    </>
  );
}
