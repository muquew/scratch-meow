/** Pure economy formulas. Shared by the game store, the UI and the balance simulator. */
import {
  ACHIEVEMENTS, BASE_WIN_PROBS, ECON, LUCK_STEP, LUCKY_MIN_LOSE_PROB, MIN_LOSE_PROB, PRIZE_MULTS, TIERS, UPGRADES,
  RISK_WEIGHTS, type ChallengeId, type RiskProfile, type TalentId, type UpgradeDef, type UpgradeId,
} from './config';
import type { GameState } from './state';

export const tierDef = (t: number) => TIERS[t - 1];
export const GILD_STEP = 1.3;
export const CATFOOD_STEP = 1.3;

export const price = (t: number) => ECON.PRICE_BASE * ECON.PRICE_GROWTH ** (t - 1);
export const catSpeedBase = (t: number) => ECON.CAT_SPEED_BASE * ECON.CAT_SPEED_DECAY ** (t - 1);
export const catBaseCost = (t: number) => price(t) * ECON.CAT_COST_MULT * ECON.CAT_COST_RAMP ** (t - 1);
export const unlockCost = (t: number) =>
  t <= 1 ? 0 : price(t) * ECON.UNLOCK_MULT * ECON.UNLOCK_RAMP ** (t - 2) * ECON.UNLOCK_RAMP2 ** (((t - 2) * (t - 3)) / 2);

/** Cost of buying `count` cats when `owned` are already in the counter. */
export function catCost(t: number, owned: number, count = 1): number {
  const g = ECON.CAT_COST_GROWTH;
  return (catBaseCost(t) * g ** owned * (g ** count - 1)) / (g - 1);
}

/** Most cats bought in one go: the price of the next one is then far past any finite amount. */
const MAX_CAT_BATCH = 100_000;

/** How many cats can be bought with `coins` (0 if not even one). */
export function maxAffordableCats(t: number, owned: number, coins: number): number {
  const g = ECON.CAT_COST_GROWTH;
  const first = catBaseCost(t) * g ** owned;
  // an infinite amount (only reachable through a damaged save) buys what the largest finite one buys
  const have = Math.min(coins, Number.MAX_VALUE);
  if (!(have >= first) || !Number.isFinite(first)) return 0;
  const est = Math.floor(Math.log((have * (g - 1)) / first + 1) / Math.log(g));
  let n = Number.isFinite(est) ? Math.min(MAX_CAT_BATCH, Math.max(0, est)) : MAX_CAT_BATCH;
  // guard against floating point edge cases (a few steps at most; bounded so it always ends)
  for (let i = 0; i < 64 && n > 0 && !(catCost(t, owned, n) <= have); i++) n--;
  for (let i = 0; i < 64 && n < MAX_CAT_BATCH && catCost(t, owned, n + 1) <= have; i++) n++;
  // when the cost overflows the estimate can be far too high: halve until it is affordable
  while (n > 0 && !(catCost(t, owned, n) <= have)) n = Math.floor(n / 2);
  return n;
}

export function milestonesReached(cats: number): number {
  let n = 0;
  for (const m of ECON.MILESTONES) if (cats >= m) n++;
  return n;
}

export function nextMilestone(cats: number): number | null {
  for (const m of ECON.MILESTONES) if (cats < m) return m;
  return null;
}

export function prevMilestone(cats: number): number {
  let p = 0;
  for (const m of ECON.MILESTONES) if (cats >= m) p = m;
  return p;
}

export const milestoneMult = (cats: number) => 2 ** milestonesReached(cats);

export const upgradeDef = (id: UpgradeId) => UPGRADES.find((u) => u.id === id) as UpgradeDef;

export function upgradeMax(state: GameState, id: UpgradeId): number {
  const def = upgradeDef(id);
  if (id === 'luck' && hasTalent(state, 'lucky')) return def.max + 5;
  return def.max;
}

const MAX_PRICE = 1e300;
/** Highest level an upgrade can ever hold: for the endless ones, where its price is still a finite number. */
export function upgradeLevelCap(def: UpgradeDef): number {
  return Number.isFinite(def.max) ? def.max + (def.id === 'luck' ? 5 : 0) : Math.floor(Math.log(MAX_PRICE / def.baseCost) / Math.log(def.costGrowth));
}

/** Cost of the next level; pass the state so permanent discounts (白手起家) apply. */
export function upgradeCost(id: UpgradeId, level: number, state?: GameState): number {
  const def = upgradeDef(id);
  return def.baseCost * def.costGrowth ** level * (state && challengeDone(state, 'noupgrades') ? 0.8 : 1);
}

/* ---------- challenges ---------- */

export const inChallenge = (state: GameState, id: ChallengeId) => state.challenge === id;
export const challengeDone = (state: GameState, id: ChallengeId) => !!state.challengesDone[id];

/** Talents count, except during the 从头再来 challenge. */
export const hasTalent = (state: GameState, id: TalentId) => !!state.talents[id] && state.challenge !== 'notalents';

