/**
 * "添加到主屏幕" for the web build. Chrome/Edge on Android (and desktop) hand us an install
 * prompt; iOS Safari and in-app browsers (WeChat) need short instructions instead. The app
 * itself (Capacitor), an already-installed copy, and framed previews offer nothing.
 */
import { useSyncExternalStore } from 'react';
import { isNative } from './native';
import { t } from '../i18n';

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export type InstallWay = 'prompt' | 'ios' | 'wechat' | 'android' | null;

let deferred: InstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function initInstall() {
  if (isNative || typeof window === 'undefined') return;
  window.addEventListener('beforeinstallprompt', (e) => {
    // keep the browser's own banner from popping up mid-game: the offer lives in 我的 › 设置
    e.preventDefault();
    deferred = e as InstallPromptEvent;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    installed = true;
    emit();
  });
}

function standalone(): boolean {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function framed(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

/** How this browser can put the game on the home screen (null: it can't, or it already is). */
export function installWay(): InstallWay {
  if (isNative || typeof window === 'undefined' || installed || standalone() || framed()) return null;
  if (deferred) return 'prompt';
  const ua = navigator.userAgent;
  if (/MicroMessenger/i.test(ua)) return 'wechat';
  const iOS = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (iOS) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return null;
}

export function useInstallWay(): InstallWay {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    installWay,
    () => null,
  );
}

/** Shows the browser's install dialog. True if the player accepted. */
export async function promptInstall(): Promise<boolean> {
  const e = deferred;
  if (!e) return false;
  deferred = null;
  emit();
  try {
    await e.prompt();
    const { outcome } = await e.userChoice;
    if (outcome === 'accepted') {
      installed = true;
      emit();
    }
    return outcome === 'accepted';
  } catch {
    return false;
  }
}

/** Already in the page's language (it is fixed for a page load). */
export const INSTALL_STEPS: Record<Exclude<InstallWay, 'prompt' | null>, string> = {
  ios: t('在 Safari 里点底部的「分享」按钮（方框加向上箭头），往下找到「添加到主屏幕」，点「添加」。'),
  wechat: t('先点右上角「···」，选「在浏览器打开」，再用浏览器菜单里的「添加到主屏幕」。'),
  android: t('点浏览器右上角的菜单（⋮），选「添加到主屏幕」或「安装应用」。'),
};
