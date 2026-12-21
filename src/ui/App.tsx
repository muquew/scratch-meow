import { useEffect, useRef, useState } from 'react';
import { useStore } from '../game/store';
import { GiftReceiver } from '../gift/GiftReceiver';
import { GiftScreen, setReturnToShare } from '../gift/GiftScreen';
import { extractGiftCode } from '../gift/codec';
import { isNative, onBackButton } from '../platform/native';
import { installWay } from '../platform/install';
import { CatsScreen } from './screens/CatsScreen';
import { MeScreen } from './screens/MeScreen';
import { ScratchScreen } from './screens/ScratchScreen';
import { UpgradesScreen } from './screens/UpgradesScreen';
import { FxBridge, Hud, Modals, TabBar, Toasts } from './Shell';

/** A gift route: its code, or '-' for a route whose code is missing or unreadable (shown as a broken card). */
function giftCodeFromHash(): string | null {
  return location.hash.startsWith('#/g/') ? (extractGiftCode(location.hash) ?? '-') : null;
}

/** Leave a gift page: step back if the game opened it (no duplicate history entry), else just drop the hash. */
function leaveGiftRoute() {
  if ((history.state as { gift?: boolean } | null)?.gift) history.back();
  else history.replaceState(null, '', location.pathname + location.search);
}

/** `onShown`: called once the first screen has been committed and painted. */
export function App({ onShown }: { onShown?: () => void } = {}) {
  const tab = useStore((s) => s.ui.tab);
  const retap = useStore((s) => s.ui.retap);
  const setTab = useStore((s) => s.setTab);
  const rootRef = useRef<HTMLDivElement>(null);
  const screenRef = useRef<HTMLElement>(null);
  const [giftCode, setGiftCode] = useState<string | null>(giftCodeFromHash);

  useEffect(() => {
    if (!onShown) return;
    // after the commit, two frames: the first screen has been painted
    let id = requestAnimationFrame(() => {
      id = requestAnimationFrame(() => onShown());
    });
    return () => cancelAnimationFrame(id);
    // once, for the first screen
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onHash = () => setGiftCode(giftCodeFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    screenRef.current?.scrollTo({ top: 0 });
  }, [tab]);

  // game dialogs (offline earnings, tutorial…) wait while a gift card is open (a new player who went
  // from a card straight to making their own sees the tutorial once they reach the game: see store)
  useEffect(() => {
    useStore.getState().setHoldModals(!!giftCode);
  }, [giftCode]);

  // one gentle tip, once, after the player has clearly settled in (40 cards by hand), never mid-card,
  // and never while a gift card is open (toasts are not shown there: it would be used up unseen)
  useEffect(
    () =>
      useStore.subscribe((s) => {
        const g = s.game;
        if (g.hints.nudgeInstall || g.stats.handCards < 40 || (g.current && !g.current.revealed) || s.ui.modal || s.ui.holdModals) return;
        if (!installWay()) return;
        s.markHint('nudgeInstall');
        s.toast({ icon: '📲', title: '可以把刮刮喵放到桌面', body: '「我的 › 设置」里添加到主屏幕，没网也能玩', tone: 'info' });
      }),
    [],
  );

  const stale = useStore((s) => s.ui.stale);
  const modalOpen = useStore((s) => !!s.ui.modal);

  // Browsers: the back button closes an open dialog instead of leaving the game. Each run of dialogs
  // gets one history entry; closing them with their own buttons takes that entry back out.
  useEffect(() => {
    if (isNative || !modalOpen) return;
    history.pushState({ ...((history.state as object | null) ?? {}), dialog: true }, '');
    const onPop = () => {
      const st = useStore.getState();
      if (!st.ui.modal) return;
      st.closeModal();
      // the next dialog in line (if any) gets its own entry, so back closes that one too
      if (useStore.getState().ui.modal) history.pushState({ ...((history.state as object | null) ?? {}), dialog: true }, '');
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      if ((history.state as { dialog?: boolean } | null)?.dialog) history.back();
    };
  }, [modalOpen]);

  useEffect(() => {
    onBackButton(() => {
      const st = useStore.getState();
      if (st.ui.modal) {
        st.closeModal();
        return true;
      }
      if (location.hash.startsWith('#/g/')) {
        leaveGiftRoute();
        setGiftCode(null);
        return true;
      }
      if (st.ui.tab !== 'scratch') {
        st.setTab('scratch');
        return true;
      }
      return false;
    });
  }, []);

  const leaveGift = (to: 'gift' | 'scratch') => {
    // a preview opened from the share panel returns there only when the player goes back to 送卡
    if (to === 'scratch') setReturnToShare(null);
    leaveGiftRoute();
    setGiftCode(null);
    setTab(to);
  };

  return (
    <div className="app" ref={rootRef}>
      {/* while a dialog is up, everything behind it is out of reach (taps, Tab, screen readers) */}
      <div className="app-body" inert={modalOpen || stale}>
        {giftCode ? (
          <GiftReceiver key={giftCode} code={giftCode} onExit={leaveGift} />
        ) : (
          <>
            <Hud />
            <div className="awning" aria-hidden />
            <main className="screen" ref={screenRef} data-testid={`screen-${tab}`}>
              {tab === 'scratch' && <ScratchScreen />}
              {tab === 'cats' && <CatsScreen />}
              {tab === 'upgrades' && <UpgradesScreen />}
              {tab === 'gift' && <GiftScreen retap={retap} />}
              {tab === 'me' && <MeScreen />}
            </main>
            <TabBar />
          </>
        )}
      </div>
      {!giftCode && <Toasts />}
      <Modals />
      <FxBridge rootRef={rootRef} />
      {stale && (
        <div className="modal-back" style={{ zIndex: 95 }}>
          <div className="modal" role="alertdialog" aria-modal="true">
            <div className="hero">🐾</div>
            <h2>刮刮喵在别的窗口里玩着呢</h2>
            <p style={{ textAlign: 'center' }}>另一个标签页或窗口保存了更新的进度。为了不互相覆盖，这里已暂停。</p>
            <div className="actions">
              <button className="btn primary big" onClick={() => location.reload()} data-testid="stale-reload">
                载入最新进度
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
