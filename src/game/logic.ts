/**
 * Game actions. Every function mutates the given state in place (the store wraps them in
 * immer, the simulator calls them on plain objects) and returns what the UI needs to animate.
 */
import { ACHIEVEMENTS, CHALLENGES, ECON, PRIZE_MULTS, TALENTS, TIERS, type ChallengeId, type TalentId, type UpgradeId } from './config';
import {
  canEverUnlock, catCost, challengeDone, collectionComplete, comboMax, comboMult, eventIntervalRange, fuForEarned, goldenMult, inChallenge,
  hasTalent, highestUnlocked, manualMult, milestonesReached, offlineCapSeconds, probsFor,
  offlineEfficiency, price, prizeMult, tierCardsPerSec, tierDef, totalCats, totalIncome, unlockCost,
  unlockedCount, upgradeCost, upgradeMax,
} from './economy';
import { generateLayout } from './layouts';
import { poisson, randInt, uid, weightedIndex, type Rng } from './rng';
import { emptyUpgrades, MAX_AMOUNT, type CardInstance, type CardKind, type GameState } from './state';

/** A cat's win goes to the feed only if it is worth at least this many seconds of total income. */
export const FEED_MIN_SECONDS = 20;

export type GameEvent =
  | { type: 'achievement'; id: string }
  | { type: 'collection'; tier: number }
  | { type: 'bigwin'; tier: number; level: number; amount: number; by: 'cat' | 'hand' }
  | { type: 'milestone'; tier: number; cats: number }
  | { type: 'challenge'; id: ChallengeId; result: 'done' | 'failed' };

export interface RevealResult {
  card: CardInstance;
  /** the printed prize */
  base: number;
  /** the player's prize bonus applied to it (福, 镀金, 成就, 图鉴, 挑战) */
  bonus: number;
  /** prize part (printed prize × every bonus) */
  prize: number;
  /** 红利 of a special card (金卡 / 福袋), 0 for ordinary cards */
  cheer: number;
  manual: number;
  combo: number;
  comboMult: number;
  kindMult: number;
  payout: number;
  events: GameEvent[];
}

/* ---------------- helpers ---------------- */

