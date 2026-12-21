/** Regression tests for the bug-hunt round (code review, game playtest, performance review). */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// a minimal localStorage for the modules that keep small things in it (pick memory, stroke memory)
class MemoryStorage {
  private m = new Map<string, string>();
  getItem(k: string) {
    return this.m.has(k) ? this.m.get(k)! : null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  clear() {
    this.m.clear();
  }
}
(globalThis as unknown as { localStorage: MemoryStorage }).localStorage = new MemoryStorage();

import { UPGRADES } from '../src/game/config';
import { catCost, maxAffordableCats, prizeMult, upgradeCost } from '../src/game/economy';
import { formatNumber } from '../src/game/format';
import * as L from '../src/game/logic';
import { seeded } from '../src/game/rng';
import { exportCode, importCode, normalizeSave, parseSave, serialize } from '../src/game/save';
import { initialState, MAX_AMOUNT } from '../src/game/state';
import { useStore } from '../src/game/store';
import { loadPick, savePick } from '../src/gift/GiftCard';
import { forgetStrokes, loadStrokes, saveStrokes } from '../src/engine/strokeMemory';
import { generateLayout } from '../src/game/layouts';

const T0 = 1_700_000_000_000;

describe('numbers never run off to infinity', () => {
  it('buying "max" cats with an endless amount of coins ends, with a bounded count', () => {
    const t0 = performance.now();
    for (const coins of [Infinity, Number.MAX_VALUE, 1e300, NaN]) {
      const n = maxAffordableCats(1, 0, coins);
      expect(Number.isFinite(n)).toBe(true);
      expect(n).toBeGreaterThanOrEqual(0);
      if (n > 0) expect(catCost(1, 0, n)).toBeLessThanOrEqual(Math.min(coins, Number.MAX_VALUE));
    }
    expect(performance.now() - t0).toBeLessThan(500);
  });

  it('a save with an absurd 镀金/猫粮 level is capped where prices are still finite', () => {
    const s = normalizeSave({ game: { upgrades: { gild: 1e6, catfood: 1e6 } } }, T0);
    for (const id of ['gild', 'catfood'] as const) {
      expect(Number.isFinite(upgradeCost(id, s.game.upgrades[id]))).toBe(true);
      expect(s.game.upgrades[id]).toBeGreaterThan(100); // a real late game is still possible
    }
    expect(Number.isFinite(prizeMult(s.game, 1))).toBe(true);
  });

  it('coin totals stop at a finite ceiling, so a save never writes Infinity (null) and wipes them', () => {
    const s = initialState(T0);
    s.upgrades.gild = UPGRADES.find((u) => u.id === 'gild')!.max === Infinity ? 170 : 0;
    s.coins = MAX_AMOUNT;
    s.current = L.makeCard(s, 1, 'daily', seeded(3), 7);
    L.revealCurrent(s, T0);
    expect(Number.isFinite(s.coins)).toBe(true);
    const back = parseSave(serialize({ v: 1, savedAt: T0, game: s, settings: normalizeSave(null, T0).settings, gifts: { made: [], received: [], mine: [] } }), T0);
    expect(back.game.coins).toBe(s.coins);
  });

  it('NaN is shown as 0, not as -∞', () => {
    expect(formatNumber(NaN)).toBe('0');
    expect(formatNumber(Infinity)).toBe('∞');
  });
});

describe('saves', () => {
  it('valid JSON that is not a save is treated as broken (backed up), not silently replaced', () => {
    for (const text of ['[]', '{}', '"hello"', '42', '{"game":1}', 'null']) {
      expect(() => parseSave(text, T0)).toThrow();
    }
    expect(() => parseSave(serialize(normalizeSave(null, T0)), T0)).not.toThrow();
  });

  it('a save code broken across lines or with spaces in it still imports', () => {
    const code = exportCode(normalizeSave({ game: { coins: 4242 } }, T0));
    const wrapped = code.replace(/(.{40})/g, '$1\n ') + '\n';
    expect(importCode(wrapped, T0)?.game.coins).toBe(4242);
  });

  it('a card whose face is another card type is dropped (it could not be scored)', () => {
    const s = initialState(T0);
    const card = L.buyCard(s, 1, seeded(1))!;
    const wrong = { ...card, uid: 'w', layout: generateLayout('bingo', 0, seeded(2)) };
    const right = { ...card, uid: 'r' };
    const out = normalizeSave({ game: { current: wrong, pending: [right, wrong] } }, T0);
    expect(out.game.current).toBeNull();
    expect(out.game.pending.map((c) => c.uid)).toEqual(['r']);
  });
});

describe('the device clock', () => {
  it('timers made under a later clock are pulled back when the clock is set back', () => {
    const s = initialState(T0);
    const hour = 3600_000;
    s.frenzyUntil = T0 + hour;
    s.eventNextAt = T0 + 24 * hour;
    s.lastRevealAt = T0 + hour;
    s.combo = 3;
    L.tick(s, 200, T0, seeded(1));
    expect(s.frenzyUntil - T0).toBeLessThanOrEqual(30_000);
    expect(s.eventNextAt - T0).toBeLessThanOrEqual(200_000);
    expect(s.lastRevealAt).toBeLessThanOrEqual(T0);
  });

  it('coming back to a clock set back still clamps the timers (and credits nothing twice)', () => {
    const s = initialState(T0);
    s.lastSeen = T0 + 2 * 3600_000;
    s.eventNextAt = T0 + 30 * 3600_000;
    const coins = s.coins;
    expect(L.applyOffline(s, T0, seeded(1))).toBeNull();
    expect(s.coins).toBe(coins);
    expect(s.eventNextAt - T0).toBeLessThanOrEqual(200_000);
  });

  it('the display clock is the real one: it keeps moving after the clock is set back', () => {
    const st = useStore.getState();
    st.load(normalizeSave(null, T0), T0);
    st.tick(T0 + 1000);
    expect(useStore.getState().ui.now).toBe(T0 + 1000);
    st.tick(T0 - 3600_000); // set back an hour
    expect(useStore.getState().ui.now).toBe(T0 - 3600_000);
    expect(useStore.getState().game.lastSeen).toBe(T0 + 1000); // the game's own clock never runs back
  });
});

describe('store: dialogs and news', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const fresh = () => {
    const st = useStore.getState();
    st.load(normalizeSave(null, Date.now()), Date.now());
    st.replaceAll(normalizeSave(null, Date.now()));
    return useStore.getState();
  };

  it('a big-win dialog never lands on the next card being scratched', () => {
    const st = fresh();
    useStore.setState((s) => {
      s.game.coins = 1e9;
      s.game.current = L.makeCard(s.game, 1, 'daily', seeded(5), 6);
    });
    st.reveal();
    st.buyCard(1); // straight on to the next card
    vi.advanceTimersByTime(1000);
    expect(useStore.getState().ui.modal).toBeNull();
  });

  it('a big-win dialog still shows when the player stays on the card', () => {
    const st = fresh();
    useStore.setState((s) => {
      s.game.current = L.makeCard(s.game, 1, 'daily', seeded(5), 6);
    });
    st.reveal();
    vi.advanceTimersByTime(1000);
    expect(useStore.getState().ui.modal?.kind).toBe('bigwin');
  });

  it('on 送卡 only the tutorial waits; a red envelope reward still shows there', () => {
    const st = fresh();
    st.setTab('gift');
    st.openModal({ kind: 'tutorial' });
    expect(useStore.getState().ui.modal).toBeNull();
    st.openModal({ kind: 'reward', reward: { kind: 'coins', amount: 5 } });
    expect(useStore.getState().ui.modal?.kind).toBe('reward');
    st.closeModal();
    expect(useStore.getState().ui.modal).toBeNull(); // the tutorial keeps waiting on 送卡
    st.setTab('scratch');
    expect(useStore.getState().ui.modal?.kind).toBe('tutorial');
  });

  it('news comes one at a time, and news about the old run is dropped on 转运', () => {
    const st = fresh();
    for (let i = 0; i < 4; i++) st.toast({ icon: 'x', title: `n${i}`, tone: 'info' });
    expect(useStore.getState().ui.toasts.map((t) => t.title)).toEqual(['n0']);
    vi.advanceTimersByTime(3100);
    expect(useStore.getState().ui.toasts.map((t) => t.title)).toEqual(['n1']);
    useStore.setState((s) => {
      s.game.runEarned = 1e30;
    });
    expect(st.prestige()).toBeGreaterThan(0);
    vi.advanceTimersByTime(10_000);
    const seen = useStore.getState().ui.toasts.map((t) => t.title);
    expect(seen.some((t) => /^n[23]$/.test(t))).toBe(false);
  });

  it('the first-upgrade tip waits until the upgrade it names (肉垫按摩) is affordable', () => {
    const st = fresh();
    useStore.setState((s) => {
      s.game.hints.firstReveal = true;
      s.game.hints.nudgeCat = true;
      s.game.hints.nudgeUnlock = true;
      s.game.coins = upgradeCost('blade', 0); // 金刚刮片 only
    });
    st.tick(Date.now() + 200);
    expect(useStore.getState().game.hints.nudgeUpgrade).toBeUndefined();
    useStore.setState((s) => {
      s.game.coins = upgradeCost('paw', 0);
    });
    st.tick(Date.now() + 400);
    expect(useStore.getState().game.hints.nudgeUpgrade).toBe(true);
  });
});

