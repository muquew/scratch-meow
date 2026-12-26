import { createRoot } from 'react-dom/client';
import { noteUserInput, savedTab, TAB_KEY, useStore } from './game/store';
import { BACKUP_KEY, normalizeSave, parseSave, SAVE_KEY, serialize, type SaveFile } from './game/save';
import { isNative, launchUrl, onAppActiveChange, onDeepLink, setReminders, storageGet, storageSet, type Reminder } from './platform/native';
import { offlineCapSeconds, totalIncome } from './game/economy';
import { extractGiftCode, unmangleLink, type GiftRecord } from './gift/codec';
import { sfx } from './engine/audio';
import { App } from './ui/App';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { initInstall } from './platform/install';
import { lang, SAVE_NOW_EVENT, t } from './i18n';
import './ui/styles/app.css';

// as early as possible: the browser's install offer can arrive before the first render
initInstall();

// a gift link whose "#" a chat app turned into "%23" (and maybe "/" into %2F, or escaped it all twice):
// repair it (offline, the cached page can answer that path). A ?g=CODE link becomes #/g/CODE too.
{
  const path = unmangleLink(location.pathname);
  const odd = path.match(/^(.*?\/)#\s*\/\s*g\s*\/(.+)$/);
  const query = location.search.match(/[?&]g=([^&#]+)/);
  // (all of it goes along: the code is read out of whatever a chat app glued on after it)
  if (odd) history.replaceState(null, '', `${odd[1]}#/g/${encodeURIComponent(odd[2]).replace(/%2B/gi, '+')}`);
  else if (query && !location.hash.startsWith('#/g/')) {
    const rest = location.search.replace(/([?&])g=[^&#]*&?/, '$1').replace(/[?&]$/, '');
    history.replaceState(null, '', `${location.pathname}${rest}#/g/${unmangleLink(query[1])}`);
  }
}

// The native shells behave like apps: no page zoom. Browsers keep pinch-zoom for accessibility.
if (isNative) {
  document
    .querySelector('meta[name="viewport"]')
    ?.setAttribute('content', 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover');
}

/** Game ticks per second: 5 keeps numbers lively (the coin counter glides between ticks) and is light on old phones. */
const TICK_MS = 200;
const SAVE_MS = 5000;

const onGiftRoute = () => location.hash.startsWith('#/g/');

/** Opt-in reminders while away (apps only): purely informational, never "come back or lose out". */
function awayReminders(now: number): Reminder[] {
  const g = useStore.getState().game;
  const list: Reminder[] = [];
  if (totalIncome(g, now, false) > 0) {
    const hours = offlineCapSeconds(g) / 3600;
    list.push({ id: 1, at: now + offlineCapSeconds(g) * 1000, title: t('猫咪的离线收益攒满了'), body: t('离开期间最多攒 {h} 小时的收益，有空回来收一下就好。', { h: hours }) });
  }
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(10, 0, 0, 0);
  list.push({ id: 2, at: tomorrow.getTime(), title: t('今天的福袋可以领了'), body: t('每天一张必中卡，哪天想起来再领都行。') });
  return list;
}

/** One line for the native smoke tests in CI (logcat / simulator log): the UI is on screen. */
function announceReady() {
  console.info(`[guaguamiao] ready ${__APP_VERSION__} (${__BUILD_ID__})`);
}

/** Asks a service worker which build it belongs to (null if it does not answer). */
function workerBuild(sw: ServiceWorker | null): Promise<string | null> {
  return new Promise((resolve) => {
    if (!sw) return resolve(null);
    const channel = new MessageChannel();
    const timer = window.setTimeout(() => resolve(null), 3000);
    channel.port1.onmessage = (e) => {
      window.clearTimeout(timer);
      resolve(typeof e.data === 'string' ? e.data : null);
    };
    sw.postMessage({ type: 'build-id' }, [channel.port2]);
  });
}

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
 * Which window the player is using (web: the game can be open in several tabs or windows). Only that
 * one saves: another window that merely sits there open — even visible, side by side — never writes,
 * so it can't overwrite the progress being made, or pause the window in use. Touching a window makes
 * it the one in use; a window that sees another one's save stops (see the 'storage' listener).
 */
const OWNER_KEY = 'guaguamiao.owner';
const windowId = Math.random().toString(36).slice(2);
/** whether the game was ever played in this window (not just a friend's card shown) */
let playedHere = false;
function claimWindow() {
  if (isNative) return;
  playedHere = true;
  try {
    if (localStorage.getItem(OWNER_KEY) !== windowId) localStorage.setItem(OWNER_KEY, windowId);
  } catch {
    /* storage blocked: there is no sharing to sort out */
  }
}
function ownsSave(): boolean {
  if (isNative) return true;
  try {
    const owner = localStorage.getItem(OWNER_KEY);
    return !owner || owner === windowId;
  } catch {
    return true;
  }
}

/**
 * Saving. Only the window in use writes (see above), and only while it is up to date: a window that
 * sees someone else's newer save stops writing. A save that fails is reported to the player.
 */
let saving = false;
let stale = false;
/* A window that only showed a friend's card doesn't save (see above): the cards it opened wait in a
   small inbox, and the window that saves adds them to the player's 收到的卡. */
const INBOX_KEY = 'guaguamiao.inbox';
function addToInbox(list: GiftRecord[]) {
  try {
    const box = JSON.parse(localStorage.getItem(INBOX_KEY) ?? '[]') as GiftRecord[];
    localStorage.setItem(INBOX_KEY, JSON.stringify([...list, ...box].slice(0, 50)));
  } catch {
    /* storage blocked: then nothing is saved anywhere anyway */
  }
}
function takeInbox() {
  if (isNative) return;
  try {
    const raw = localStorage.getItem(INBOX_KEY);
    if (!raw) return;
    localStorage.removeItem(INBOX_KEY);
    const box = normalizeSave({ gifts: { received: JSON.parse(raw) } }, Date.now()).gifts.received;
    for (const r of box.reverse()) useStore.getState().addReceivedGift(r);
  } catch {
    /* unreadable: dropped */
  }
}

async function persist(force = false) {
  if (saving || stale || !useStore.getState().ui.ready || !ownsSave()) return;
  if (!force && document.visibilityState === 'hidden') return;
  saving = true;
  try {
    takeInbox();
    const ok = await storageSet(SAVE_KEY, serialize(useStore.getState().snapshot()));
    const st = useStore.getState();
    if (!ok && !st.ui.saveFailed) {
      st.toast({ icon: '⚠️', title: t('进度没能保存'), body: t('点顶上「未保存」导出存档码'), tone: 'info' });
    }
    st.setSaveFailed(!ok);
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

/** Apps: open a card the app was started from before the first screen shows (no game dialog flashes
 *  up first). If the app takes longer than a moment to say, the card opens when it does. */
async function openLaunchLink() {
  if (!isNative) return;
  let settled = false;
  const go = (url: string | null) => {
    const code = url ? extractGiftCode(url) : null;
    if (code) location.hash = `#/g/${code}`;
  };
  const late = launchUrl().then((url) => {
    if (settled) go(url);
    return url;
  });
  const url = await Promise.race([late, new Promise<null>((r) => setTimeout(() => r(null), 400))]);
  settled = true;
  go(url);
}

async function boot() {
  // the page's language and title follow the game's language (screen readers, the tab, the share sheet)
  document.documentElement.lang = lang() === 'en' ? 'en' : 'zh-CN';
  document.title = t('刮刮喵');
  // test/debug hook (dev server and e2e only)
  if (import.meta.env.DEV) (window as unknown as { __store: typeof useStore }).__store = useStore;
  await openLaunchLink();
  const now = Date.now();
  const { save, broken } = await loadSave(now);
  const store = useStore.getState();
  const isNewPlayer = !save.game.hints.tutorial && !save.game.stats.handBought && !save.game.stats.lifetimeEarned;
  store.load(save, now);
  // a refresh comes back to the tab the player was on (a brand-new visit starts on 刮卡)
  const tab = savedTab();
  if (tab && tab !== 'scratch' && !isNewPlayer) useStore.setState((s) => void (s.ui.tab = tab));
  // a gift card opened from a link comes first; game dialogs wait until the player leaves it
  store.setHoldModals(onGiftRoute());
  // time away is always credited, even when the app was opened through a gift link
  store.applyOffline(now);
  if (broken) store.toast({ icon: '⚠️', title: t('存档读取失败，已重新开始'), body: t('原数据另存在「我的 › 设置」'), tone: 'info' });
  if (isNewPlayer) store.openModal({ kind: 'tutorial' });

  document.documentElement.dataset.build = __BUILD_ID__;
  createRoot(document.getElementById('root')!).render(
    <ErrorBoundary>
      <App onShown={announceReady} />
    </ErrorBoundary>,
  );
  void nativeChrome();
  // reminders were for while the app was away: a fresh start clears any left from last time
  if (isNative) void setReminders([]);
  // this window is the one in use from now on (it was just opened) — unless it only shows a friend's
  // card: looking at a card in another tab must not take the game over from the tab being played
  if (!onGiftRoute()) claimWindow();
  // any touch or key marks the player as present (an untouched open app counts as a break) and makes
  // this the window in use (on a gift card, only once the player goes on into the game)
  for (const type of ['pointerdown', 'keydown'] as const) {
    window.addEventListener(
      type,
      () => {
        noteUserInput(Date.now());
        if (!stale && !onGiftRoute()) claimWindow();
      },
      { passive: true, capture: true },
    );
  }
  window.addEventListener('hashchange', () => {
    if (onGiftRoute()) return;
    // a window that only showed a friend's card while the game was played elsewhere: going on into the
    // game simply loads the latest progress (nothing here was played, so there is nothing to lose)
    if (stale && !playedHere) {
      location.reload();
      return;
    }
    if (!stale) claimWindow();
  });
  // a page refresh comes back to the tab on screen — whatever put it there (a tap, 转运, an import…)
  useStore.subscribe((s, prev) => {
    if (s.ui.tab === prev.ui.tab) return;
    try {
      sessionStorage.setItem(TAB_KEY, s.ui.tab);
    } catch {
      /* not kept: a refresh opens 刮卡 */
    }
  });
  // cards opened in a window that isn't the one saving go to the one that is (see takeInbox)
  useStore.subscribe((s, prev) => {
    if (s.gifts.received === prev.gifts.received || (ownsSave() && !stale)) return;
    const fresh = s.gifts.received.filter((r) => !prev.gifts.received.some((p) => p.code === r.code));
    if (fresh.length) addToInbox(fresh);
  });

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
      if (isNative) void setReminders([]); // back in the app: no reminders needed
    } else {
      stop();
      sfx.suspend();
      void persist(true);
      if (isNative && useStore.getState().settings.notify) void setReminders(awayReminders(Date.now()));
    }
  });
  window.addEventListener('beforeunload', () => void persist(true));
  // asked for before a deliberate reload (switching language): the save may be slow on the apps
  window.addEventListener(SAVE_NOW_EVENT, () => void persist(true));

  // another tab or window of the web build saved: this copy is now out of date
  window.addEventListener('storage', (e) => {
    if (e.key !== SAVE_KEY || e.newValue === null || stale) return;
    stale = true;
    stop();
    // (a window that only shows a friend's card isn't interrupted: see the hashchange listener)
    if (playedHere || !onGiftRoute()) useStore.getState().setStale();
  });

  onDeepLink((url) => {
    const code = extractGiftCode(url);
    if (code) location.hash = `#/g/${code}`;
  });

  // offline support for the web build (the native shell already bundles everything)
  if (!isNative && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost') && import.meta.env.PROD) {
    // A new deploy takes over in the background: offer a one-tap reload, but only when the worker
    // that took over really belongs to another build than the code running in this page (on the
    // first load after a deploy the page already runs the new code while the old worker hands over).
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      void workerBuild(navigator.serviceWorker.controller).then((id) => {
        if (id && id !== __BUILD_ID__) useStore.getState().setUpdateReady();
      });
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
