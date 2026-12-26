import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useStore } from '../game/store';
import { fx } from '../engine/fx';
import { sfx } from '../engine/audio';
import { hapticSuccess } from '../platform/native';
import { Icon } from '../ui/components/Icon';
import { GiftCard, loadPick, savePick, seedFromCode } from './GiftCard';
import { setReturnToShare } from './GiftScreen';
import { decodeGift, giftLinkProblem } from './codec';
import { headInk, templateById, themeById } from './templates';
import { t } from '../i18n';

const previewSeed = Math.floor(Math.random() * 2 ** 31);

/** Full-screen page a recipient sees when opening a gift link. Works without any game progress. */
export function GiftReceiver({ code, onExit }: { code: string; onExit(tab: 'gift' | 'scratch'): void }) {
  const payload = decodeGift(code);
  const addReceived = useStore((s) => s.addReceivedGift);
  const tapReveal = useStore((s) => s.settings.tapReveal);
  // the player's own card (on the list, or made here earlier and since dropped or deleted): a preview
  const listed = useStore((s) => s.gifts.made.some((g) => g.code === code));
  const made = useStore((s) => listed || s.gifts.mine.includes(String(seedFromCode(code))));
  const [round, setRound] = useState(0);
  // a 三选一 card opened again on this device shows the box chosen before (the sender's own preview never remembers)
  const [remembered] = useState(() => (payload && templateById(payload.t).mode === 'pick' && !made ? loadPick(code) : undefined));
  const [result, setResult] = useState<string | null | undefined>(remembered !== undefined ? null : undefined);
  // buttons that appear after a reveal ignore taps for a moment: the finger may still be scratching
  const [armed, setArmed] = useState(remembered !== undefined);
  const armTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => clearTimeout(armTimer.current), []);

  const record = () => {
    if (payload && !made) addReceived({ id: code, createdAt: Date.now(), code, payload, openedAt: Date.now() });
  };
  // a 三选一 card counts as received once a box is chosen, even if that box is never scratched open
  // (also for a choice made on this device before)
  useEffect(() => {
    if (remembered !== undefined) record();
    // once, when the page opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    document.title = payload ? t('你收到一张刮刮卡 · 刮刮喵') : t('刮刮喵');
    return () => {
      document.title = t('刮刮喵');
    };
  }, [payload]);

  if (!payload) {
    return (
      <main className="receiver" style={{ '--gift-bg': themeById('sunset').bg, '--gift-head': headInk(themeById('sunset')), '--gift-head-shadow': 'none' } as CSSProperties}>
        {giftLinkProblem(code) === 'newer' ? (
          <>
            <h1 className="to">{t('这张卡要新版刮刮喵才能打开')}</h1>
            <div className="sub" data-testid="gift-newer">
              {t('它是用更新的版本做的。更新刮刮喵（网页版刷新一下就好）后，再点一次链接。')}
            </div>
          </>
        ) : (
          <>
            <h1 className="to">{t('这张卡好像坏掉了')}</h1>
            <div className="sub">{t('链接可能没复制完整。请让对方重新发一次。')}</div>
          </>
        )}
        <div className="actions">
          <button className="btn big primary block" onClick={() => onExit('scratch')}>
            {t('去玩刮刮喵')}
          </button>
        </div>
      </main>
    );
  }

  const theme = themeById(payload.th);
  const tpl = templateById(payload.t);
  // the sender's own copy is a preview: its random draw / box order is not the link's, so trying
  // it can't tell the sender (or let them steer) what the friend will get
  const seed = made ? previewSeed : seedFromCode(code);
  const sub =
    made
      ? tpl.mode === 'fixed'
        ? t('预览：TA 打开后看到的就是这样')
        : t('预览：随机结果和格子顺序以对方那边为准')
      : tpl.mode === 'random'
        ? tapReveal
          ? t('轻点卡面，看看老天怎么说')
          : t('刮开看看老天怎么说')
        : tpl.mode === 'pick'
          ? remembered !== undefined
            ? t('你已经选过了，这是你的选择')
            : tapReveal
              ? t('凭直觉点开一个格子，选定不能反悔')
              : t('凭直觉选一个格子刮开，选定不能反悔')
          : tapReveal
            ? t('轻点卡面揭晓')
            : t('用手指把涂层刮开');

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
    record();
  };

  return (
    <main
      className="receiver"
      style={{ '--gift-bg': theme.bg, '--gift-head': headInk(theme), '--gift-head-shadow': headInk(theme) === '#ffffff' ? undefined : 'none' } as CSSProperties}
      data-testid="receiver"
    >
      <h1 className="to">{payload.fr ? t('{fr} 送你一张刮刮卡', { fr: payload.fr }) : t('你收到一张刮刮卡')}</h1>
      <div className="sub" data-testid="receiver-sub">
        {sub}
      </div>
      <GiftCard
        payload={payload}
        round={round}
        onReveal={onReveal}
        tapReveal={tapReveal}
        seed={seed}
        remembered={remembered}
        onPick={(slot) => {
          if (made) return;
          savePick(code, slot);
          record();
        }}
      />
      <div className="actions">
        {listed && (
          <button
            className="btn big primary block"
            data-testid="back-to-share"
            onClick={() => {
              setReturnToShare(code);
              onExit('gift');
            }}
          >
            <Icon name="back" /> {t('回到分享页')}
          </button>
        )}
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
            <Icon name="refresh" /> {t('不服，再刮一次')}
          </button>
        )}
        {result !== undefined && !made && (
          <button className="btn big block" disabled={!armed} onClick={() => onExit('gift')} data-testid="make-own">
            <Icon name="gift" /> {t('我也做一张送人')}
          </button>
        )}
        <button className="btn block light" onClick={() => onExit('scratch')}>
          <Icon name="cat" /> {t('玩「刮刮喵」刮卡小游戏')}
        </button>
      </div>
      <div className="brand">{t('刮刮喵 · 卡片内容只存在链接里')}</div>
    </main>
  );
}