export function dayKey(now: number): string {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Roll a prize level from the given odds (see probsFor), optionally conditioned on a minimum level. */
export function rollLevel(rng: Rng, probs: readonly number[], minLevel = 0): number {
  return weightedIndex(rng, minLevel > 0 ? probs.map((p, i) => (i < minLevel ? 0 : p)) : probs);
}

export function makeCard(s: GameState, tier: number, kind: CardKind, rng: Rng, minLevel = 0): CardInstance {
  // ordinary cards use their own type's table; must-win specials (金卡/福袋) use the 均衡 one, so what
  // they're worth never depends on which card type happens to be the player's highest
  const level = rollLevel(rng, kind === 'normal' || kind === 'free' ? probsFor(s, tier) : probsFor(s), minLevel);
  return {
    uid: uid(rng),
    tier,
    kind,
    level,
    units: PRIZE_MULTS[level],
    // the ticket prints plain amounts (multiples of the price, like a real one); the player's
    // bonuses are applied when it pays out, and listed separately
    unit: price(tier),
    printed: true,
    paid: kind === 'normal' ? price(tier) : 0,
    layout: generateLayout(tierDef(tier).mechanic, level, rng),
    revealed: false,
  };
}

function earn(s: GameState, amount: number) {
  if (!(amount > 0)) return; // nothing, or not a number
  s.coins = Math.min(MAX_AMOUNT, s.coins + amount);
  s.runEarned = Math.min(MAX_AMOUNT, s.runEarned + amount);
  s.stats.lifetimeEarned = Math.min(MAX_AMOUNT, s.stats.lifetimeEarned + amount);
}

/**
 * Timers that the device clock can strand in the future: when the clock is set back (or was set
 * forward when they were made), they would otherwise last hours or days. Each is pulled back to the
 * longest it can really have left.
 */
function clampTimers(s: GameState, now: number) {
  if (s.lastRevealAt > now) s.lastRevealAt = now;
  // back-to-back catches stack up, but never anywhere near this far
  if (s.frenzyUntil > now + ECON.FRENZY_S * 10_000) s.frenzyUntil = now + ECON.FRENZY_S * 1000;
  if (s.event && s.event.until > now + ECON.EVENT_LIFETIME_S * 1000) s.event.until = now + ECON.EVENT_LIFETIME_S * 1000;
  if (s.eventNextAt > now + eventIntervalRange(s)[1] * 1000) s.eventNextAt = now + eventIntervalRange(s)[0] * 1000;
}

function pushFeed(s: GameState, tier: number, level: number, amount: number, by: 'cat' | 'hand', now: number) {
  s.feed.unshift({ id: ++s.feedSeq, at: now, tier, level, amount, by });
  if (s.feed.length > 30) s.feed.length = 30;
}

function markFound(s: GameState, tier: number, level: number, events: GameEvent[]) {
  if (level <= 0) return;
  const ts = s.tiers[tier - 1];
  const wasComplete = collectionComplete(s, tier);
  ts.found |= 1 << level;
  if (!wasComplete && collectionComplete(s, tier)) {
    s.stats.collectionsDone = s.tiers.filter((_, i) => collectionComplete(s, i + 1)).length;
    events.push({ type: 'collection', tier });
  }
}

export function hasUnrevealedCurrent(s: GameState): boolean {
  return !!s.current && !s.current.revealed;
}

/* ---------------- manual play ---------------- */

/** 红利: the lump of income a must-win special card (金卡 / 福袋) brings. Ordinary cards bring none:
 *  what a card pays is exactly what is printed on it (times the player's bonuses). */
export function cheerBonus(s: GameState, kind: CardKind, now: number): number {
  const secs = ECON.BONUS_SECONDS[kind] ?? 0;
  const talent = hasTalent(s, 'handofgold') ? 3 : 1;
  return totalIncome(s, now, false) * secs * talent;
}

export function canBuyCard(s: GameState, tier: number): boolean {
  return s.tiers[tier - 1]?.unlocked && s.coins >= price(tier) && !hasUnrevealedCurrent(s);
}

export function buyCard(s: GameState, tier: number, rng: Rng): CardInstance | null {
  if (!canBuyCard(s, tier)) return null;
  s.coins -= price(tier);
  s.manualTier = tier;
  s.stats.handBought++;
  s.current = makeCard(s, tier, 'normal', rng);
  return s.current;
}

/** A free starter card so a broke player with no cats is never stuck. */
export function freeCardAvailable(s: GameState, now: number): boolean {
  return s.coins < price(1) && totalIncome(s, now) <= 0 && !hasUnrevealedCurrent(s) && s.pending.length === 0;
}

export function takeFreeCard(s: GameState, rng: Rng, now: number): CardInstance | null {
  if (!freeCardAvailable(s, now)) return null;
  s.current = makeCard(s, 1, 'free', rng);
  return s.current;
}

/** Swap a pending special card into the scratch slot (an unrevealed current card goes back to the tray). */
export function selectPending(s: GameState, cardUid: string): boolean {
  const i = s.pending.findIndex((c) => c.uid === cardUid);
  if (i < 0) return false;
  const [card] = s.pending.splice(i, 1);
  if (s.current && !s.current.revealed) s.pending.unshift(s.current);
  s.current = card;
  return true;
}

export function revealCurrent(s: GameState, now: number): RevealResult | null {
  const card = s.current;
  if (!card || card.revealed) return null;
  const events: GameEvent[] = [];

  // 慢工细活: no combo this run
  s.combo = !inChallenge(s, 'nocombo') && s.combo > 0 && now - s.lastRevealAt <= ECON.COMBO_WINDOW_MS ? Math.min(comboMax(s), s.combo + 1) : 1;
  s.lastRevealAt = now;
  s.stats.bestCombo = Math.max(s.stats.bestCombo, s.combo);

  const base = card.units * card.unit;
  // cards dealt before prizes were printed plain already had the bonus folded into their unit
  const bonus = card.printed ? prizeMult(s, card.tier) : 1;
  const manual = manualMult(s);
  const cm = comboMult(s.combo);
  const kindMult = card.kind === 'golden' ? goldenMult(s) : card.kind === 'daily' ? ECON.DAILY_MULT : 1;
  const prize = base > 0 ? base * bonus * manual * cm * kindMult : 0;
  const cheer = cheerBonus(s, card.kind, now) * cm;
  const payout = prize + cheer;

  card.revealed = true;
  card.payout = payout;
  s.stats.handCards++;
  if (card.kind === 'golden') s.stats.goldenCards++;
  if (payout > 0) earn(s, payout);
  if (prize > 0) {
    s.stats.bestMult = Math.max(s.stats.bestMult, card.units);
    s.stats.biggestWin = Math.max(s.stats.biggestWin, payout);
    if (card.level === 7) s.stats.jackpots++;
    markFound(s, card.tier, card.level, events);
    if (card.level >= 5) {
      pushFeed(s, card.tier, card.level, payout, 'hand', now);
    }
  }
  events.push(...checkAchievements(s, now));
  return { card, base, bonus, prize, cheer, manual, combo: s.combo, comboMult: cm, kindMult, payout, events };
}

/* ---------------- cats, tiers, upgrades, talents ---------------- */

export function buyCats(s: GameState, tier: number, count: number): GameEvent[] {
  const ts = s.tiers[tier - 1];
  if (!ts?.unlocked || count <= 0 || inChallenge(s, 'nocats')) return [];
  const cost = catCost(tier, ts.cats, count);
  if (s.coins < cost) return [];
  const before = milestonesReached(ts.cats);
  s.coins -= cost;
  ts.cats += count;
  s.stats.catsOwned = Math.max(s.stats.catsOwned, totalCats(s));
  const events: GameEvent[] = [];
  if (milestonesReached(ts.cats) > before) events.push({ type: 'milestone', tier, cats: ts.cats });
  events.push(...checkAchievements(s, Date.now()));
  return events;
}

export function canUnlockTier(s: GameState, tier: number): boolean {
  if (tier < 2 || tier > TIERS.length || inChallenge(s, 'onetier')) return false;
  const ts = s.tiers[tier - 1];
  return !ts.unlocked && s.tiers[tier - 2].unlocked && canEverUnlock(s, tier) && s.coins >= unlockCost(tier);
}

export function unlockTier(s: GameState, tier: number): GameEvent[] {
  if (!canUnlockTier(s, tier)) return [];
  s.coins -= unlockCost(tier);
  s.tiers[tier - 1].unlocked = true;
  s.stats.tiersUnlocked = Math.max(s.stats.tiersUnlocked, unlockedCount(s));
  return checkAchievements(s, Date.now());
}

export function canBuyUpgrade(s: GameState, id: UpgradeId): boolean {
  if (inChallenge(s, 'noupgrades') || (id === 'luck' && inChallenge(s, 'noluck'))) return false;
  const lvl = s.upgrades[id];
  return lvl < upgradeMax(s, id) && s.coins >= upgradeCost(id, lvl, s);
}

export function buyUpgrade(s: GameState, id: UpgradeId): boolean {
  if (!canBuyUpgrade(s, id)) return false;
  s.coins -= upgradeCost(id, s.upgrades[id], s);
  s.upgrades[id]++;
  return true;
}

export function talentDef(id: TalentId) {
  return TALENTS.find((t) => t.id === id)!;
}

export function canBuyTalent(s: GameState, id: TalentId): boolean {
  const def = talentDef(id);
  if (s.talents[id]) return false;
  if (def.requires && !s.talents[def.requires]) return false;
  return s.fu >= def.cost;
}

export function buyTalent(s: GameState, id: TalentId): boolean {
  if (!canBuyTalent(s, id)) return false;
  s.fu -= talentDef(id).cost;
  s.talents[id] = true;
  return true;
}

/* ---------------- prestige ---------------- */

export function prestigeGain(s: GameState): number {
  // 闪电转运's reward: 20% more 福
  return Math.floor(fuForEarned(s.runEarned) * (challengeDone(s, 'speedrun') ? 1.2 : 1) + 1e-9);
}

export function prestige(s: GameState, now: number): number {
  const gain = prestigeGain(s);
  if (gain < 1) return 0;
  creditFu(s, gain);
  s.challenge = null; // a normal 转运 ends any challenge
  resetRun(s, now);
  return gain;
}

function creditFu(s: GameState, gain: number) {
  s.fu += gain;
  s.fuTotal += gain;
  s.prestiges++;
  s.stats.prestiges++;
  s.stats.totalFuEarned += gain;
}

/** Start a fresh run (what 转运 does after crediting 福). Talents apply unless the run's challenge turns them off. */
function resetRun(s: GameState, now: number) {
  const kept = emptyUpgrades();
  if (hasTalent(s, 'keeper')) {
    kept.blade = s.upgrades.blade;
    kept.radar = s.upgrades.radar;
    kept.pillow = s.upgrades.pillow;
  }
  s.upgrades = kept;
  const starter = hasTalent(s, 'starter');
  const veterans = hasTalent(s, 'veterans');
  // a challenge's rule wins over talents: no head-start cats in 徒手开店, no extra counters in 一心一意
  const oneTier = inChallenge(s, 'onetier');
  const noCats = inChallenge(s, 'nocats');
  s.tiers.forEach((ts, i) => {
    ts.unlocked = i === 0 || (!oneTier && ((starter && i === 1) || (veterans && i === 2)));
    ts.cats = !noCats && ts.unlocked && veterans && i < 3 ? 10 : 0;
    ts.acc = 0;
  });
  s.coins = starter ? 2000 : 50;
  s.runEarned = 0;
  s.manualTier = 1;
  s.current = null;
  s.pending = [];
  s.combo = 0;
  s.frenzyUntil = 0;
  s.event = null;
  s.eventNextAt = now + 30_000;
  s.runStartedAt = now;
  s.stats.catsOwned = Math.max(s.stats.catsOwned, totalCats(s));
  // achievements are picked up (and announced) by the next tick
}

/* ---------------- challenges ---------------- */

export const challengeDef = (id: ChallengeId) => CHALLENGES.find((c) => c.id === id)!;

/** Challenges open up after the first 转运; each can be completed once. */
export function canStartChallenge(s: GameState, id: ChallengeId): boolean {
  return s.prestiges > 0 && !s.challengesDone[id] && s.challenge !== id;
}

/**
 * Start a challenge: like 转运 (any 福 this run is worth is credited), then a fresh run under the
 * challenge's rule. Returns the 福 credited.
 */
export function startChallenge(s: GameState, id: ChallengeId, now: number): number {
  if (!canStartChallenge(s, id)) return 0;
  const gain = prestigeGain(s);
  if (gain >= 1) creditFu(s, gain);
  s.challenge = id;
  s.challengeStartedAt = now;
  s.challengeElapsedMs = 0;
  s.challengeTarget = id === 'speedrun' ? speedrunTarget(s.fuTotal) : 0;
  resetRun(s, now);
  return gain;
}

/** 闪电转运: a 转运 worth ¾ of the 福 collected so far (at least 3), within the time limit. */
export const speedrunTarget = (fuTotal: number) => Math.max(3, Math.ceil(fuTotal * 0.75));

/** Give up: the rule lifts and the run simply carries on. Nothing is lost. */
export function abandonChallenge(s: GameState) {
  s.challenge = null;
}

/** Progress toward the running challenge's goal, 0..1. */
export function challengeProgress(s: GameState): number {
  if (!s.challenge) return 0;
  const g = challengeDef(s.challenge).goal;
  if (g.kind === 'tier') return s.tiers[g.tier - 1].unlocked ? 1 : Math.min(0.99, highestUnlocked(s) / g.tier);
  if (g.kind === 'earn') return Math.min(1, s.runEarned / g.coins);
  return Math.min(1, prestigeGain(s) / Math.max(1, s.challengeTarget));
}

export function checkChallenge(s: GameState, now: number): GameEvent[] {
  const id = s.challenge;
  if (!id) return [];
  const g = challengeDef(id).goal;
  if (g.kind === 'fu' && s.challengeElapsedMs > g.minutes * 60_000) {
    s.challenge = null;
    return [{ type: 'challenge', id, result: 'failed' }];
  }
  if (challengeProgress(s) < 1) return [];
  s.challengesDone[id] = now;
  s.stats.challenges = Object.keys(s.challengesDone).length;
  s.challenge = null;
  return [{ type: 'challenge', id, result: 'done' }, ...checkAchievements(s, now)];
}

/* ---------------- red envelopes & daily ---------------- */

export type EventReward =
  | { kind: 'golden'; card: CardInstance }
  | { kind: 'frenzy'; seconds: number }
  | { kind: 'coins'; amount: number };

export function catchEvent(s: GameState, now: number, rng: Rng): EventReward | null {
  if (!s.event || now > s.event.until) return null;
  s.event = null;
  scheduleEvent(s, now, rng);
  s.stats.eventsCaught++;
  const income = totalIncome(s, now, false);
  let roll = income > 0 ? weightedIndex(rng, [45, 30, 25]) : 0;
  let reward: EventReward;
  if (roll === 1) {
    s.frenzyUntil = Math.max(s.frenzyUntil, now) + ECON.FRENZY_S * 1000;
    reward = { kind: 'frenzy', seconds: ECON.FRENZY_S };
  } else if (roll === 2) {
    const amount = Math.max(income * 120, Math.min(s.coins * 0.2, income * 900));
    earn(s, amount);
    reward = { kind: 'coins', amount };
  } else {
    roll = 0;
    const card = makeCard(s, highestUnlocked(s), 'golden', rng, ECON.GOLDEN_MIN_LEVEL);
    s.pending.push(card);
    reward = { kind: 'golden', card };
  }
  return reward;
}

export function scheduleEvent(s: GameState, now: number, rng: Rng) {
  const [lo, hi] = eventIntervalRange(s);
  s.eventNextAt = now + (lo + rng() * (hi - lo)) * 1000;
}

/** Only a later calendar day counts, so moving the device clock back and forth can't re-claim it. */
export function dailyAvailable(s: GameState, now: number): boolean {
  return dayKey(now) > s.dailyKey;
}

export function claimDaily(s: GameState, now: number, rng: Rng): CardInstance | null {
  if (!dailyAvailable(s, now)) return null;
  s.dailyKey = dayKey(now);
  s.stats.dailyClaims++;
  const card = makeCard(s, highestUnlocked(s), 'daily', rng, ECON.DAILY_MIN_LEVEL);
  s.pending.push(card);
  return card;
}

/* ---------------- time ---------------- */

/** Advance the simulation by dtMs. Large gaps should go through applyOffline instead. */
export function tick(s: GameState, dtMs: number, now: number, rng: Rng): GameEvent[] {
  const events: GameEvent[] = [];
  const dt = Math.min(Math.max(dtMs, 0), 60_000) / 1000;
  s.stats.timePlayedMs += dt * 1000;
  if (s.challenge) s.challengeElapsedMs += dt * 1000;
  // never moves backwards: a clock set back and forth can't earn the same offline hours twice
  s.lastSeen = Math.max(s.lastSeen, now);
  clampTimers(s, now);

  if (s.combo > 0 && now - s.lastRevealAt > ECON.COMBO_WINDOW_MS) s.combo = 0;

  if (s.event && now > s.event.until) {
    s.event = null;
    scheduleEvent(s, now, rng);
  } else if (!s.event && now >= s.eventNextAt && !inChallenge(s, 'noenvelopes')) {
    s.event = { id: now, until: now + ECON.EVENT_LIFETIME_S * 1000, x: randInt(rng, 8, 72), y: randInt(rng, 18, 62) };
  }

  // cats' wins are only "news" when they are worth a real chunk of income
  const notableAt = totalIncome(s, now, false) * FEED_MIN_SECONDS;
  for (let t = 1; t <= TIERS.length; t++) {
    const ts = s.tiers[t - 1];
    if (ts.cats <= 0) continue;
    const x = tierCardsPerSec(s, t, now) * dt + ts.acc;
    const k = Math.floor(x);
    ts.acc = x - k;
    if (k <= 0) continue;

    const probs = probsFor(s, t); // each card type has its own prize spread
    const hits = new Array<number>(probs.length).fill(0);
    if (k <= 40) {
      for (let i = 0; i < k; i++) hits[weightedIndex(rng, probs)]++;
    } else {
      for (let lvl = 1; lvl < probs.length; lvl++) hits[lvl] = poisson(rng, k * probs[lvl]);
    }
    let units = 0;
    for (let lvl = 1; lvl < probs.length; lvl++) units += hits[lvl] * PRIZE_MULTS[lvl];
    const unitValue = price(t) * prizeMult(s, t);
    const gross = units * unitValue;
    if (gross > 0) earn(s, gross);
    s.stats.catCards += k;
    s.stats.jackpots += hits[7];
    for (let lvl = 1; lvl < probs.length; lvl++) {
      if (hits[lvl] > 0) markFound(s, t, lvl, events);
    }
    for (let lvl = 6; lvl < probs.length; lvl++) {
      if (hits[lvl] > 0 && PRIZE_MULTS[lvl] * unitValue >= notableAt) {
        const amount = PRIZE_MULTS[lvl] * unitValue;
        pushFeed(s, t, lvl, amount, 'cat', now);
        events.push({ type: 'bigwin', tier: t, level: lvl, amount, by: 'cat' });
      }
    }
  }
  events.push(...checkChallenge(s, now));
  return events;
}

export interface OfflineReport {
  seconds: number;
  elapsed: number;
  earned: number;
}

/** Credit time spent away (expected value, capped). Returns null for short gaps. */
export function applyOffline(s: GameState, now: number, rng: Rng): OfflineReport | null {
  const elapsedMs = now - s.lastSeen;
  if (elapsedMs <= 0) {
    // the clock went backwards: credit nothing until real time catches up (the same hours can't be
    // earned twice), but timers set by the later clock must not hang on for hours
    clampTimers(s, now);
    return null;
  }
  if (elapsedMs < 60_000) {
    // a quick reload or app switch: just play the gap normally
    tick(s, elapsedMs, now, rng);
    return null;
  }
  if (s.challenge) s.challengeElapsedMs += elapsedMs; // a timed challenge keeps running while away
  const seconds = Math.min(elapsedMs / 1000, offlineCapSeconds(s));
  const income = totalIncome(s, now, false);
  const earned = income * seconds * offlineEfficiency(s);
  if (earned > 0) earn(s, earned);
  for (let t = 1; t <= TIERS.length; t++) {
    s.stats.catCards += Math.floor(tierCardsPerSec(s, t, now, false) * seconds * offlineEfficiency(s));
  }
  s.lastSeen = now;
  s.frenzyUntil = 0;
  s.combo = 0;
  s.event = null;
  scheduleEvent(s, now, rng);
  if (income <= 0) return null;
  return { seconds, elapsed: elapsedMs / 1000, earned };
}

/* ---------------- achievements ---------------- */

export function statValue(s: GameState, stat: (typeof ACHIEVEMENTS)[number]['stat']): number {
  switch (stat) {
    case 'catsOwned':
      return Math.max(s.stats.catsOwned, totalCats(s));
    case 'tiersUnlocked':
      return Math.max(s.stats.tiersUnlocked, unlockedCount(s));
    default:
      return s.stats[stat];
  }
}

export function checkAchievements(s: GameState, now: number): GameEvent[] {
  const events: GameEvent[] = [];
  for (const a of ACHIEVEMENTS) {
    if (s.achievements[a.id]) continue;
    if (statValue(s, a.stat) >= a.goal) {
      s.achievements[a.id] = now;
      events.push({ type: 'achievement', id: a.id });
    }
  }
  return events;
}

export function recordGift(s: GameState, kind: 'made' | 'opened', now: number): GameEvent[] {
  if (kind === 'made') s.stats.giftsMade++;
  else s.stats.giftsOpened++;
  return checkAchievements(s, now);
}
