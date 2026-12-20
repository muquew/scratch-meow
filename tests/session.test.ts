/** Break note, session summary and the ending — all through the real store. */
import { describe, expect, it } from 'vitest';
import { TIERS } from '../src/game/config';
import { ALL_LEVELS_MASK } from '../src/game/economy';
import { normalizeSave } from '../src/game/save';
import { noteUserInput, useStore } from '../src/game/store';

const T0 = 1_700_000_000_000;
const MIN = 60_000;

function fresh(setup?: (s: ReturnType<typeof normalizeSave>) => void) {
  const save = normalizeSave(null, T0);
  save.game.hints.firstReveal = true;
  setup?.(save);
  useStore.getState().load(save, T0);
  useStore.setState((s) => ({ ui: { ...s.ui, modal: null, queue: [], toasts: [], holdModals: false } }));
}

/** Play continuously (touching the screen, a tick every 30 s) for `minutes`. */
function play(from: number, minutes: number) {
  for (let t = from + 30_000; t <= from + minutes * MIN; t += 30_000) {
    noteUserInput(t);
    useStore.getState().tick(t);
  }
}

describe('break note', () => {
  it('every hour by default, can be turned off, and comes after that long of continuous play', () => {
    fresh();
    expect(useStore.getState().settings.breakReminder).toBe(60);
    fresh((s) => (s.settings.breakReminder = 0));
    play(T0, 90);
    expect(useStore.getState().ui.modal).toBeNull();

    fresh((s) => (s.settings.breakReminder = 30));
    play(T0, 29);
    expect(useStore.getState().ui.modal).toBeNull();
    play(T0 + 29 * MIN, 2);
    expect(useStore.getState().ui.modal).toMatchObject({ kind: 'break' });
  });

  it('a pause of five minutes or more counts as the break', () => {
    fresh((s) => (s.settings.breakReminder = 30));
    play(T0, 20);
    useStore.getState().tick(T0 + 26 * MIN); // away for 6 minutes
    play(T0 + 26 * MIN, 25);
    expect(useStore.getState().ui.modal).toBeNull();
  });

  it('an open app nobody touches for five minutes counts as a break too', () => {
    fresh((s) => (s.settings.breakReminder = 30));
    play(T0, 20);
    for (let t = T0 + 20 * MIN + 30_000; t <= T0 + 27 * MIN; t += 30_000) useStore.getState().tick(t); // idle, app open
    play(T0 + 27 * MIN, 25);
    expect(useStore.getState().ui.modal).toBeNull();
  });

  it('coming back after a break starts a new sitting in the summary; 重置 never makes it negative', () => {
    fresh();
    play(T0, 10);
    useStore.getState().tick(T0 + 20 * MIN); // ten minutes away
    expect(useStore.getState().ui.session.start).toBe(T0 + 20 * MIN);
    useStore.getState().resetAll();
    const g = useStore.getState().game;
    const s = useStore.getState().ui.session;
    expect(g.stats.handCards - s.handCards).toBe(0);
    expect(g.stats.lifetimeEarned - s.earned).toBe(0);
  });

  it('settings survive a save round trip; nonsense values fall back to the defaults', () => {
    const ok = normalizeSave({ settings: { notify: true, breakReminder: 60 } }, T0).settings;
    expect(ok.notify).toBe(true);
    expect(ok.breakReminder).toBe(60);
    const bad = normalizeSave({ settings: { notify: 'yes', breakReminder: 5 } }, T0).settings;
    expect(bad.notify).toBe(false);
    expect(bad.breakReminder).toBe(60);
    expect(normalizeSave({ settings: { breakReminder: 0 } }, T0).settings.breakReminder).toBe(0);
  });
});

describe('the ending', () => {
  it('appears once, when every prize of every card has been collected', () => {
    fresh((s) => s.game.tiers.forEach((t, i) => (t.found = i < TIERS.length - 1 ? ALL_LEVELS_MASK : 0)));
    useStore.getState().tick(T0 + 1000);
    expect(useStore.getState().ui.modal).toBeNull();
    useStore.setState((s) => ({ game: { ...s.game, tiers: s.game.tiers.map((t) => ({ ...t, found: ALL_LEVELS_MASK })) } }));
    useStore.getState().tick(T0 + 2000);
    expect(useStore.getState().ui.modal).toEqual({ kind: 'ending' });
    useStore.getState().closeModal();
    useStore.getState().tick(T0 + 3000);
    expect(useStore.getState().ui.modal).toBeNull();
  });

  it('never interrupts a card being scratched: it waits until the card is revealed', () => {
    fresh((s) => s.game.tiers.forEach((t) => (t.found = ALL_LEVELS_MASK)));
    useStore.getState().buyCard(1);
    useStore.getState().tick(T0 + 1000);
    expect(useStore.getState().ui.modal).toBeNull();
    useStore.getState().reveal();
    useStore.getState().closeModal(); // a big-win dialog, if this card was one
    useStore.getState().tick(T0 + 2000);
    expect(useStore.getState().ui.queue.concat(useStore.getState().ui.modal ?? [])).toContainEqual({ kind: 'ending' });
  });
});
