import { createRoot } from 'react-dom/client';
import { useStore } from './game/store';
import { BACKUP_KEY, normalizeSave, parseSave, SAVE_KEY, serialize, type SaveFile } from './game/save';
import { isNative, onAppActiveChange, onDeepLink, storageGet, storageSet } from './platform/native';
import { extractGiftCode } from './gift/codec';
import { sfx } from './engine/audio';
import { App } from './ui/App';
import { ErrorBoundary } from './ui/ErrorBoundary';
import './ui/styles/app.css';

/** Game ticks per second: 5 keeps numbers lively (the coin counter glides between ticks) and is light on old phones. */
const TICK_MS = 200;
const SAVE_MS = 5000;

const onGiftRoute = () => location.hash.startsWith('#/g/');

async function loadSave(now: number): Promise<{ save: SaveFile; broken: boolean }> {
  const raw = await storageGet(SAVE_KEY);
  if (!raw) return { save: normalizeSave(null, now), broken: false };
  try {
    return { save: parseSave(raw, now), broken: false };
  } catch {
    // keep the unreadable data so it is never silently destroyed (latest copy; Settings can copy it out)
    await storageSet(BACKUP_KEY, raw);
    return { save: normalizeSave(null, now), broken: true };
  }
}

/**
 * Saving. Only a visible, up-to-date window writes: a background tab never overwrites what the
 * player is doing in another tab, and a tab that sees someone else's newer save stops writing.
 */
let saving = false;
let stale = false;
async function persist(force = false) {
  if (saving || stale || !useStore.getState().ui.ready) return;
  if (!force && document.visibilityState === 'hidden') return;
  saving = true;
  try {
    await storageSet(SAVE_KEY, serialize(useStore.getState().snapshot()));
  } finally {
    saving = false;
  }
}

async function nativeChrome() {
  if (!isNative) return;
  try {
    // status/navigation bar styling is configured natively (capacitor.config.ts › SystemBars)
    const { SplashScreen } = await import('@capacitor/splash-screen');
    await SplashScreen.hide().catch(() => {});
  } catch {
    /* plugin missing on this platform */
  }
}

async function boot() {
  // test/debug hook (dev server and e2e only)
  if (import.meta.env.DEV) (window as unknown as { __store: typeof useStore }).__store = useStore;
  const now = Date.now();
  const { save, broken } = await loadSave(now);
  const store = useStore.getState();
  const isNewPlayer = !save.game.stats.handBought && !save.game.stats.lifetimeEarned;
  store.load(save, now);
  // a gift card opened from a link comes first; game dialogs wait until the player leaves it
  store.setHoldModals(onGiftRoute());
  // time away is always credited, even when the app was opened through a gift link
  store.applyOffline(now);
  if (broken) store.toast({ icon: '⚠️', title: '存档读取失败，已重新开始', body: '原数据已另存，可在「我的 › 设置」复制出来', tone: 'info' });
  if (isNewPlayer) store.openModal({ kind: 'tutorial' });

  createRoot(document.getElementById('root')!).render(
    <ErrorBoundary>
      <App />
    </ErrorBoundary>,
  );
  void nativeChrome();
  // one line for the native smoke tests in CI (logcat / simulator log): the UI has rendered
  requestAnimationFrame(() => console.info(`[guaguamiao] ready ${__APP_VERSION__}`));

  // game loop — paused while hidden; the gap is credited as offline time on return
  let timer: number | undefined;
  const start = () => {
    if (timer || stale) return;
    timer = window.setInterval(() => useStore.getState().tick(Date.now()), TICK_MS);
  };
  const stop = () => {
    clearInterval(timer);
    timer = undefined;
  };
  start();
  window.setInterval(() => void persist(), SAVE_MS);
  onAppActiveChange((active) => {
    if (active) {
      sfx.resume();
      if (!stale) useStore.getState().tick(Date.now());
      start();
    } else {
      stop();
      sfx.suspend();
      void persist(true);
    }
  });
  window.addEventListener('beforeunload', () => void persist(true));

  // another tab or window of the web build saved: this copy is now out of date
  window.addEventListener('storage', (e) => {
    if (e.key !== SAVE_KEY || e.newValue === null || stale) return;
    stale = true;
    stop();
    useStore.getState().setStale();
  });

  onDeepLink((url) => {
    const code = extractGiftCode(url);
    if (code) location.hash = `#/g/${code}`;
  });

  // offline support for the web build (the native shell already bundles everything)
  if (!isNative && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost') && import.meta.env.PROD) {
    // a new deploy takes over in the background; offer a one-tap reload instead of running stale code
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController) useStore.getState().setUpdateReady();
    });
    navigator.serviceWorker
      .register('./sw.js')
      .then((reg) => {
        onAppActiveChange((active) => {
          if (active) void reg.update().catch(() => {});
        });
      })
      .catch(() => {});
  }
}

void boot();
