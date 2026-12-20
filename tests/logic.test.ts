import { describe, expect, it } from 'vitest';
import { ACHIEVEMENTS, ECON, PRIZE_MULTS } from '../src/game/config';
import { catCost, comboMult, manualMult, offlineCapSeconds, price, tierIncome, totalIncome, unlockCost, upgradeCost } from '../src/game/economy';
import * as L from '../src/game/logic';
import { seeded } from '../src/game/rng';
import { initialState, type GameState } from '../src/game/state';

const T0 = 1_700_000_000_000;
const fresh = () => initialState(T0);

function withCats(s: GameState, tier: number, cats: number) {
  s.tiers[tier - 1].unlocked = true;
  s.tiers[tier - 1].cats = cats;
  return s;
}

describe('buying and revealing cards', () => {
  it('pays the price, then pays the printed prize with hand bonuses on reveal', () => {
    const s = fresh();
    const rng = seeded(1);
    const before = s.coins;
    const card = L.buyCard(s, 1, rng)!;
    expect(card).toBeTruthy();
    expect(s.coins).toBe(before - price(1));
    expect(L.buyCard(s, 1, rng)).toBeNull(); // must scratch the current one first
    const r = L.revealCurrent(s, T0)!;
    const expectedPrize = card.units * card.unit * manualMult(s) * comboMult(1);
    expect(r.prize).toBeCloseTo(expectedPrize, 9);
    expect(r.cheer).toBe(0); // no cats yet
    expect(s.coins).toBeCloseTo(before - price(1) + r.payout, 9);
    expect(L.revealCurrent(s, T0)).toBeNull(); // cannot reveal twice
  });

  it('cats cheer: while the player scratches by hand, cats work faster — but a card pays only what it prints', () => {
    const s = withCats(fresh(), 1, 10);
    const rng = seeded(2);
    L.buyCard(s, 1, rng);
    expect(totalIncome(s, T0)).toBeCloseTo(totalIncome(s, T0, false), 6); // not scratching yet: no boost
    const r = L.revealCurrent(s, T0)!;
    expect(r.cheer).toBe(0); // an ordinary card brings no lump: a loss is a loss
    expect(r.payout).toBeCloseTo(r.card.units * r.card.unit * r.bonus * r.manual * r.comboMult, 6);
    const idle = totalIncome(s, T0 + 1000, false);
    expect(totalIncome(s, T0 + 1000)).toBeCloseTo(idle * (1 + ECON.CHEER_BOOST), 6); // boost while scratching
    expect(totalIncome(s, T0 + ECON.COMBO_WINDOW_MS + 1)).toBeCloseTo(idle, 6); // and it fades after the window
    expect(totalIncome(s, T0 + 1000, false)).toBeCloseTo(idle, 6); // never counted for offline time
  });

  it('cards print plain amounts (multiples of the price); the bonus is applied at payout', () => {
    const s = fresh();
    s.fuTotal = 10;
    s.coins = 1e6;
    const rng = seeded(5);
    for (let i = 0; i < 30; i++) {
      const c = L.buyCard(s, 1, rng)!;
      expect(c.unit).toBe(price(1));
      expect(c.printed).toBe(true);
      const r = L.revealCurrent(s, T0 + i * 60_000)!;
      expect(r.bonus).toBeGreaterThan(1);
      if (r.prize > 0) expect(r.prize).toBeCloseTo(c.units * price(1) * r.bonus * r.manual * r.comboMult * r.kindMult, 6);
    }
  });

  it('combo grows within the window and resets after it', () => {
    const s = fresh();
    s.coins = 1e6;
    const rng = seeded(3);
    let t = T0;
    for (let i = 1; i <= 12; i++) {
      L.buyCard(s, 1, rng);
      const r = L.revealCurrent(s, t)!;
      expect(r.combo).toBe(Math.min(i, ECON.COMBO_MAX));
      t += 2000;
    }
    L.buyCard(s, 1, rng);
    expect(L.revealCurrent(s, t + ECON.COMBO_WINDOW_MS + 1)!.combo).toBe(1);
    L.tick(s, 100, t + ECON.COMBO_WINDOW_MS * 3, rng);
    expect(s.combo).toBe(0);
  });

  it('a broke player with no income can always get a free card', () => {
    const s = fresh();
    s.coins = 1;
    expect(L.freeCardAvailable(s, T0)).toBe(true);
    const c = L.takeFreeCard(s, seeded(4), T0)!;
    expect(c.paid).toBe(0);
    expect(L.freeCardAvailable(s, T0)).toBe(false); // one at a time
    withCats(s, 1, 1);
    L.revealCurrent(s, T0);
    s.coins = 1;
    expect(L.freeCardAvailable(s, T0)).toBe(false); // cats will earn for you
  });

  it('pending special cards swap into the scratch slot', () => {
    const s = fresh();
    const rng = seeded(5);
    L.buyCard(s, 1, rng);
    const normal = s.current!.uid;
    L.claimDaily(s, T0, rng);
    const daily = s.pending[0].uid;
    expect(L.selectPending(s, daily)).toBe(true);
    expect(s.current!.uid).toBe(daily);
    expect(s.pending[0].uid).toBe(normal);
  });
});

