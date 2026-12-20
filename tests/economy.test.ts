import { describe, expect, it } from 'vitest';
import { BASE_WIN_PROBS, ECON, LUCKY_MIN_LOSE_PROB, MIN_LOSE_PROB, PRIZE_MULTS, TIERS, UPGRADES } from '../src/game/config';
import {
  catCost, earnedForFu, expectedMult, fuForEarned, levelProbs, maxAffordableCats, milestoneMult, nextMilestone, price, unlockCost,
  upgradeCost, totalIncome, tierIncome, evFor, probsFor,
} from '../src/game/economy';
import { initialState } from '../src/game/state';
import { rollLevel } from '../src/game/logic';
import { seeded } from '../src/game/rng';

describe('odds', () => {
  it('probabilities sum to 1 and never drop the losing chance under the floor', () => {
    for (let luck = 0; luck <= 40; luck++) {
      const p = levelProbs(luck);
      expect(p.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
      expect(p[0]).toBeGreaterThanOrEqual(MIN_LOSE_PROB - 1e-12);
      p.forEach((x) => expect(x).toBeGreaterThanOrEqual(0));
    }
  });

  it('luck raises the expected prize monotonically', () => {
    let prev = 0;
    for (let luck = 0; luck <= 20; luck++) {
      const ev = expectedMult(luck);
      expect(ev).toBeGreaterThanOrEqual(prev - 1e-12); // flat once the losing-chance floor is reached
      prev = ev;
    }
    expect(expectedMult(0)).toBeCloseTo(BASE_WIN_PROBS.reduce((a, p, i) => a + p * PRIZE_MULTS[i], 0), 12);
  });

  it('the prize the game actually rolls matches the published odds (no hidden weighting)', () => {
    const rng = seeded(1234);
    const luck = 5;
    const N = 400_000;
    const counts = new Array(8).fill(0);
    for (let i = 0; i < N; i++) counts[rollLevel(rng, levelProbs(luck))]++;
    const p = levelProbs(luck);
    for (let l = 0; l < 6; l++) {
      const expected = p[l] * N;
      const sd = Math.sqrt(N * p[l] * (1 - p[l]));
      expect(Math.abs(counts[l] - expected)).toBeLessThan(5 * sd + 1);
    }
  });

  it('rollLevel with a minimum never goes below it', () => {
    const rng = seeded(8);
    for (let i = 0; i < 5000; i++) expect(rollLevel(rng, levelProbs(0), 3)).toBeGreaterThanOrEqual(3);
  });
});

describe('luck caps', () => {
  it('every purchasable luck level raises the odds (no dead levels)', () => {
    const s = initialState(0);
    for (let lvl = 1; lvl <= 15; lvl++) {
      s.upgrades.luck = lvl;
      const prev = { ...s, upgrades: { ...s.upgrades, luck: lvl - 1 } };
      expect(evFor(s)).toBeGreaterThan(evFor(prev));
    }
    s.talents.lucky = true;
    for (let lvl = 16; lvl <= 20; lvl++) {
      s.upgrades.luck = lvl;
      const prev = { ...s, upgrades: { ...s.upgrades, luck: lvl - 1 } };
      expect(evFor(s)).toBeGreaterThan(evFor(prev));
      expect(probsFor(s)[0]).toBeGreaterThanOrEqual(LUCKY_MIN_LOSE_PROB);
    }
  });
});

describe('costs', () => {
  it('bulk cat cost equals the sum of single purchases', () => {
    for (const t of [1, 4, 9]) {
      let sum = 0;
      for (let i = 0; i < 25; i++) sum += catCost(t, 10 + i, 1);
      expect(catCost(t, 10, 25) / sum).toBeCloseTo(1, 9);
    }
  });

  it('maxAffordableCats is the largest affordable count', () => {
    const rng = seeded(2);
    for (let i = 0; i < 500; i++) {
      const t = 1 + Math.floor(rng() * TIERS.length);
      const owned = Math.floor(rng() * 300);
      const coins = catCost(t, owned, 1) * rng() * 1e4;
      const n = maxAffordableCats(t, owned, coins);
      if (n > 0) expect(catCost(t, owned, n)).toBeLessThanOrEqual(coins);
      expect(catCost(t, owned, n + 1)).toBeGreaterThan(coins);
    }
  });

  it('every tier is pricier than the last, with a growing unlock wall', () => {
    for (let t = 2; t <= TIERS.length; t++) {
      expect(price(t)).toBeGreaterThan(price(t - 1));
      if (t >= 4) expect(unlockCost(t) / unlockCost(t - 1)).toBeGreaterThan(unlockCost(t - 1) / unlockCost(t - 2));
    }
  });

  it('upgrades get more expensive every level', () => {
    for (const u of UPGRADES) expect(upgradeCost(u.id, 3)).toBeGreaterThan(upgradeCost(u.id, 2));
  });

  it('milestones double speed at the listed counts', () => {
    expect(milestoneMult(9)).toBe(1);
    expect(milestoneMult(10)).toBe(2);
    expect(milestoneMult(25)).toBe(4);
    expect(nextMilestone(10)).toBe(25);
    expect(nextMilestone(1e6)).toBeNull();
  });
});

describe('prestige', () => {
  it('福 thresholds are consistent', () => {
    for (let f = 1; f < 200; f++) {
      expect(fuForEarned(earnedForFu(f))).toBe(f);
      expect(fuForEarned(earnedForFu(f) * 0.999)).toBe(f - 1);
    }
    expect(fuForEarned(0)).toBe(0);
    expect(fuForEarned(-5)).toBe(0);
    expect(earnedForFu(1)).toBe(ECON.PRESTIGE_DIVISOR);
  });
});

describe('income', () => {
  it('no cats, no income; income sums per tier', () => {
    const s = initialState(0);
    expect(totalIncome(s, 0)).toBe(0);
    s.tiers[0].cats = 12;
    s.tiers[1].unlocked = true;
    s.tiers[1].cats = 3;
    expect(totalIncome(s, 0)).toBeCloseTo(tierIncome(s, 1, 0) + tierIncome(s, 2, 0), 9);
    s.frenzyUntil = 10_000;
    expect(totalIncome(s, 0)).toBeCloseTo(totalIncome(s, 0, false) * ECON.FRENZY_MULT, 6);
  });
});
