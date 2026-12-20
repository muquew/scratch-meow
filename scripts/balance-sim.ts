/**
 * Balance simulator. Override constants with ECON='{"PRESTIGE_DIVISOR":1e9}' to experiment.
 * Plays the real game logic (same actions, same RNG paths) with a
 * reasonable greedy player and prints the pacing: when each tier unlocks, income over
 * time, and when prestiges happen across several runs.
 *
 *   npm run balance            # active player, 3 runs
 *   npm run balance -- idle    # mostly idle player
 *   npm run balance -- challenge   # how long each challenge takes after the 1st and 2nd 转运
 */
import { CHALLENGES, ECON, TALENTS, TIERS, UPGRADES, type ChallengeId, type TalentId, type UpgradeId } from '../src/game/config';
import {
  catCost, comboMult, evFor, expectedMult, manualMult, price, prizeMult, totalIncome, unlockCost,
  upgradeCost, upgradeMax,
} from '../src/game/economy';
import {
  buyCard, buyCats, buyTalent, buyUpgrade, canBuyTalent, canBuyUpgrade, catchEvent, prestige, prestigeGain, revealCurrent,
  startChallenge, tick, unlockTier, canUnlockTier,
} from '../src/game/logic';
import { seeded } from '../src/game/rng';
import { initialState, type GameState } from '../src/game/state';
import { formatNumber } from '../src/game/format';

if (process.env.ECON) Object.assign(ECON, JSON.parse(process.env.ECON));
const mode = process.argv[2] ?? 'active';
const ACTIVE = mode !== 'idle';
const CHALLENGE_MODE = mode === 'challenge';
const RUNS = Number(process.argv[3] ?? 4);
const RUN_LIMIT_S = Number(process.argv[4] ?? 3 * 3600);
const rng = seeded(Number(process.env.SEED ?? 42));
const fmt = (n: number) => formatNumber(n, 'cn');
const mmss = (s: number) => `${Math.floor(s / 60)}m${String(Math.floor(s % 60)).padStart(2, '0')}s`;

/** seconds a hand-scratched card takes end to end (scratch + reveal + rebuy) */
function cardSeconds(s: GameState) {
  // a person won't scratch non-stop: assume ~60% of the time is spent scratching
  return (3.6 * 0.9 ** s.upgrades.blade) / 0.6;
}

function bestManualTier(s: GameState): number {
  let best = 1;
  for (let t = 1; t <= TIERS.length; t++) {
    if (s.tiers[t - 1].unlocked && s.coins >= price(t) * 3) best = t;
  }
  return best;
}

function manualIncome(s: GameState, now: number): number {
  if (!ACTIVE) return 0;
  const t = bestManualTier(s);
  const ev = evFor(s) * prizeMult(s, t) * manualMult(s) * comboMult(6);
  // 猫咪助威: an active player keeps the cats' boost going the whole time
  const cheer = totalIncome(s, now, false) * ECON.CHEER_BOOST * (s.talents.handofgold ? 3 : 1);
  return ((ev - 1) * price(t)) / cardSeconds(s) + cheer;
}

function income(s: GameState, now: number) {
  return totalIncome(s, now, false) + manualIncome(s, now);
}

type Option = { label: string; cost: number; apply: (x: GameState) => unknown };

