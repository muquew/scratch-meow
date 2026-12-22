/** Leaving the game open and untouched doesn't get around the cap on earnings while away. */
import { beforeEach, describe, expect, it } from 'vitest';
import { AWAY_AFTER_MS, noteUserInput, useStore } from '../src/game/store';
import { offlineCapSeconds, totalIncome } from '../src/game/economy';
import midgame from './fixtures/midgame.json';
import { normalizeSave } from '../src/game/save';

describe('an open game nobody touches counts as away', () => {
  beforeEach(() => {
    const t0 = Date.now();
    const save = normalizeSave(JSON.parse(JSON.stringify(midgame)), t0);
    save.game.lastSeen = t0;
    useStore.setState((s) => ({ ...s, game: save.game, ui: { ...s.ui, modal: null } }));
    noteUserInput(t0);
    useStore.getState().tick(t0);
  });

  it('earns live while played, stops after a while untouched, and is credited (capped) on return', () => {
    const st = useStore.getState();
    const t0 = Date.now();
    const income = totalIncome(st.game, t0, false);
    expect(income).toBeGreaterThan(0);
    // 10 hours open on screen, ticking every second, nobody touching it
    let t = t0;
    const coins0 = useStore.getState().game.coins;
    for (let i = 0; i < 10 * 3600; i++) {
      t += 1000;
      useStore.getState().tick(t);
    }
    const live = useStore.getState().game.coins - coins0;
    // only the first minutes (before it counts as away) were earned live
    expect(live).toBeLessThan(income * (AWAY_AFTER_MS / 1000) * 1.6);
    // the player is back: the rest is credited like time away — capped
    noteUserInput(t);
    useStore.getState().tick(t + 200);
    const total = useStore.getState().game.coins - coins0;
    const cap = offlineCapSeconds(useStore.getState().game);
    expect(total).toBeLessThan(income * (AWAY_AFTER_MS / 1000 + cap) * 1.6);
    expect(total).toBeGreaterThan(live);
    const ui = useStore.getState().ui;
    expect([ui.modal, ...ui.queue].some((m) => m?.kind === 'offline')).toBe(true);
  });

  it('a player who keeps touching it earns live all along', () => {
    const t0 = Date.now();
    const income = totalIncome(useStore.getState().game, t0, false);
    const coins0 = useStore.getState().game.coins;
    let t = t0;
    for (let i = 0; i < 20 * 60; i++) {
      t += 1000;
      if (i % 60 === 0) noteUserInput(t);
      useStore.getState().tick(t);
    }
    expect(useStore.getState().game.coins - coins0).toBeGreaterThan(income * 20 * 60 * 0.9);
  });
});
