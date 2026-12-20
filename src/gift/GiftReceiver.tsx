import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useStore } from '../game/store';
import { fx } from '../engine/fx';
import { sfx } from '../engine/audio';
import { hapticSuccess } from '../platform/native';
import { Icon } from '../ui/components/Icon';
import { GiftCard, loadPick, savePick, seedFromCode } from './GiftCard';
import { decodeGift } from './codec';
import { templateById, themeById } from './templates';

/** Full-screen page a recipient sees when opening a gift link. Works without any game progress. */
export function GiftReceiver({ code, onExit }: { code: string; onExit(tab: 'gift' | 'scratch'): void }) {
  const payload = decodeGift(code);
  const addReceived = useStore((s) => s.addReceivedGift);
  const tapReveal = useStore((s) => s.settings.tapReveal);
  const made = useStore((s) => s.gifts.made.some((g) => g.code === code));
  const [round, setRound] = useState(0);
  // a 三选一 card opened again on this device shows the box chosen before (the sender's own preview never remembers)
  const [remembered] = useState(() => (payload && templateById(payload.t).mode === 'pick' && !made ? loadPick(code) : undefined));
  const [result, setResult] = useState<string | null | undefined>(remembered !== undefined ? null : undefined);
  // buttons that appear after a reveal ignore taps for a moment: the finger may still be scratching
  const [armed, setArmed] = useState(remembered !== undefined);
  const armTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => clearTimeout(armTimer.current), []);

  useEffect(() => {
    document.title = payload ? '你收到一张刮刮卡 · 刮刮喵' : '刮刮喵';
    return () => {
      document.title = '刮刮喵';
    };
  }, [payload]);

  if (!payload) {
    return (
      <main className="receiver" style={{ '--gift-bg': themeById('sunset').bg } as CSSProperties}>
        <h1 className="to">这张卡好像坏掉了</h1>
        <div className="sub">链接可能没复制完整。请让对方重新发一次。</div>
        <div className="actions">
          <button className="btn big primary block" onClick={() => onExit('scratch')}>
            去玩刮刮喵
          </button>
        </div>
      </main>
    );
  }

  const theme = themeById(payload.th);
  const tpl = templateById(payload.t);

  const onReveal = (choice: string | null) => {
    setResult(choice);
    setArmed(false);
    clearTimeout(armTimer.current);
    armTimer.current = window.setTimeout(() => setArmed(true), 700);
    sfx.win(4);
    hapticSuccess(true);
    const el = document.querySelector('[data-testid="gift-card"]')?.getBoundingClientRect();
    if (el) fx.confetti(el.left + el.width / 2, el.top + el.height / 2, 90, 1.3);
    fx.rain(80);
    if (!made) addReceived({ id: code, createdAt: Date.now(), code, payload, openedAt: Date.now() });
  };

  return (
    <main className="receiver" style={{ '--gift-bg': theme.bg } as CSSProperties} data-testid="receiver">
      <h1 className="to">{payload.fr ? `${payload.fr} 送你一张刮刮卡` : '你收到一张刮刮卡'}</h1>
      <div className="sub">
        {tpl.mode === 'random'
          ? '刮开看看老天怎么说'
          : tpl.mode === 'pick'
            ? remembered !== undefined
              ? '你已经选过了，这是你的选择'
              : '凭直觉选一个格子刮开，选定不能反悔'
            : '用手指把银色涂层刮开'}
      </div>
      <GiftCard
        payload={payload}
        round={round}
        onReveal={onReveal}
        tapReveal={tapReveal}
        seed={seedFromCode(code)}
        remembered={remembered}
        onPick={(slot) => {
          if (!made) savePick(code, slot);
        }}
      />
      <div className="actions">
        {result !== undefined && tpl.mode === 'random' && tpl.redraw && (
          <button
            className="btn big primary block"
            disabled={!armed}
            onClick={() => {
              setRound((r) => r + 1);
              setResult(undefined);
              setArmed(false);
            }}
          >
            <Icon name="refresh" /> 不服，再刮一次
          </button>
        )}
        {result !== undefined && (
          <button className="btn big block" disabled={!armed} onClick={() => onExit('gift')} data-testid="make-own">
            <Icon name="gift" /> 我也做一张送人
          </button>
        )}
        <button className="btn block" onClick={() => onExit('scratch')} style={{ background: 'rgba(255,255,255,.85)' }}>
          <Icon name="cat" /> 玩「刮刮喵」刮卡小游戏
        </button>
      </div>
      <div className="brand">刮刮喵 · 卡片内容只存在链接里</div>
    </main>
  );
}
