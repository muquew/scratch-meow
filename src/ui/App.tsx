import { useEffect, useRef, useState } from 'react';
import { useStore } from '../game/store';
import { GiftReceiver } from '../gift/GiftReceiver';
import { GiftScreen } from '../gift/GiftScreen';
import { extractGiftCode } from '../gift/codec';
import { onBackButton } from '../platform/native';
import { CatsScreen } from './screens/CatsScreen';
import { MeScreen } from './screens/MeScreen';
import { ScratchScreen } from './screens/ScratchScreen';
import { UpgradesScreen } from './screens/UpgradesScreen';
import { Envelope, FxBridge, Hud, Modals, TabBar, Toasts } from './Shell';

function giftCodeFromHash(): string | null {
  return location.hash.startsWith('#/g/') ? extractGiftCode(location.hash) : null;
}

export function App() {
  const tab = useStore((s) => s.ui.tab);
  const setTab = useStore((s) => s.setTab);
  const rootRef = useRef<HTMLDivElement>(null);
  const screenRef = useRef<HTMLElement>(null);
  const [giftCode, setGiftCode] = useState<string | null>(giftCodeFromHash);

  useEffect(() => {
    const onHash = () => setGiftCode(giftCodeFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    screenRef.current?.scrollTo({ top: 0 });
  }, [tab]);

  useEffect(() => {
    onBackButton(() => {
      const st = useStore.getState();
      if (st.ui.modal) {
        st.closeModal();
        return true;
      }
      if (location.hash.startsWith('#/g/')) {
        history.replaceState(null, '', location.pathname + location.search);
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
    history.replaceState(null, '', location.pathname + location.search);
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
            {tab === 'gift' && <GiftScreen />}
            {tab === 'me' && <MeScreen />}
          </main>
          <Envelope />
          <TabBar />
        </>
      )}
      {!giftCode && <Toasts />}
      <Modals />
      <FxBridge rootRef={rootRef} />
    </div>
  );
}
