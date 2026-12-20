/** Regression tests for issues found in the independent review. */
import { describe, expect, it } from 'vitest';
import { normalizeSave } from '../src/game/save';
import { initialState } from '../src/game/state';
import * as L from '../src/game/logic';
import { seeded } from '../src/game/rng';
import { prizeMult, totalIncome } from '../src/game/economy';
import { useStore } from '../src/game/store';
import { encodeGift } from '../src/gift/codec';
import { TIERS } from '../src/game/config';
import { generateLayout } from '../src/game/layouts';

const T0 = 1_700_000_000_000;
const DAY = 24 * 3600_000;

describe('malformed saves never reach the UI', () => {
  const card = () => {
    const s = initialState(T0);
    return L.buyCard(s, 1, seeded(1))!;
  };

  it('a card of every play style survives a save and reload; a damaged one is dropped', () => {
    for (const def of TIERS) {
      const layout = generateLayout(def.mechanic, 3, seeded(def.id));
      const good = { ...card(), uid: `t${def.id}`, tier: def.id, layout };
      const s = normalizeSave({ game: { current: good, pending: [{ ...good, uid: 'bad', layout: { ...layout, kind: def.mechanic === 'words' ? 'bingo' : 'words' } }] } }, T0);
      expect(s.game.current?.layout).toEqual(layout);
      expect(s.game.pending).toEqual([]);
    }
  });

  it('drops cards and feed entries with impossible tiers or broken faces', () => {
    const good = card();
    const raw = {
      game: {
        feed: [{ id: 1, at: T0, tier: 13, level: 6, amount: 5, by: 'cat' }, { id: 2, at: T0, tier: 2, level: 6, amount: 5, by: 'cat' }],
        pending: [{ ...good, uid: 'a', tier: 13 }, { ...good, uid: 'b', layout: { kind: 'numbers' } }, { ...good, uid: 'c' }],
        current: { ...good, layout: { kind: 'match3', cells: [1, 2, 3] } },
        stats: { handCards: 'many', lifetimeEarned: 5, catCards: -3 },
        talents: { starter: true, hacked: true },
        achievements: { handCards_1: T0, nope: 1 },
        upgrades: { blade: 999, luck: 99 },
        fu: -4,
      },
      settings: { numberFormat: 'roman', buyMode: 7, sound: 'yes' },
      gifts: { made: [{ code: 'x', payload: { v: 1, t: 'nope' } }, null], received: [{ code: 'abc', payload: { v: 1, t: 'love', h: '嗨' } }, { code: 'abc', payload: { v: 1, t: 'love', h: '嗨' } }] },
    };
    const s = normalizeSave(raw, T0);
    expect(s.game.feed.map((f) => f.id)).toEqual([2]);
    expect(s.game.pending.map((c) => c.uid)).toEqual(['c']);
    expect(s.game.current).toBeNull();
    expect(s.game.stats.handCards).toBe(0);
    expect(s.game.stats.lifetimeEarned).toBe(5);
    expect(s.game.stats.catCards).toBe(0);
    expect(s.game.talents).toEqual({ starter: true });
    expect(s.game.achievements).toEqual({ handCards_1: T0 });
    expect(s.game.upgrades.blade).toBe(6);
    expect(s.game.upgrades.luck).toBe(20);
    expect(s.game.fu).toBe(0);
    expect(s.settings.numberFormat).toBe('cn');
    expect(s.settings.buyMode).toBe(1);
    expect(s.settings.sound).toBe(true);
    expect(s.gifts.made).toEqual([]);
    expect(s.gifts.received).toHaveLength(1); // duplicates collapse to one id
  });
});

