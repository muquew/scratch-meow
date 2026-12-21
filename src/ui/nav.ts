/**
 * The browser's back button, for the web build (the apps have their own back button: see App).
 *
 * The game keeps a short history of its own places on top of the page's entry:
 *   page → { tab } while a tab other than 刮卡 is open → { dialog } while a dialog is up
 * and a gift card opened from inside the game is a { gift } entry with its own address (#/g/…).
 * Back then closes a dialog, steps back inside 送卡 (editor or share panel → template list), returns
 * to 刮卡 from another tab, or leaves a gift card — and only then leaves the game.
 *
 * Going back is asynchronous: until the browser has landed, nothing else touches the history (a
 * push in between would be undone by that landing, closing whatever was just opened). Steps the
 * game takes itself are counted, so their landing is never mistaken for the player pressing back.
 */
import { isNative } from '../platform/native';
import { useStore } from '../game/store';

interface Entry {
  gift?: boolean;
  tab?: boolean;
  dialog?: boolean;
}

let ownBacks = 0;
let safety: number | undefined;
let wasGift = false;
/** A screen's own back step (送卡: editor/share panel → template list); true when it took it. */
let innerBack: (() => boolean) | null = null;

const entry = (): Entry => (history.state as Entry | null) ?? {};
const onGiftRoute = () => location.hash.startsWith('#/g/');

export function setInnerBack(fn: (() => boolean) | null) {
  innerBack = fn;
}

/** The screen's own back step, if it has one to take (used by the apps' back button too). */
export function takeInnerBack(): boolean {
  return innerBack?.() ?? false;
}

/** Step back one entry, as the game (not the player). */
export function goBack() {
  ownBacks++;
  // if the browser never lands (nothing to go back to), don't wait forever
  clearTimeout(safety);
  safety = window.setTimeout(() => {
    ownBacks = 0;
    syncHistory();
  }, 1500);
  history.back();
}

/** Bring the history in line with what is on screen (one step at a time; see above). */
export function syncHistory() {
  if (isNative || ownBacks > 0) return;
  const st = useStore.getState();
  const gift = onGiftRoute();
  wasGift = gift;
  const h = entry();
  const wantDialog = !!st.ui.modal;
  const wantTab = !gift && st.ui.tab !== 'scratch';
  if (h.dialog) {
    if (!wantDialog) goBack();
    return;
  }
  if (h.tab && !wantTab && !gift) {
    goBack();
    return;
  }
  if (!h.tab && !h.gift && wantTab) history.pushState({ tab: true } satisfies Entry, '');
  if (wantDialog) history.pushState({ ...entry(), dialog: true } satisfies Entry, '');
}

/** Listen for the back (and forward) button. Web only; call once. */
export function initHistory() {
  if (isNative) return;
  wasGift = onGiftRoute();
  window.addEventListener('popstate', () => {
    const left = wasGift !== onGiftRoute();
    wasGift = onGiftRoute();
    if (ownBacks > 0) {
      ownBacks--;
      if (ownBacks === 0) clearTimeout(safety);
      syncHistory();
      return;
    }
    // the player pressed back (or forward)
    const st = useStore.getState();
    if (left) {
      // into or out of a gift card's page: the address says it all (the app follows its hash)
    } else if (st.ui.modal) {
      st.closeModal();
    } else if (st.ui.tab !== 'scratch' && !entry().tab) {
      if (!(st.ui.tab === 'gift' && takeInnerBack())) st.setTab('scratch');
    }
    syncHistory();
  });
}
