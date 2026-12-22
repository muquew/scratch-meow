/** App-only paths of src/platform/native.ts: links that open gift cards (Capacitor stubbed). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const cap = vi.hoisted(() => {
  const listeners: Record<string, ((d: unknown) => void)[]> = {};
  return {
    listeners,
    launch: undefined as string | undefined,
    fire(ev: string, d: unknown) {
      for (const cb of listeners[ev] ?? []) cb(d);
    },
  };
});

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' },
  registerPlugin: () => ({}),
  WebPlugin: class {},
}));
vi.mock('@capacitor/app', () => ({
  App: {
    addListener: async (ev: string, cb: (d: unknown) => void) => {
      (cap.listeners[ev] ??= []).push(cb);
      return { remove: async () => {} };
    },
    getLaunchUrl: async () => (cap.launch ? { url: cap.launch } : undefined),
    minimizeApp: async () => {},
  },
}));

const session = new Map<string, string>();
(globalThis as unknown as { sessionStorage: unknown }).sessionStorage = {
  getItem: (k: string) => session.get(k) ?? null,
  setItem: (k: string, v: string) => void session.set(k, v),
};

/** A fresh run of the app (module state starts over; session storage is the run's). */
async function startApp(link?: string) {
  vi.resetModules();
  for (const k of Object.keys(cap.listeners)) delete cap.listeners[k];
  cap.launch = link;
  const native = await import('../src/platform/native');
  const opened: string[] = [];
  native.onDeepLink((u) => opened.push(u));
  await Promise.resolve();
  return { native, opened };
}

describe('gift links in the apps', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-21T10:00:00Z'));
    session.clear();
  });
  afterEach(() => vi.useRealTimers());

  it('a link tapped twice while the app runs opens its card both times', async () => {
    const { native, opened } = await startApp();
    expect(await native.launchUrl()).toBeNull();
    vi.setSystemTime(new Date('2026-12-21T10:05:00Z'));
    cap.fire('appUrlOpen', { url: 'guaguamiao://g/AAA' });
    cap.fire('appUrlOpen', { url: 'guaguamiao://g/BBB' });
    vi.setSystemTime(new Date('2026-12-21T10:20:00Z'));
    cap.fire('appUrlOpen', { url: 'guaguamiao://g/BBB' });
    expect(opened).toEqual(['guaguamiao://g/AAA', 'guaguamiao://g/BBB', 'guaguamiao://g/BBB']);
  });

  it('the start link opens once, its start-up echo (iOS) is ignored, a later tap on it opens it again', async () => {
    const link = 'guaguamiao://g/START';
    const { native, opened } = await startApp(link);
    expect(await native.launchUrl()).toBe(link);
    cap.fire('appUrlOpen', { url: link }); // the echo, at start-up
    expect(opened).toEqual([]);
    vi.setSystemTime(new Date('2026-12-21T11:00:00Z'));
    cap.fire('appUrlOpen', { url: link }); // back to the chat an hour later, same link
    expect(opened).toEqual([link]);
  });

  it('a page reload within the same run does not open the start link again; a new run does', async () => {
    const link = 'guaguamiao://g/START';
    const first = await startApp(link);
    expect(await first.native.launchUrl()).toBe(link);
    // the page reloads, same run (session storage kept): the launch intent is handed back again
    const reload = await startApp(link);
    expect(await reload.native.launchUrl()).toBeNull();
    // the app is closed and started again from the same link: a new run
    session.clear();
    const again = await startApp(link);
    expect(await again.native.launchUrl()).toBe(link);
  });
});

describe('gift links in the iOS app', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-22T10:00:00Z'));
    session.clear();
  });
  afterEach(() => vi.useRealTimers());

  it("a friend's card opened while the app runs does not open again when iOS reloads the page", async () => {
    const run = await startApp();
    expect(await run.native.launchUrl()).toBeNull();
    vi.setSystemTime(new Date('2026-12-22T10:30:00Z'));
    cap.fire('appUrlOpen', { url: 'guaguamiao://g/FRIEND' });
    expect(run.opened).toEqual(['guaguamiao://g/FRIEND']);
    // later iOS kills and reloads the web page; getLaunchUrl now reports the last link opened
    const reload = await startApp('guaguamiao://g/FRIEND');
    expect(await reload.native.launchUrl()).toBeNull();
  });
});