/* ---------- odds ---------- */

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const evOf = (wins: number[]) => wins.reduce((a, p, i) => a + p * PRIZE_MULTS[i], 0);

/** Re-shape a prize table by per-level weights, keeping its expected prize exactly. */
function reshape(wins: number[], weights: readonly number[]): number[] {
  const w = wins.map((p, i) => p * weights[i]);
  const k = evOf(wins) / evOf(w);
  return w.map((p) => p * k);
}

/**
 * Probabilities for each prize level given luck points (sums to 1). `risk` shapes the table like
 * real tickets differ: 稳健 wins more often with smaller tops, 刺激 less often with bigger ones —
 * always with the same average return as 均衡 at the same luck.
 */
export function levelProbs(luck: number, minLose = MIN_LOSE_PROB, risk: RiskProfile = 'balanced'): number[] {
  const scale = 1 + LUCK_STEP * luck;
  const base = BASE_WIN_PROBS.map((p, i) => (i === 0 ? 0 : p * scale));
  const maxWin = 1 - minLose;
  // past the floor even for 均衡 (very high luck): every profile uses the same capped table
  let wins = risk === 'balanced' || sum(base) > maxWin ? base : reshape(base, RISK_WEIGHTS[risk]);
  if (sum(wins) > maxWin && sum(base) <= maxWin) {
    // a 稳健 table near the losing-chance floor: blend toward the 均衡 shape (same expected prize)
    // just enough to respect the floor, instead of scaling every prize down
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 50; i++) {
      const t = (lo + hi) / 2;
      if (sum(wins.map((p, j) => p * (1 - t) + base[j] * t)) > maxWin) lo = t;
      else hi = t;
    }
    wins = wins.map((p, j) => p * (1 - hi) + base[j] * hi);
  }
  let winSum = wins.reduce((a, b) => a + b, 0);
  if (winSum > maxWin) {
    const k = maxWin / winSum; // (only when even the 均衡 table would pass the floor)
    for (let i = 1; i < wins.length; i++) wins[i] *= k;
    winSum = maxWin;
  }
  wins[0] = 1 - winSum;
  return wins;
}

/** Expected prize as a multiple of the price (no bonuses). */
export function expectedMult(luck: number, minLose = MIN_LOSE_PROB, risk: RiskProfile = 'balanced'): number {
  return levelProbs(luck, minLose, risk).reduce((a, p, i) => a + p * PRIZE_MULTS[i], 0);
}

export const riskOf = (tier?: number): RiskProfile => (tier ? TIERS[tier - 1].risk : 'balanced');

export const luckPoints = (state: GameState) => (inChallenge(state, 'noluck') ? 0 : state.upgrades.luck);

/** The 招财体质 talent lowers the floor on the losing chance, so its extra luck levels really count. */
export const minLoseProb = (state: GameState) => (hasTalent(state, 'lucky') ? LUCKY_MIN_LOSE_PROB : MIN_LOSE_PROB);
/** The odds the game actually rolls with for this player. */
export const probsFor = (state: GameState, tier?: number) => levelProbs(luckPoints(state), minLoseProb(state), riskOf(tier));
export const evFor = (state: GameState, tier?: number) => expectedMult(luckPoints(state), minLoseProb(state), riskOf(tier));

/* ---------- multipliers ---------- */

export function fuBonusPer(state: GameState): number {
  return hasTalent(state, 'fortune') ? 0.1 : ECON.FU_BONUS;
}

export function achievementCount(state: GameState): number {
  return Object.keys(state.achievements).length;
}

/** Achievements that raise income (keepsake badges don't). */
export function bonusAchievementCount(state: GameState): number {
  return ACHIEVEMENTS.filter((a) => !a.badge && state.achievements[a.id]).length;
}

export const ALL_LEVELS_MASK = (1 << PRIZE_MULTS.length) - 2; // bits 1..7

export function collectionComplete(state: GameState, t: number): boolean {
  return (state.tiers[t - 1].found & ALL_LEVELS_MASK) === ALL_LEVELS_MASK;
}

/** Multiplier applied to every printed prize of tier t (cats and hand alike). */
export function prizeMult(state: GameState, t: number): number {
  return (
    GILD_STEP ** state.upgrades.gild *
    (1 + fuBonusPer(state) * state.fuTotal) *
    (1 + ECON.ACHIEVEMENT_BONUS * bonusAchievementCount(state)) *
    (collectionComplete(state, t) ? 1 + ECON.COLLECTION_BONUS : 1) *
    (challengeDone(state, 'noluck') ? 1.25 : 1)
  );
}

/** Extra multiplier for hand-scratched cards. */
export function manualMult(state: GameState): number {
  return (ECON.MANUAL_BASE + state.upgrades.paw) * (hasTalent(state, 'handofgold') ? 3 : 1) * (challengeDone(state, 'nocats') ? 1.5 : 1);
}

