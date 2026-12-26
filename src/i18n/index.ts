/**
 * Two languages: Chinese (the source text, written directly in the code) and English.
 *
 *   t('还差 {n} 金币', { n: fmt(cost) })
 *
 * The key is the Chinese text itself; English comes from the dictionaries in ./en (one per area of
 * the game, merged below). A text with no English entry shows in Chinese — tests/i18n.test.ts
 * fails the build when a t('…') in the code has no entry. Placeholders are {name}.
 *
 * The language is fixed for a page load: picked in 设置 (stored on its own, so it is known before
 * anything else loads) or else taken from the device; changing it reloads the page.
 */
import { EN } from './en';

export type Lang = 'zh' | 'en';
export type LangChoice = 'auto' | Lang;

export const LANG_KEY = 'guaguamiao.lang';

function deviceLang(): Lang {
  // outside a browser (unit tests, scripts) the source language applies
  if (typeof document === 'undefined') return 'zh';
  const langs = typeof navigator !== 'undefined' ? [...(navigator.languages ?? []), navigator.language] : [];
  const first = langs.find(Boolean)?.toLowerCase() ?? 'zh';
  return first.startsWith('zh') ? 'zh' : 'en';
}

/**
 * Everyone who played before the game had languages played it in Chinese: the first time this
 * version starts on a device that already has a save, that player keeps Chinese (an English phone
 * doesn't switch them). A device seen once (save or not) is never pinned later.
 */
const SEEN_KEY = 'guaguamiao.langSeen';
function keepChineseForEarlierPlayers() {
  try {
    if (localStorage.getItem(SEEN_KEY)) return;
    localStorage.setItem(SEEN_KEY, '1');
    if (!localStorage.getItem(LANG_KEY) && localStorage.getItem('guaguamiao.save')) localStorage.setItem(LANG_KEY, 'zh');
  } catch {
    /* storage blocked: nothing to keep */
  }
}
if (typeof document !== 'undefined') keepChineseForEarlierPlayers();

export function langChoice(): LangChoice {
  try {
    const v = localStorage.getItem(LANG_KEY);
    return v === 'zh' || v === 'en' ? v : 'auto';
  } catch {
    return 'auto';
  }
}

function resolve(choice: LangChoice): Lang {
  return choice === 'auto' ? deviceLang() : choice;
}

let current: Lang = resolve(langChoice());

export function lang(): Lang {
  return current;
}

/** For tests: switch without a reload. */
export function setLangForTests(l: Lang) {
  current = l;
}

/** Fired before a deliberate reload: the game saves at once (see main.tsx). */
export const SAVE_NOW_EVENT = 'guaguamiao:save-now';

/** Save the player's choice and reload, so every text (including ones made at start-up) follows. */
export function chooseLang(choice: LangChoice) {
  try {
    if (choice === 'auto') localStorage.removeItem(LANG_KEY);
    else localStorage.setItem(LANG_KEY, choice);
  } catch {
    /* not kept: the device language applies */
  }
  if (resolve(choice) === current) return;
  window.dispatchEvent(new Event(SAVE_NOW_EVENT));
  // a moment for the save (asynchronous in the apps) before the page goes
  setTimeout(() => location.reload(), 400);
}

/** A key may carry a context after "|" (图案|emoji) when one Chinese text needs two translations; Chinese shows the part before it. */
function base(zh: string): string {
  const bar = zh.indexOf('|');
  return bar < 0 ? zh : zh.slice(0, bar);
}

/** The text in the current language, with {placeholders} filled in. */
export function t(zh: string, vars?: Record<string, string | number>): string {
  const s = current === 'en' ? (EN[zh] ?? EN[base(zh)] ?? base(zh)) : base(zh);
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}

/** True when a text has an English version (or needs none: no Chinese in it). */
export function hasEnglish(zh: string): boolean {
  return zh in EN || !/[\u3400-\u9fff]/.test(zh);
}

/** The Chinese a key shows (without its |context). */
export function chineseOf(zh: string): string {
  return base(zh);
}