describe('small memories', () => {
  it('a 三选一 choice is forgotten oldest-first, not in numeric order of its key', () => {
    localStorage.clear();
    const codes = Array.from({ length: 101 }, (_, i) => `card-${i}`);
    codes.forEach((c, i) => savePick(c, i % 3));
    expect(loadPick(codes[0])).toBeUndefined(); // the oldest went
    expect(loadPick(codes[100])).toBe(100 % 3); // the newest stayed
    expect(loadPick(codes[1])).toBe(1); // everything else stayed
  });

  it('a 三选一 choice saved by the older key format is still found', () => {
    localStorage.clear();
    // the older format: the bare number of the link's seed
    let h = 2166136261;
    for (const ch of 'old-card') h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    localStorage.setItem('guaguamiao.giftPicks', JSON.stringify({ [String(h >>> 0)]: 2 }));
    expect(loadPick('old-card')).toBe(2);
  });

  it('a half-scratched card keeps its strokes until it is finished', () => {
    localStorage.clear();
    const segs = [0.1, 0.2, 0.3, 0.4, 0.05, 0.5, 0.5, 0.9, 0.9, 0.08];
    saveStrokes('uid-1', segs);
    const back = loadStrokes('uid-1')!;
    expect(back).toHaveLength(10);
    back.forEach((v, i) => expect(v).toBeCloseTo(segs[i], 3));
    expect(JSON.parse(localStorage.getItem('guaguamiao.strokes')!)[0].k).toBe('uid-1');
    forgetStrokes('uid-1');
    expect(loadStrokes('uid-1')).toBeNull();
  });
});