describe('device clock tricks', () => {
  it('the daily bag cannot be re-claimed by moving the date back and forth', () => {
    const s = initialState(T0);
    const rng = seeded(2);
    expect(L.claimDaily(s, T0 + DAY, rng)).not.toBeNull();
    expect(L.claimDaily(s, T0, rng)).toBeNull(); // back
    expect(L.claimDaily(s, T0 + DAY, rng)).toBeNull(); // forward again, same day
    expect(L.claimDaily(s, T0 + 2 * DAY, rng)).not.toBeNull(); // a genuinely new day
  });

  it('offline time cannot be earned twice by moving the clock back and forth', () => {
    const s = initialState(T0);
    s.tiers[0].cats = 20;
    const rng = seeded(3);
    const r1 = L.applyOffline(s, T0 + 3 * 3600_000, rng)!;
    expect(r1.earned).toBeGreaterThan(0);
    // clock set back: nothing, and the high-water mark stays
    expect(L.applyOffline(s, T0, rng)).toBeNull();
    L.tick(s, 100, T0 + 100, rng);
    expect(s.lastSeen).toBe(T0 + 3 * 3600_000);
    // forward to the same moment again: nothing new to credit
    const coins = s.coins;
    expect(L.applyOffline(s, T0 + 3 * 3600_000, rng)).toBeNull();
    expect(s.coins).toBe(coins);
  });

  it('short gaps (quick reloads) are played normally instead of being lost', () => {
    const s = initialState(T0);
    s.tiers[0].cats = 50;
    const before = s.stats.catCards;
    expect(L.applyOffline(s, T0 + 30_000, seeded(4))).toBeNull();
    expect(s.stats.catCards).toBeGreaterThan(before);
    expect(s.lastSeen).toBe(T0 + 30_000);
    expect(totalIncome(s, T0, false)).toBeGreaterThan(0);
  });
});

describe('dialogs take turns', () => {
  it('queues dialogs and holds them while a gift card is open', () => {
    const st = useStore.getState();
    st.load(normalizeSave(null, T0), T0);
    st.setHoldModals(true);
    st.openModal({ kind: 'tutorial' });
    expect(useStore.getState().ui.modal).toBeNull();
    st.openModal({ kind: 'about' });
    st.setHoldModals(false);
    expect(useStore.getState().ui.modal?.kind).toBe('tutorial');
    st.closeModal();
    expect(useStore.getState().ui.modal?.kind).toBe('about');
    st.closeModal();
    expect(useStore.getState().ui.modal).toBeNull();
    // a dialog already open when a gift link arrives goes back in line
    st.openModal({ kind: 'about' });
    st.setHoldModals(true);
    expect(useStore.getState().ui.modal).toBeNull();
    st.setHoldModals(false);
    expect(useStore.getState().ui.modal?.kind).toBe('about');
  });

  it('received gifts are keyed by their full code', () => {
    const st = useStore.getState();
    const mk = (to: string) => encodeGift({ v: 1, t: 'birthday', th: 'sunset', c: '寿星专属 · 刮开有礼', h: '生日快乐！', to });
    const codes = ['小雨', '小雪', '小风'].map(mk);
    for (const code of codes) st.addReceivedGift({ id: code, code, createdAt: T0, payload: { v: 1, t: 'birthday', th: 'sunset', c: 'x', h: 'y' } });
    const ids = useStore.getState().gifts.received.map((g) => g.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('one-time nudges', () => {
  it('points a new player at their first cat once, and never nags a veteran', () => {
    const st = useStore.getState();
    const save = normalizeSave(null, T0);
    save.game.coins = 10_000;
    st.load(save, T0);
    st.setHoldModals(false);
    useStore.setState((s) => ({ ui: { ...s.ui, toasts: [] } }));
    const titles = () => useStore.getState().ui.toasts.map((t) => t.title);
    // nothing before the very first card has been played
    useStore.getState().tick(T0 + 100);
    expect(titles()).toEqual([]);
    useStore.getState().markHint('firstReveal');
    useStore.getState().tick(T0 + 200);
    expect(titles()).toContain('可以雇第一只猫了');
    expect(useStore.getState().game.hints.nudgeCat).toBe(true);
    useStore.setState((s) => ({ ui: { ...s.ui, toasts: [] } }));
    useStore.getState().tick(T0 + 400);
    expect(titles()).not.toContain('可以雇第一只猫了');

    const veteran = normalizeSave(null, T0);
    veteran.game.coins = 1e9;
    veteran.game.prestiges = 2;
    veteran.game.hints.firstReveal = true;
    st.load(veteran, T0);
    useStore.setState((s) => ({ ui: { ...s.ui, toasts: [] } }));
    for (let i = 1; i <= 5; i++) useStore.getState().tick(T0 + i * 200);
    expect(useStore.getState().ui.toasts).toEqual([]);
  });
});

describe('gift cards never reward sharing', () => {
  it('gift-card achievements are keepsakes: they add no income', () => {
    const s = initialState(T0);
    const before = prizeMult(s, 1);
    s.stats.giftsMade = 5;
    s.stats.giftsOpened = 1;
    L.checkAchievements(s, T0);
    expect(Object.keys(s.achievements).filter((k) => k.startsWith('gifts'))).toHaveLength(3);
    expect(prizeMult(s, 1)).toBe(before);
  });
});