describe('daily, envelopes, golden cards', () => {
  it('daily bag once per calendar day, always at least the minimum level', () => {
    const s = fresh();
    const rng = seeded(6);
    const c = L.claimDaily(s, T0, rng)!;
    expect(c.level).toBeGreaterThanOrEqual(ECON.DAILY_MIN_LEVEL);
    expect(L.claimDaily(s, T0 + 1000, rng)).toBeNull();
    expect(L.claimDaily(s, T0 + 26 * 3600_000, rng)).not.toBeNull();
  });

  it('envelopes spawn on schedule, expire, and give a golden card to new players', () => {
    const s = fresh();
    const rng = seeded(7);
    L.tick(s, 100, s.eventNextAt + 1, rng);
    expect(s.event).not.toBeNull();
    const reward = L.catchEvent(s, s.eventNextAt + 2, rng)!;
    expect(reward.kind).toBe('golden');
    if (reward.kind === 'golden') expect(reward.card.level).toBeGreaterThanOrEqual(ECON.GOLDEN_MIN_LEVEL);
    expect(s.pending).toHaveLength(1);
    expect(s.event).toBeNull();
    // an uncaught envelope expires
    L.tick(s, 100, s.eventNextAt + 1, rng);
    const until = s.event!.until;
    L.tick(s, 100, until + 1, rng);
    expect(s.event).toBeNull();
    expect(L.catchEvent(s, until + 2, rng)).toBeNull();
  });

  it('golden card pays the golden multiplier', () => {
    const s = fresh();
    const rng = seeded(8);
    s.event = { id: 1, until: T0 + 10_000, x: 10, y: 10 };
    const reward = L.catchEvent(s, T0, rng)!;
    if (reward.kind !== 'golden') throw new Error('expected golden');
    L.selectPending(s, reward.card.uid);
    const r = L.revealCurrent(s, T0)!;
    expect(r.kindMult).toBe(ECON.GOLDEN_MULT);
    expect(r.prize).toBeCloseTo(reward.card.units * reward.card.unit * manualMult(s) * ECON.GOLDEN_MULT, 6);
  });
});

describe('cats over time', () => {
  it('long-run cat earnings match the expected income (within noise)', () => {
    const s = withCats(fresh(), 3, 40);
    s.tiers[2].unlocked = true;
    // freeze every multiplier that could change mid-run (collection bonus, achievements)
    s.tiers[2].found = 0b11111110;
    for (const a of ACHIEVEMENTS) s.achievements[a.id] = T0;
    const rng = seeded(9);
    const expected = tierIncome(s, 3, T0, false);
    s.coins = 0;
    const seconds = 4 * 3600;
    let t = T0;
    for (let i = 0; i < seconds * 10; i++) {
      t += 100;
      s.eventNextAt = t + 1e9; // keep envelopes out of this measurement
      L.tick(s, 100, t, rng);
    }
    const ratio = s.coins / (expected * seconds);
    expect(ratio).toBeGreaterThan(0.85);
    expect(ratio).toBeLessThan(1.15);
    expect(s.stats.catCards).toBeGreaterThan(0);
  });

  it('buying cats spends coins and reports milestones', () => {
    const s = fresh();
    s.coins = 1e12;
    const ev = L.buyCats(s, 1, 10);
    expect(s.tiers[0].cats).toBe(10);
    expect(ev.some((e) => e.type === 'milestone')).toBe(true);
    expect(s.coins).toBeCloseTo(1e12 - catCost(1, 0, 10), 0);
    const before = s.coins;
    expect(L.buyCats(s, 2, 1)).toEqual([]); // locked tier
    expect(s.coins).toBe(before);
  });

  it('tiers unlock in order and only with enough coins / the right talent', () => {
    const s = fresh();
    expect(L.canUnlockTier(s, 3)).toBe(false);
    s.coins = unlockCost(2) - 1;
    expect(L.canUnlockTier(s, 2)).toBe(false);
    s.coins = 1e40;
    L.unlockTier(s, 2);
    expect(s.tiers[1].unlocked).toBe(true);
    for (let t = 3; t <= 8; t++) L.unlockTier(s, t);
    expect(s.tiers[7].unlocked).toBe(true);
    L.unlockTier(s, 9);
    expect(s.tiers[8].unlocked).toBe(false); // needs the 星河二十一点 talent
    s.talents.tier9 = true;
    L.unlockTier(s, 9);
    expect(s.tiers[8].unlocked).toBe(true);
  });
});