describe('the 404 page', () => {
  /** Runs public/404.html's script for a path and returns where it sends the browser. */
  function redirectFor(pathname: string): string {
    const html = readFileSync(new URL('../public/404.html', import.meta.url), 'utf8');
    const script = html.match(/<script>([\s\S]*?)<\/script>/)![1];
    let to = '';
    const location = { pathname, replace: (u: string) => (to = u) };
    new Function('location', script)(location);
    return to;
  }

  it('repairs a gift link whose "#" became "%23", on a project site and at a domain root', () => {
    expect(redirectFor('/scratch-meow/%23/g/ABC123')).toBe('/scratch-meow/#/g/ABC123');
    expect(redirectFor('/%23/g/ABC123')).toBe('/#/g/ABC123');
  });

  /** Follows the 404 page's redirects (each missing page shows it again) until a page that exists. */
  function follow(pathname: string, exists: Set<string>): string {
    let p = pathname;
    for (let hops = 0; hops < 4; hops++) {
      if (exists.has(p)) return p;
      p = redirectFor(p);
    }
    throw new Error(`redirect loop from ${pathname}`);
  }

  it('never bounces forever: unknown addresses end at the game, at a domain root or in a project folder', () => {
    const root = new Set(['/']);
    for (const p of ['/foo/', '/foo', '/a/b/c', '/foo/bar']) expect(follow(p, root)).toBe('/');
    const project = new Set(['/scratch-meow/']);
    for (const p of ['/scratch-meow/nope', '/scratch-meow/a/b/', '/scratch-meow/index.htm']) expect(follow(p, project)).toBe('/scratch-meow/');
  });
});
