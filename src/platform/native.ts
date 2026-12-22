/**
 * Thin platform layer: one API for web, Android and iOS. Capacitor plugins are used when
 * running inside the native shell; browsers get the closest web equivalent.
 */
import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { Share } from '@capacitor/share';
import { Clipboard } from '@capacitor/clipboard';
import { App } from '@capacitor/app';

export const isNative = Capacitor.isNativePlatform();
export const platform = Capacitor.getPlatform(); // 'web' | 'android' | 'ios'

/* ---------------- storage ---------------- */

export async function storageGet(key: string): Promise<string | null> {
  if (isNative) return (await Preferences.get({ key })).value;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** False when the value could not be written (storage full or blocked): the game keeps running in
 *  memory, and the caller tells the player their progress isn't being kept. */
export async function storageSet(key: string, value: string): Promise<boolean> {
  try {
    if (isNative) await Preferences.set({ key, value });
    else localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export async function storageRemove(key: string): Promise<void> {
  if (isNative) await Preferences.remove({ key });
  else
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
}

/* ---------------- haptics ---------------- */

let hapticsEnabled = true;
export function setHapticsEnabled(on: boolean) {
  hapticsEnabled = on;
}

const canVibrate = typeof navigator !== 'undefined' && 'vibrate' in navigator;
/** Browsers refuse (and log) vibration before the first tap; don't ask until the player has interacted. */
function vibrate(pattern: number | number[]) {
  const activation = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
  if (canVibrate && (activation?.hasBeenActive ?? true)) navigator.vibrate(pattern);
}

/** Selection ticks need a session on native (the plugin ignores ticks outside one). */
export function hapticStrokeStart() {
  if (hapticsEnabled && isNative) void Haptics.selectionStart().catch(() => {});
}

export function hapticStrokeEnd() {
  if (isNative) void Haptics.selectionEnd().catch(() => {});
}

export function hapticTick() {
  if (!hapticsEnabled) return;
  if (isNative) void Haptics.selectionChanged().catch(() => {});
  else if (canVibrate) vibrate(4);
}

export function hapticImpact(strength: 'light' | 'medium' | 'heavy' = 'light') {
  if (!hapticsEnabled) return;
  if (isNative) {
    const style = strength === 'heavy' ? ImpactStyle.Heavy : strength === 'medium' ? ImpactStyle.Medium : ImpactStyle.Light;
    void Haptics.impact({ style }).catch(() => {});
  } else if (canVibrate) vibrate(strength === 'heavy' ? 30 : strength === 'medium' ? 18 : 8);
}

export function hapticSuccess(big = false) {
  if (!hapticsEnabled) return;
  if (isNative) void Haptics.notification({ type: NotificationType.Success }).catch(() => {});
  else if (canVibrate) vibrate(big ? [20, 40, 20, 40, 60] : [12, 30, 12]);
}

/* ---------------- share & clipboard ---------------- */

export async function copyText(text: string): Promise<boolean> {
  try {
    if (isNative) {
      await Clipboard.write({ string: text });
      return true;
    }
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to the legacy path */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

export async function readClipboard(): Promise<string> {
  try {
    if (isNative) return (await Clipboard.read()).value ?? '';
    return (await navigator.clipboard?.readText?.()) ?? '';
  } catch {
    return '';
  }
}

export type ShareOutcome = 'shared' | 'copied' | 'saved' | 'cancelled' | 'failed';

/** System share sheet when available, otherwise copy to clipboard. */
export async function shareText(opts: { title: string; text: string; url?: string }): Promise<ShareOutcome> {
  const full = opts.url ? `${opts.text}\n${opts.url}` : opts.text;
  try {
    if (isNative) {
      await Share.share({ title: opts.title, text: opts.text, url: opts.url, dialogTitle: opts.title });
      return 'shared';
    }
    if (typeof navigator.share === 'function') {
      await navigator.share({ title: opts.title, text: opts.text, url: opts.url });
      return 'shared';
    }
  } catch (e) {
    if (e instanceof Error && /abort|cancel/i.test(e.name + e.message)) return 'cancelled';
  }
  return (await copyText(full)) ? 'copied' : 'failed';
}

/** Share (or save) a picture. Apps: the system share sheet with the image file. Browsers: the share
 *  sheet with a file where supported, otherwise a download. Inside WeChat neither works — there the
 *  page shows the picture so a long press can save it. */
export async function shareImage(dataUrl: string, fileName: string, title: string): Promise<ShareOutcome> {
  try {
    const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
    if (isNative) {
      const { Filesystem, Directory } = await import('@capacitor/filesystem');
      const { uri } = await Filesystem.writeFile({ path: fileName, data: base64, directory: Directory.Cache });
      await Share.share({ title, files: [uri], dialogTitle: title });
      return 'shared';
    }
    // decode synchronously: Safari only lets navigator.share run while the tap's activation is fresh
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const file = new File([bytes], fileName, { type: 'image/png' });
    if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
      await navigator.share({ title, files: [file] });
      return 'shared';
    }
    const a = document.createElement('a');
    a.download = fileName;
    a.href = dataUrl;
    a.click();
    return 'saved';
  } catch (e) {
    if (e instanceof Error && /abort|cancel/i.test(e.name + e.message)) return 'cancelled';
    return 'failed';
  }
}

/* ---------------- app lifecycle & deep links ---------------- */

/** Calls `cb(false)` when the app goes to the background and `cb(true)` when it returns — once per
 *  change: the apps report it through their own app state (the page's visibility would say it again). */
export function onAppActiveChange(cb: (active: boolean) => void): () => void {
  if (isNative) {
    let remove: (() => void) | undefined;
    void App.addListener('appStateChange', ({ isActive }) => cb(isActive)).then((h) => (remove = () => void h.remove()));
    return () => remove?.();
  }
  const onVis = () => cb(document.visibilityState === 'visible');
  document.addEventListener('visibilitychange', onVis);
  const onHide = () => cb(false);
  window.addEventListener('pagehide', onHide);
  return () => {
    document.removeEventListener('visibilitychange', onVis);
    window.removeEventListener('pagehide', onHide);
  };
}

/* The link the app was started with is handled once per run of the app. Android hands the same
   launch link back when the page reloads within that run, so it is remembered for the run (session
   storage) — not for good: starting the app again from the same link must open that card again. */
const LAST_LAUNCH = 'guaguamiao.launchUrl';
const sessionGet = (k: string) => {
  try {
    return sessionStorage.getItem(k);
  } catch {
    return null;
  }
};
const sessionSet = (k: string, v: string) => {
  try {
    sessionStorage.setItem(k, v);
  } catch {
    /* not kept: at worst the card shows again after a reload */
  }
};
let launch: Promise<string | null> | null = null;
/** The link this run of the app was started with, once handled (iOS reports it twice at start-up). */
let startLink: string | null = null;
const startedAt = Date.now();
/** Within this long of start-up, a link reported again is the start link's echo, not a new tap. */
const START_ECHO_MS = 5000;

/** The link the app was started with, if it is new to this run (null on the web and otherwise). */
export function launchUrl(): Promise<string | null> {
  if (!isNative) return Promise.resolve(null);
  launch ??= App.getLaunchUrl()
    .then((r) => {
      const url = r?.url;
      if (!url || url === startLink || sessionGet(LAST_LAUNCH) === url) return null;
      sessionSet(LAST_LAUNCH, url);
      startLink = url;
      return url;
    })
    .catch(() => null);
  return launch;
}

/** Native deep links opened while the app runs: guaguamiao://g/<code> opens a gift card. (The link the
 *  app was started with comes from launchUrl.) */
export function onDeepLink(cb: (url: string) => void): void {
  if (!isNative) return;
  void App.addListener('appUrlOpen', ({ url }) => {
    const early = Date.now() - startedAt < START_ECHO_MS;
    // iOS also reports the start link here, right at start-up: that echo is handled once. Any later
    // tap opens its card — the same link tapped again too (the player went back to a friend's card).
    if (early && url === startLink) return;
    if (early && !startLink) startLink = url;
    // remembered for this run: iOS hands back the LAST link opened (not just the start link) when the
    // page is reloaded — a friend's card opened earlier must not open again by itself then
    sessionSet(LAST_LAUNCH, url);
    cb(url);
  });
}

/** All stored keys that start with a prefix. */
export async function storageKeys(prefix: string): Promise<string[]> {
  if (isNative) return (await Preferences.keys()).keys.filter((k) => k.startsWith(prefix));
  try {
    return Object.keys(localStorage).filter((k) => k.startsWith(prefix));
  } catch {
    return [];
  }
}

/** Android hardware back button. Return true from the handler if it consumed the press. */
export function onBackButton(handler: () => boolean): void {
  if (!isNative) return;
  void App.addListener('backButton', () => {
    if (!handler()) void App.minimizeApp();
  });
}

export const APP_SCHEME = 'guaguamiao';

/* ---------------- reminders (apps only, opt-in) ---------------- */

export interface Reminder {
  id: number;
  at: number;
  title: string;
  body: string;
}

/** Ask once, when the player switches reminders on. Browsers: not offered. */
export async function requestReminderPermission(): Promise<boolean> {
  if (!isNative) return false;
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    const r = await LocalNotifications.requestPermissions();
    return r.display === 'granted';
  } catch {
    return false;
  }
}

/** Replace any scheduled reminders with these (an empty list just clears them). Calls run one after
 *  another, so a quick background → foreground can't leave a schedule behind after the clear. */
let reminderQueue: Promise<void> = Promise.resolve();
export function setReminders(list: Reminder[]): Promise<void> {
  if (!isNative) return Promise.resolve();
  reminderQueue = reminderQueue.then(() => applyReminders(list));
  return reminderQueue;
}

async function applyReminders(list: Reminder[]): Promise<void> {
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    const pending = await LocalNotifications.getPending();
    if (pending.notifications.length) await LocalNotifications.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) });
    const future = list.filter((r) => r.at > Date.now() + 60_000);
    if (future.length) {
      await LocalNotifications.schedule({
        notifications: future.map((r) => ({ id: r.id, title: r.title, body: r.body, schedule: { at: new Date(r.at), allowWhileIdle: false } })),
      });
    }
  } catch {
    /* permission withdrawn in system settings, or plugin unavailable: reminders are a nicety */
  }
}