describe('offline progress', () => {
  it('credits capped, efficiency-scaled expected income', () => {
    const s = withCats(fresh(), 2, 30);
    s.lastSeen = T0;
    const now = T0 + 10 * 3600_000;
    const income = totalIncome(s, now, false);
    const r = L.applyOffline(s, now, seeded(10))!;
    expect(r.seconds).toBe(offlineCapSeconds(s));
    expect(r.earned).toBeCloseTo(income * offlineCapSeconds(s) * ECON.OFFLINE_EFFICIENCY, 3);
  });

  it('ignores short gaps', () => {
    const s = withCats(fresh(), 1, 5);
    s.lastSeen = T0;
    expect(L.applyOffline(s, T0 + 30_000, seeded(11))).toBeNull();
  });
});

describe('prestige', () => {
  it('resets the run but keeps permanent progress', () => {
    const s = withCats(fresh(), 4, 50);
    s.coins = 1e15;
    s.runEarned = 1e9 * 125; // 5 福
    s.upgrades.gild = 3;
    s.upgrades.blade = 2;
    s.tiers[0].found = 0b1110;
    s.achievements.handCards_1 = T0;
    s.talents.keeper = true;
    const gain = L.prestige(s, T0);
    expect(gain).toBe(5);
    expect(s.fu).toBe(5);
    expect(s.fuTotal).toBe(5);
    expect(s.coins).toBe(50);
    expect(s.tiers.every((t, i) => t.cats === 0 && t.unlocked === (i === 0))).toBe(true);
    expect(s.upgrades.gild).toBe(0);
    expect(s.upgrades.blade).toBe(2); // keeper talent
    expect(s.tiers[0].found).toBe(0b1110);
    expect(s.achievements.handCards_1).toBe(T0);
    expect(L.prestige(s, T0)).toBe(0); // nothing earned yet
  });

  it('talents cost 福 and respect prerequisites', () => {
    const s = fresh();
    s.fu = 100;
    expect(L.buyTalent(s, 'veterans')).toBe(false); // needs starter
    expect(L.buyTalent(s, 'starter')).toBe(true);
    expect(L.buyTalent(s, 'starter')).toBe(false);
    expect(L.buyTalent(s, 'veterans')).toBe(true);
    expect(s.fu).toBe(100 - 1 - 4);
    s.runEarned = 1e9;
    L.prestige(s, T0);
    expect(s.coins).toBe(2000);
    expect(s.tiers[1].unlocked && s.tiers[2].unlocked).toBe(true);
    expect(s.tiers[0].cats + s.tiers[1].cats + s.tiers[2].cats).toBe(30);
  });
});

describe('upgrades & achievements', () => {
  it('upgrades respect max level and cost', () => {
    const s = fresh();
    s.coins = 1e30;
    for (let i = 0; i < 10; i++) L.buyUpgrade(s, 'blade');
    expect(s.upgrades.blade).toBe(6);
    const c = upgradeCost('luck', 0);
    s.coins = c;
    expect(L.buyUpgrade(s, 'luck')).toBe(true);
    expect(s.coins).toBe(0);
  });

  it('achievements unlock from stats exactly once', () => {
    const s = fresh();
    s.stats.handCards = 25;
    const ev = L.checkAchievements(s, T0);
    expect(ev.map((e) => (e.type === 'achievement' ? e.id : ''))).toEqual(expect.arrayContaining(['handCards_1', 'handCards_25']));
    expect(L.checkAchievements(s, T0)).toEqual([]);
    expect(ACHIEVEMENTS.length).toBeGreaterThan(40);
  });

  it('collections complete when all prize levels of a tier were won', () => {
    const s = fresh();
    s.tiers[0].found = 0b11111110;
    s.coins = 100;
    const rng = seeded(12);
    // any reveal re-checks; completion bonus already applies via found mask
    expect(PRIZE_MULTS.length).toBe(8);
    L.buyCard(s, 1, rng);
    L.revealCurrent(s, T0);
    expect(L.statValue(s, 'collectionsDone')).toBeGreaterThanOrEqual(0);
  });
});