/** 猫咪助威: cats work faster while the player is scratching by hand (a hand reveal in the last 12 s). */
export function cheering(state: GameState, now: number): boolean {
  return state.lastRevealAt > 0 && now >= state.lastRevealAt && now - state.lastRevealAt <= ECON.COMBO_WINDOW_MS;
}

export function cheerBoost(state: GameState): number {
  return ECON.CHEER_BOOST * (hasTalent(state, 'handofgold') ? 3 : 1);
}

/** Most combo layers (慢工细活 adds five). */
export function comboMax(state: GameState): number {
  return ECON.COMBO_MAX + (challengeDone(state, 'nocombo') ? 5 : 0);
}

export function comboMult(combo: number): number {
  return 1 + ECON.COMBO_BONUS * Math.max(0, combo - 1);
}

export function catSpeedMult(state: GameState, now: number, includeBuffs = true): number {
  let m = CATFOOD_STEP ** state.upgrades.catfood;
  if (hasTalent(state, 'school1')) m *= 2;
  if (hasTalent(state, 'school2')) m *= 3;
  if (challengeDone(state, 'onetier')) m *= 1.5;
  if (includeBuffs && cheering(state, now)) m *= 1 + cheerBoost(state);
  if (includeBuffs && state.frenzyUntil > now) m *= ECON.FRENZY_MULT;
  return m;
}

/** Cards per second scratched by tier t's counter. */
export function tierCardsPerSec(state: GameState, t: number, now: number, includeBuffs = true): number {
  const cats = state.tiers[t - 1].cats;
  if (cats <= 0) return 0;
  return cats * catSpeedBase(t) * milestoneMult(cats) * catSpeedMult(state, now, includeBuffs);
}

/**
 * Expected coins per second from tier t's counter. Cats' cards come from the shop's own
 * stock, so their whole prize is income (keeps every multiplier linear and predictable).
 */
export function tierIncome(state: GameState, t: number, now: number, includeBuffs = true): number {
  const cps = tierCardsPerSec(state, t, now, includeBuffs);
  if (cps === 0) return 0;
  return cps * price(t) * evFor(state, t) * prizeMult(state, t);
}

export function totalIncome(state: GameState, now: number, includeBuffs = true): number {
  let sum = 0;
  for (let t = 1; t <= TIERS.length; t++) sum += tierIncome(state, t, now, includeBuffs);
  return sum;
}

export function totalCats(state: GameState): number {
  return state.tiers.reduce((a, x) => a + x.cats, 0);
}

export function unlockedCount(state: GameState): number {
  return state.tiers.filter((x) => x.unlocked).length;
}

export function highestUnlocked(state: GameState): number {
  let h = 1;
  state.tiers.forEach((x, i) => {
    if (x.unlocked) h = i + 1;
  });
  return h;
}

export function canEverUnlock(state: GameState, t: number): boolean {
  const def = tierDef(t);
  return !def.talent || hasTalent(state, def.talent);
}

/* ---------- prestige ---------- */

export function fuForEarned(runEarned: number): number {
  // tiny epsilon so exact cubes don't round down because of floating point
  return Math.floor((Math.max(0, runEarned) / ECON.PRESTIGE_DIVISOR) ** (1 / ECON.PRESTIGE_ROOT) + 1e-9);
}

/** Total earnings this run needed for the next 福. */
export function earnedForFu(fu: number): number {
  return fu ** ECON.PRESTIGE_ROOT * ECON.PRESTIGE_DIVISOR;
}

/* ---------- offline / events / scratching ---------- */

export function offlineCapSeconds(state: GameState): number {
  const hours = (ECON.OFFLINE_BASE_H + state.upgrades.pillow) * (hasTalent(state, 'dream') ? 2 : 1);
  return (hours + (challengeDone(state, 'notalents') ? 2 : 0)) * 3600;
}

export function offlineEfficiency(state: GameState): number {
  return hasTalent(state, 'dream') ? 1 : ECON.OFFLINE_EFFICIENCY;
}

export function eventIntervalRange(state: GameState): [number, number] {
  let k = 0.88 ** state.upgrades.radar;
  if (hasTalent(state, 'rain')) k *= 0.6;
  if (challengeDone(state, 'noenvelopes')) k *= 0.8;
  return [ECON.EVENT_MIN_S * k, ECON.EVENT_MAX_S * k];
}

/** Brush radius as a fraction of card width. */
export function brushFraction(state: GameState): number {
  return 0.075 * (1 + 0.16 * state.upgrades.blade);
}

/** Share of each key zone (a symbol, a number, an amount…) that must be scratched before it pops open. */
export function revealThreshold(state: GameState): number {
  return Math.max(0.3, 0.5 - 0.03 * state.upgrades.blade);
}

export function goldenMult(state: GameState): number {
  return hasTalent(state, 'goldmaster') ? 15 : ECON.GOLDEN_MULT;
}

export function achievementById(id: string) {
  return ACHIEVEMENTS.find((a) => a.id === id);
}
