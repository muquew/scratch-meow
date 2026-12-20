/** Challenges: restricted runs with permanent rewards, never expiring, always free to abandon. */
import { describe, expect, it } from 'vitest';
import { CHALLENGES, ECON } from '../src/game/config';
import {
  challengeDone, comboMax, eventIntervalRange, hasTalent, manualMult, offlineCapSeconds, prizeMult, probsFor, unlockCost, upgradeCost,
} from '../src/game/economy';
import * as L from '../src/game/logic';
import { normalizeSave } from '../src/game/save';
import { seeded } from '../src/game/rng';
import { initialState, type GameState } from '../src/game/state';

const T0 = 1_700_000_000_000;

/** A player after one 转运, with a little 福 and some talents. */
function veteran(): GameState {
  const s = initialState(T0);
  s.prestiges = 1;
  s.stats.prestiges = 1;
  s.fu = 6;
  s.fuTotal = 12;
  s.talents = { starter: true, veterans: true };
  s.runEarned = 8e9; // worth 2 福
  return s;
}

describe('challenges', () => {
  it('open after the first 转运; starting one credits this run’s 福 and starts a fresh run under its rule', () => {
    const fresh = initialState(T0);
    expect(L.canStartChallenge(fresh, 'nocats')).toBe(false);
    const s = veteran();
    expect(L.startChallenge(s, 'nocats', T0)).toBe(2);
    expect(s.fuTotal).toBe(14);
    expect(s.challenge).toBe('nocats');
    expect(s.runEarned).toBe(0);
    expect(s.tiers.every((t) => t.cats === 0)).toBe(true); // 老员工's head-start cats are held back
    expect(L.buyCats(s, 1, 1)).toEqual([]);
    expect(s.tiers[0].cats).toBe(0);
  });

  it('不信运气: luck counts for nothing and cannot be bought', () => {
    const s = veteran();
    L.startChallenge(s, 'noluck', T0);
    s.upgrades.luck = 5;
    expect(probsFor(s)).toEqual(probsFor(initialState(T0)));
    s.coins = 1e12;
    expect(L.buyUpgrade(s, 'luck')).toBe(false);
    expect(L.buyUpgrade(s, 'gild')).toBe(true);
  });

  it('红包绝缘: no red envelope ever comes', () => {
    const s = veteran();
    L.startChallenge(s, 'noenvelopes', T0);
    const rng = seeded(1);
    for (let t = 1; t < 3600; t++) L.tick(s, 1000, T0 + t * 1000, rng);
    expect(s.event).toBeNull();
  });

  it('一心一意: no new tiers, even from 开张大吉/老员工', () => {
    const s = veteran();
    L.startChallenge(s, 'onetier', T0);
    expect(s.tiers.filter((t) => t.unlocked)).toHaveLength(1);
    s.coins = unlockCost(2) * 10;
    expect(L.canUnlockTier(s, 2)).toBe(false);
    expect(L.unlockTier(s, 2)).toEqual([]);
  });

  it('慢工细活: combos stay at one layer', () => {
    const s = veteran();
    L.startChallenge(s, 'nocombo', T0);
    const rng = seeded(2);
    for (let i = 0; i < 5; i++) {
      L.buyCard(s, 1, rng);
      L.revealCurrent(s, T0 + i * 1000);
      expect(s.combo).toBe(1);
    }
  });

  it('白手起家: no upgrades can be bought', () => {
    const s = veteran();
    L.startChallenge(s, 'noupgrades', T0);
    s.coins = 1e12;
    expect(L.buyUpgrade(s, 'paw')).toBe(false);
  });

  it('从头再来: talents do nothing this run, from the very start', () => {
    const s = veteran();
    L.startChallenge(s, 'notalents', T0);
    expect(hasTalent(s, 'starter')).toBe(false);
    expect(s.coins).toBe(50); // no 开张大吉 money
    expect(s.tiers[1].unlocked).toBe(false);
    L.abandonChallenge(s);
    expect(hasTalent(s, 'starter')).toBe(true);
  });

  it('completing the goal lifts the rule, keeps the run going and grants the permanent reward', () => {
    const s = veteran();
    L.startChallenge(s, 'nocats', T0);
    const before = manualMult(s);
    s.coins = unlockCost(2) + unlockCost(3) + unlockCost(4) + unlockCost(5);
    for (const t of [2, 3, 4, 5]) L.unlockTier(s, t);
    const events = L.checkChallenge(s, T0 + 1000);
    expect(events[0]).toEqual({ type: 'challenge', id: 'nocats', result: 'done' });
    expect(s.challenge).toBeNull();
    expect(challengeDone(s, 'nocats')).toBe(true);
    expect(manualMult(s)).toBeCloseTo(before * 1.5);
    expect(s.tiers[4].unlocked).toBe(true); // the run carries on
    expect(L.buyCats(s, 1, 1).length).toBeGreaterThanOrEqual(0);
    expect(s.tiers[0].cats).toBe(1);
    expect(s.achievements.challenges_1).toBeDefined();
    expect(L.canStartChallenge(s, 'nocats')).toBe(false); // each challenge is completed once
  });

  it('rewards: each one does what its card says', () => {
    const s = veteran();
    const base = {
      prize: prizeMult(s, 1),
      env: eventIntervalRange(s)[0],
      combo: comboMax(s),
      upg: upgradeCost('paw', 2, s),
      offline: offlineCapSeconds(s),
    };
    s.challengesDone = { noluck: T0, noenvelopes: T0, nocombo: T0, noupgrades: T0, notalents: T0 };
    expect(prizeMult(s, 1)).toBeCloseTo(base.prize * 1.25);
    expect(eventIntervalRange(s)[0]).toBeCloseTo(base.env * 0.8);
    expect(comboMax(s)).toBe(ECON.COMBO_MAX + 5);
    expect(upgradeCost('paw', 2, s)).toBeCloseTo(base.upg * 0.8);
    expect(offlineCapSeconds(s)).toBe(base.offline + 2 * 3600);
    // 闪电转运: 20% more 福
    const t = initialState(T0);
    t.runEarned = 1e9 * 10 ** 3; // 10 福
    expect(L.prestigeGain(t)).toBe(10);
    t.challengesDone = { speedrun: T0 };
    expect(L.prestigeGain(t)).toBe(12);
  });

  it('闪电转运: the target is ¾ of your 福 (at least 3); time running out just ends it', () => {
    const s = veteran();
    L.startChallenge(s, 'speedrun', T0);
    expect(s.challengeTarget).toBe(11); // ¾ of 14, rounded up
    s.runEarned = 1e9 * 10 ** 3;
    expect(L.checkChallenge(s, T0 + 10 * 60_000)).toEqual([]);
    s.runEarned = 1e9 * 11 ** 3;
    expect(L.checkChallenge(s, T0 + 10 * 60_000)[0]).toMatchObject({ result: 'done' });

    const late = veteran();
    L.startChallenge(late, 'speedrun', T0);
    const rng = seeded(3);
    let ev: L.GameEvent[] = [];
    for (let m = 1; m <= 31 && !ev.length; m++) ev = L.tick(late, 60_000, T0 + m * 60_000, rng).filter((e) => e.type === 'challenge');
    expect(ev).toEqual([{ type: 'challenge', id: 'speedrun', result: 'failed' }]);
    expect(late.challenge).toBeNull();
    expect(L.canStartChallenge(late, 'speedrun')).toBe(true); // try again any time
  });

  it('a normal 转运 ends a running challenge; abandoning loses nothing', () => {
    const s = veteran();
    L.startChallenge(s, 'noluck', T0);
    s.coins = 1234;
    L.abandonChallenge(s);
    expect(s.challenge).toBeNull();
    expect(s.coins).toBe(1234);
    L.startChallenge(s, 'noluck', T0);
    s.runEarned = 1e12;
    L.prestige(s, T0);
    expect(s.challenge).toBeNull();
  });

  it('saves keep challenge progress and drop nonsense', () => {
    const s = veteran();
    L.startChallenge(s, 'speedrun', T0);
    s.challengesDone = { nocats: T0 };
    const back = normalizeSave(JSON.parse(JSON.stringify({ game: s })), T0).game;
    expect(back.challenge).toBe('speedrun');
    expect(back.challengeTarget).toBe(11);
    expect(back.challengesDone).toEqual({ nocats: T0 });
    expect(back.stats.challenges).toBe(1);
    const bad = normalizeSave({ game: { ...s, challenge: 'cheat', challengesDone: { nocats: 'yes', bogus: 1 } } }, T0).game;
    expect(bad.challenge).toBeNull();
    expect(bad.challengesDone).toEqual({});
  });

  it('there are eight, each with a rule, a goal and a reward', () => {
    expect(CHALLENGES).toHaveLength(8);
    for (const c of CHALLENGES) expect(c.rule && c.reward && c.goal).toBeTruthy();
  });

  it('闪电转运 counts time actually spent: setting the clock back adds none, time away counts', () => {
    const s = veteran();
    L.startChallenge(s, 'speedrun', T0);
    const rng = seeded(4);
    L.tick(s, 60_000, T0 + 60_000, rng);
    // the device clock jumps back a day: no time is given back
    L.tick(s, -86_400_000, T0 - 86_400_000, rng);
    expect(s.challengeElapsedMs).toBe(60_000);
    // 40 minutes away: the challenge ran out meanwhile
    s.lastSeen = T0 + 60_000;
    L.applyOffline(s, T0 + 41 * 60_000, rng);
    expect(L.checkChallenge(s, T0 + 41 * 60_000)).toEqual([{ type: 'challenge', id: 'speedrun', result: 'failed' }]);
  });
});
