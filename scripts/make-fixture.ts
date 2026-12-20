/**
 * Builds realistic save files for screenshots and e2e tests by playing the real logic
 * with the balance simulator's strategy: `vite-node scripts/make-fixture.ts <minutes> <out>`.
 */
import { writeFileSync } from 'node:fs';
import { takeFreeCard, buyCard, buyCats, buyUpgrade, revealCurrent, tick, unlockTier, canUnlockTier, prestige } from '../src/game/logic';
import { catCost, price, upgradeCost, upgradeMax } from '../src/game/economy';
import { TIERS, UPGRADES } from '../src/game/config';
import { seeded } from '../src/game/rng';
import { initialState } from '../src/game/state';
import { defaultSettings } from '../src/game/save';

const minutes = Number(process.argv[2] ?? 20);
const out = process.argv[3] ?? 'tests/fixtures/midgame.json';
const doPrestige = process.argv[4] === 'prestige';
const rng = seeded(7);
const start = Date.now() - minutes * 60_000;
const s = initialState(start);
let now = start;
for (let sec = 0; sec < minutes * 60; sec++) {
  now += 1000;
  tick(s, 1000, now, rng);
  if (sec % 4 === 0) {
    let t = 1;
    for (let i = 1; i <= TIERS.length; i++) if (s.tiers[i - 1].unlocked && s.coins >= price(i) * 3) t = i;
    if (buyCard(s, t, rng) || takeFreeCard(s, rng, now)) revealCurrent(s, now);
  }
  // simple spender: unlock, then cheapest of cats/upgrades
  for (let g = 0; g < 20; g++) {
    const next = s.tiers.findIndex((x) => !x.unlocked) + 1;
    if (next > 0 && canUnlockTier(s, next)) { unlockTier(s, next); continue; }
    let best: (() => void) | null = null;
    let bestCost = Infinity;
    s.tiers.forEach((ts, i) => {
      if (!ts.unlocked) return;
      const c = catCost(i + 1, ts.cats, 1);
      if (c < bestCost) { bestCost = c; best = () => buyCats(s, i + 1, 1); }
    });
    for (const u of UPGRADES) {
      if (s.upgrades[u.id] >= upgradeMax(s, u.id)) continue;
      const c = upgradeCost(u.id, s.upgrades[u.id], s) * 1.5;
      if (c < bestCost) { bestCost = c; best = () => buyUpgrade(s, u.id); }
    }
    if (!best || bestCost > s.coins - price(1) * 2) break;
    (best as () => void)();
  }
}
if (doPrestige) prestige(s, now);
s.lastSeen = Date.now();
s.hints.firstReveal = true;
s.eventNextAt = Date.now() + 10 * 60_000;
s.dailyKey = '';
writeFileSync(out, JSON.stringify({ v: 1, savedAt: Date.now(), game: s, settings: defaultSettings(), gifts: { made: [], received: [] } }));
console.log(`wrote ${out}: coins ${Math.round(s.coins)}, tiers ${s.tiers.filter((x) => x.unlocked).length}, cats ${s.tiers.reduce((a, x) => a + x.cats, 0)}, ach ${Object.keys(s.achievements).length}`);