function options(s: GameState): Option[] {
  const out: Option[] = [];
  for (let t = 1; t <= TIERS.length; t++) {
    const ts = s.tiers[t - 1];
    if (ts.unlocked) {
      if (s.challenge !== 'nocats') out.push({ label: `buycat:${t}`, cost: catCost(t, ts.cats, 1), apply: (x) => buyCats(x, t, 1) });
    } else if (t >= 2 && s.tiers[t - 2].unlocked && s.challenge !== 'onetier') {
      const cost = unlockCost(t) + catCost(t, 0, 1);
      out.push({
        label: `unlock${t}`,
        cost,
        apply: (x) => {
          x.coins += 1e300; // evaluate as if affordable
          unlockTier(x, t);
          buyCats(x, t, 1);
          if (x.challenge === 'nocats') x.manualTier = t; // value the new tier through hand scratching
          x.coins -= 1e300;
        },
      });
    }
  }
  for (const u of UPGRADES) {
    if (u.id === 'radar' || u.id === 'pillow') continue;
    if (s.upgrades[u.id] >= upgradeMax(s, u.id)) continue;
    if (s.challenge === 'noupgrades' || (u.id === 'luck' && s.challenge === 'noluck')) continue;
    out.push({ label: u.id, cost: upgradeCost(u.id, s.upgrades[u.id], s), apply: (x) => { x.upgrades[u.id as UpgradeId]++; } });
  }
  return out;
}

function clone(s: GameState): GameState {
  return structuredClone(s);
}

function decide(s: GameState, now: number): Option | null {
  const base = income(s, now);
  let best: Option | null = null;
  let bestScore = -Infinity;
  for (const o of options(s)) {
    const c = clone(s);
    c.coins = Infinity;
    o.apply(c);
    c.coins = s.coins;
    const gain = income(c, now) - base;
    if (gain <= 0) continue;
    // payback time including the wait to afford it
    const wait = Math.max(0, o.cost - s.coins) / Math.max(base, 1e-9);
    const score = -(o.cost / gain + wait);
    if (score > bestScore) {
      bestScore = score;
      best = o;
    }
  }
  return best;
}

function runOnce(s: GameState, runIdx: number, startNow: number) {
  let now = startNow;
  const log: string[] = [];
  const unlockedAt: Record<number, number> = {};
  let manualTimer = 0;
  const checkpoints = new Set([60, 300, 600, 1200, 1800, 2700, 3600, 5400, 7200, 10800]);
  let prestigeAt = -1;

  for (let sec = 1; sec <= RUN_LIMIT_S; sec++) {
    now += 1000;
    tick(s, 1000, now, rng);
    // catch envelopes (active players catch all; idle ones half)
    if (s.event && (ACTIVE || rng() < 0.3)) {
      const r = catchEvent(s, now, rng);
      if (r?.kind === 'golden' && ACTIVE) {
        s.current = null;
        s.current = s.pending.pop() ?? null;
        revealCurrent(s, now);
      }
    }
    // hand scratching
    if (ACTIVE || sec < 300) {
      manualTimer += 1;
      while (manualTimer >= cardSeconds(s)) {
        manualTimer -= cardSeconds(s);
        const t = bestManualTier(s);
        if (s.coins < price(t)) break;
        if (s.current && !s.current.revealed) revealCurrent(s, now);
        buyCard(s, t, rng);
        revealCurrent(s, now);
      }
    }
    // spend
    for (let guard = 0; guard < 50; guard++) {
      const o = decide(s, now);
      if (!o || o.cost > s.coins) break;
      if (o.label.startsWith('unlock')) {
        const t = Number(o.label.slice(6));
        if (!canUnlockTier(s, t)) break;
        unlockTier(s, t);
        buyCats(s, t, 1);
        unlockedAt[t] = sec;
        s.manualTier = t;
      } else if (o.label.startsWith("buycat:")) buyCats(s, Number(o.label.slice(7)), 1);
      else buyUpgrade(s, o.label as UpgradeId);
    }
    if (checkpoints.has(sec)) {
      log.push(
        `  ${mmss(sec).padStart(8)}  coins ${fmt(s.coins).padStart(9)}  cats/s ${fmt(totalIncome(s, now, false)).padStart(9)}` +
          `  hand/s ${fmt(manualIncome(s, now)).padStart(8)}  cats ${String(s.tiers.reduce((a, x) => a + x.cats, 0)).padStart(4)}` +
          `  tiers ${s.tiers.filter((x) => x.unlocked).length}  福+${prestigeGain(s)}  upg ${JSON.stringify(s.upgrades)}`,
      );
    }
    const g = prestigeGain(s);
    const wantPrestige = runIdx === 0 ? g >= 6 : g >= Math.max(3, s.fuTotal) || (sec > 5400 && g >= s.fuTotal * 0.3);
    if (prestigeAt < 0 && wantPrestige && sec >= 300) {
      prestigeAt = sec;
      break;
    }
  }
  return { now, log, unlockedAt, prestigeAt };
}

