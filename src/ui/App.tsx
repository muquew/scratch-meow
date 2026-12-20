import { useEffect, useRef, useState } from 'react';
import { useStore } from '../game/store';
import { GiftReceiver } from '../gift/GiftReceiver';
import { GiftScreen } from '../gift/GiftScreen';
import { extractGiftCode } from '../gift/codec';
import { onBackButton } from '../platform/native';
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

  // game dialogs (offline earnings, tutorial…) wait while a gift card is open; a new player who
  // went from a card straight to making their own sees the game's tutorial once they reach the game
  const tutorialWaiting = useStore((s) => s.ui.queue.some((q) => q.kind === 'tutorial'));
  useEffect(() => {
    useStore.getState().setHoldModals(!!giftCode || (tab === 'gift' && tutorialWaiting));
  }, [giftCode, tab, tutorialWaiting]);

  // one gentle tip, once, after the player has clearly settled in (40 cards by hand), never mid-card
  useEffect(
    () =>
      useStore.subscribe((s) => {
        const g = s.game;
        if (g.hints.nudgeInstall || g.stats.handCards < 40 || (g.current && !g.current.revealed) || s.ui.modal) return;
        if (!installWay()) return;
        s.markHint('nudgeInstall');
        s.toast({ icon: '📲', title: '可以把刮刮喵放到桌面', body: '「我的 › 设置」里添加到主屏幕，没网也能玩', tone: 'info' });
      }),
    [],
  );

  const stale = useStore((s) => s.ui.stale);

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
    leaveGiftRoute();
    setGiftCode(null);
    setTab(to);
  };

  return (
    <div className="app" ref={rootRef}>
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
