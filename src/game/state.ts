import { TIERS, UPGRADES, type ChallengeId, type StatKey, type TalentId, type UpgradeId } from './config';
import type { Layout } from './layouts';

export type CardKind = 'normal' | 'golden' | 'daily' | 'free';

export interface CardInstance {
  uid: string;
  tier: number;
  kind: CardKind;
  /** prize level 0..7 */
  level: number;
  /** printed units this face pays (multiple of the card price) */
  units: number;
  /** coins per printed unit: the card price (older saves: price × the bonus at purchase time) */
  unit: number;
  /** true: printed amounts are plain and the bonus applies at payout */
  printed?: boolean;
  /** price paid (0 for free cards) */
  paid: number;
  layout: Layout;
  revealed: boolean;
  /** set on reveal */
  payout?: number;
}

export interface TierState {
  unlocked: boolean;
  cats: number;
  /** fractional cards carried between ticks */
  acc: number;
  /** bitmask of prize levels ever won on this tier (permanent) */
  found: number;
}

export interface FeedItem {
  id: number;
  at: number;
  tier: number;
  level: number;
  amount: number;
  by: 'cat' | 'hand';
}

export interface ActiveEvent {
  id: number;
  until: number;
  /** position in % of the play area */
  x: number;
  y: number;
}

export type Stats = Record<StatKey, number> & {
  handBought: number;
  timePlayedMs: number;
  biggestWin: number;
  totalFuEarned: number;
};

export interface GameState {
  v: number;
  coins: number;
  /** gross prize coins earned this run (drives 福) */
  runEarned: number;
  fu: number;
  fuTotal: number;
  prestiges: number;
  tiers: TierState[];
  upgrades: Record<UpgradeId, number>;
  talents: Partial<Record<TalentId, true>>;
  /** achievement id -> unlock timestamp */
  achievements: Record<string, number>;
  stats: Stats;
  manualTier: number;
  current: CardInstance | null;
  pending: CardInstance[];
  combo: number;
  lastRevealAt: number;
  frenzyUntil: number;
  eventNextAt: number;
  event: ActiveEvent | null;
  dailyKey: string;
  feed: FeedItem[];
  feedSeq: number;
  lastSeen: number;
  runStartedAt: number;
  createdAt: number;
  /** tutorial steps already shown */
  hints: Record<string, true>;
  /** the challenge this run is playing (null = a normal run) */
  challenge: ChallengeId | null;
  challengeStartedAt: number;
  /** time spent in the current challenge (ticks plus time away): a clock set back can't add time */
  challengeElapsedMs: number;
  /** for 闪电转运: the 福 this run must be worth */
  challengeTarget: number;
  /** challenge id -> completion timestamp (permanent) */
  challengesDone: Partial<Record<ChallengeId, number>>;
}

export const SAVE_VERSION = 1;

/** Ceiling for coin totals: far beyond any real run, and still a finite number that a save can hold
 *  (JSON has no Infinity: an infinite total would be written as null and wipe the progress). */
export const MAX_AMOUNT = 1e300;

export function emptyStats(): Stats {
  return {
    handCards: 0, catCards: 0, catsOwned: 0, lifetimeEarned: 0, bestMult: 0, tiersUnlocked: 1,
    prestiges: 0, goldenCards: 0, giftsMade: 0, giftsOpened: 0, collectionsDone: 0, bestCombo: 0,
    eventsCaught: 0, jackpots: 0, dailyClaims: 0, challenges: 0,
    handBought: 0, timePlayedMs: 0, biggestWin: 0, totalFuEarned: 0,
  };
}

export function emptyUpgrades(): Record<UpgradeId, number> {
  return Object.fromEntries(UPGRADES.map((u) => [u.id, 0])) as Record<UpgradeId, number>;
}

export function initialState(now: number): GameState {
  return {
    v: SAVE_VERSION,
    coins: 50,
    runEarned: 0,
    fu: 0,
    fuTotal: 0,
    prestiges: 0,
    tiers: TIERS.map((_, i) => ({ unlocked: i === 0, cats: 0, acc: 0, found: 0 })),
    upgrades: emptyUpgrades(),
    talents: {},
    achievements: {},
    stats: emptyStats(),
    manualTier: 1,
    current: null,
    pending: [],
    combo: 0,
    lastRevealAt: 0,
    frenzyUntil: 0,
    eventNextAt: now + 45_000, // the first red envelope comes early so players meet the mechanic
    event: null,
    dailyKey: '',
    feed: [],
    feedSeq: 0,
    lastSeen: now,
    runStartedAt: now,
    createdAt: now,
    hints: {},
    challenge: null,
    challengeStartedAt: 0,
    challengeElapsedMs: 0,
    challengeTarget: 0,
    challengesDone: {},
  };
}
