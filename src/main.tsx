import { createRoot } from 'react-dom/client';
import { useStore } from './game/store';
import { BACKUP_KEY, normalizeSave, parseSave, SAVE_KEY, serialize, type SaveFile } from './game/save';
import { isNative, onAppActiveChange, onDeepLink, storageGet, storageSet } from './platform/native';
import { extractGiftCode } from './gift/codec';
import { sfx } from './engine/audio';
import { App } from './ui/App';
import './ui/styles/app.css';

const TICK_MS = 100;
const SAVE_MS = 5000;

async function loadSave(now: number): Promise<{ save: SaveFile; broken: boolean }> {
  const raw = await storageGet(SAVE_KEY);
  if (!raw) return { save: normalizeSave(null, now), broken: false };
  try {
    return { save: parseSave(raw, now), broken: false };
  } catch {
    // keep the unreadable save so it is never silently destroyed
    await storageSet(BACKUP_KEY, raw);
    return { save: normalizeSave(null, now), broken: true };
  }
}

let saving = false;
async function persist() {
  if (saving || !useStore.getState().ui.ready) return;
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
    const [{ StatusBar, Style }, { SplashScreen }] = await Promise.all([import('@capacitor/status-bar'), import('@capacitor/splash-screen')]);
    await StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
    await StatusBar.setBackgroundColor({ color: '#b92f25' }).catch(() => {});
    await SplashScreen.hide().catch(() => {});
  } catch {
    /* plugins missing on this platform */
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
  if (!location.hash.startsWith('#/g/')) store.applyOffline(now);
  if (broken) store.toast({ icon: '⚠️', title: '存档读取失败，已重新开始', body: '原存档已备份，不会丢失', tone: 'info' });
  if (isNewPlayer && !location.hash.startsWith('#/g/')) store.openModal({ kind: 'tutorial' });

  createRoot(document.getElementById('root')!).render(<App />);
  void nativeChrome();

  // game loop — paused while hidden; the gap is credited as offline time on return
  let timer: number | undefined;
  const start = () => {
    if (timer) return;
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
      useStore.getState().tick(Date.now());
      start();
    } else {
      stop();
      sfx.suspend();
      void persist();
    }
  });
  window.addEventListener('beforeunload', () => void persist());

  onDeepLink((url) => {
    const code = extractGiftCode(url);
    if (code) location.hash = `#/g/${code}`;
  });

  // offline support for the web build (the native shell already bundles everything)
  if (!isNative && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost') && import.meta.env.PROD) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

void boot();