/** Play one challenge from a fresh state copy; returns seconds to finish it, or null. */
function challengeRun(base: GameState, id: ChallengeId, startNow: number): number | null {
  const s = clone(base);
  let now = startNow;
  startChallenge(s, id, now);
  let manualTimer = 0;
  for (let sec = 1; sec <= 3 * 3600; sec++) {
    now += 1000;
    tick(s, 1000, now, rng);
    if (s.challengesDone[id]) return sec;
    if (!s.challenge) return null; // ran out of time
    if (s.event) {
      const r = catchEvent(s, now, rng);
      if (r?.kind === 'golden') {
        s.current = s.pending.pop() ?? null;
        revealCurrent(s, now);
      }
    }
    manualTimer += 1;
    while (manualTimer >= cardSeconds(s)) {
      manualTimer -= cardSeconds(s);
      const t = bestManualTier(s);
      if (s.coins < price(t)) break;
      buyCard(s, t, rng);
      revealCurrent(s, now);
    }
    for (let guard = 0; guard < 50; guard++) {
      const o = decide(s, now);
      if (!o || o.cost > s.coins) break;
      if (o.label.startsWith('unlock')) {
        const t = Number(o.label.slice(6));
        if (!canUnlockTier(s, t)) break;
        unlockTier(s, t);
        buyCats(s, t, 1);
        s.manualTier = t;
      } else if (o.label.startsWith('buycat:')) buyCats(s, Number(o.label.slice(7)), 1);
      else if (canBuyUpgrade(s, o.label as UpgradeId)) buyUpgrade(s, o.label as UpgradeId);
      else break;
    }
  }
  return null;
}

const TALENT_ORDER: TalentId[] = [
  'starter', 'school1', 'tier9', 'autonext', 'rain', 'keeper', 'lucky', 'veterans', 'dream', 'goldmaster',
  'tier10', 'handofgold', 'school2', 'tier11', 'fortune', 'tier12',
];

let s = initialState(0);
let now = 0;
console.log(`mode=${mode}  EV@luck0=${expectedMult(0).toFixed(3)}  manual EV=${(expectedMult(0) * ECON.MANUAL_BASE).toFixed(2)}`);
for (let r = 0; r < RUNS; r++) {
  const res = runOnce(s, r, now);
  now = res.now;
  console.log(`\nRUN ${r + 1}  (福 total ${s.fuTotal}, talents ${Object.keys(s.talents).join(',') || '-'})`);
  console.log(res.log.join('\n'));
  console.log(
    '  unlocks: ' + Object.entries(res.unlockedAt).map(([t, sec]) => `T${t}@${mmss(sec)}`).join('  '),
  );
  const gain = prestigeGain(s);
  console.log(`  prestige at ${res.prestigeAt > 0 ? mmss(res.prestigeAt) : 'never (limit)'}  gain 福 ${gain}  runEarned ${fmt(s.runEarned)}`);
  if (gain < 1) break;
  prestige(s, now);
  for (const id of TALENT_ORDER) if (canBuyTalent(s, id)) buyTalent(s, id);
  if (CHALLENGE_MODE && r < 2) {
    console.log(`\n  challenges after 转运 ${r + 1} (福 total ${s.fuTotal}):`);
    for (const c of CHALLENGES) {
      const t = challengeRun(s, c.id, now);
      console.log(`    ${c.name.padEnd(6)} ${t === null ? 'not done in 3h' : mmss(t)}`);
    }
  }
}
void TALENTS;
