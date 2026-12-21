/** Regression tests for the second bug-hunt round (code review, game playtest, gift-side QA). */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clipText, encodeGift, extractGiftCode, giftLinkProblem, graphemes, LIMITS, sanitizePayload, seedFromCode, tidyLines, type GiftPayload } from '../src/gift/codec';
import LZString from 'lz-string';
import { formatMultiplier } from '../src/game/format';
import * as L from '../src/game/logic';
import { seeded } from '../src/game/rng';
import { normalizeSave } from '../src/game/save';
import { useStore } from '../src/game/store';

const card: GiftPayload = { v: 1, t: 'birthday', th: 'sunset', c: '刮开有惊喜', h: '生日快乐！', m: '礼物在抽屉里' };
const code = encodeGift(card);
const SITE = 'https://muquew.github.io/scratch-meow/';

describe('links the way chat apps deliver them', () => {
  it('a real-site link whose "#" became %23 is read from the paste box (not "scratch-meow")', () => {
    expect(extractGiftCode(`${SITE}%23/g/${code}`)).toBe(code);
    expect(extractGiftCode(`快来刮：${SITE}%23/g/${code} 好玩吗`)).toBe(code);
  });

  it('fully or doubly escaped, with invisible characters, or broken at the "#/g/" itself', () => {
    expect(extractGiftCode(`${SITE}%23%2Fg%2F${code}`)).toBe(code);
    expect(extractGiftCode(`${SITE}%2523/g/${code}`)).toBe(code);
    const zw = `${SITE}#/g/${code.slice(0, 10)}\u200B${code.slice(10, 30)}\u2060${code.slice(30)}\u00AD`;
    expect(extractGiftCode(zw)).toBe(code);
    expect(extractGiftCode(`${SITE}\n#/g/${code}`)).toBe(code);
    expect(extractGiftCode(`${SITE}#/\ng/${code}`)).toBe(code);
  });

  it('a "+" that arrived as %2B or as a space still opens the same card', () => {
    const plus = Array.from({ length: 200 }, (_, i) => encodeGift({ ...card, m: `第 ${i} 张` })).find((c) => c.includes('+'))!;
    expect(plus).toBeDefined();
    expect(extractGiftCode(`${SITE}#/g/${plus.replace(/\+/g, '%2B')}`)).toBe(plus);
    expect(extractGiftCode(`#/g/${plus.replace(/\+/g, ' ')}`)).toBe(plus);
  });

  it('a bare code in other text: the longest run that is a card wins', () => {
    expect(extractGiftCode(`scratch-meow-card 口令 ${code}`)).toBe(code);
  });

  it('a link from a newer version says so, instead of "not copied completely"', () => {
    const newer = LZString.compressToEncodedURIComponent(JSON.stringify({ v: 2, t: 'birthday', h: '嗨' }));
    const unknownTemplate = LZString.compressToEncodedURIComponent(JSON.stringify({ v: 1, t: 'spaceship', h: '嗨' }));
    expect(giftLinkProblem(newer)).toBe('newer');
    expect(giftLinkProblem(unknownTemplate)).toBe('newer');
    expect(giftLinkProblem('nonsense-nonsense')).toBe('broken');
    expect(giftLinkProblem(code.slice(0, -5))).toBe('broken');
  });
});

describe('what a card can hold', () => {
  it('limits count characters as a person sees them: 12 emoji fit a name, a family emoji is never cut', () => {
    const family = '👨‍👩‍👧‍👦';
    expect(graphemes(family.repeat(3))).toHaveLength(3);
    expect(clipText('🎉'.repeat(20), LIMITS.name)).toBe('🎉'.repeat(12));
    expect(clipText(family.repeat(30), LIMITS.headline)).toBe(family.repeat(LIMITS.headline));
    const p = sanitizePayload({ ...card, to: '🎉'.repeat(12) });
    expect(p?.to).toBe('🎉'.repeat(12));
  });

  it('a message of empty lines stays a few lines (the card can not grow to several screens)', () => {
    const tall = tidyLines('a' + '\n'.repeat(60) + 'b\nc\nd\ne\nf\ng\nh\ni');
    expect(tall.split('\n').length).toBeLessThanOrEqual(6);
    expect(tall).toContain('i');
    const p = sanitizePayload({ ...card, m: '一\n\n\n\n\n\n\n\n二\n三\n四\n五\n六\n七\n八' });
    expect(p!.m!.split('\n').length).toBeLessThanOrEqual(6);
  });
});

describe('the 404 page', () => {
  function redirectFor(pathname: string): string {
    const html = readFileSync(new URL('../public/404.html', import.meta.url), 'utf8');
    const script = html.match(/<script>([\s\S]*?)<\/script>/)![1];
    let to = '';
    new Function('location', script)({ pathname, replace: (u: string) => (to = u) });
    return to;
  }
  it('repairs fully and doubly escaped links, and a "+" escaped as %2B', () => {
    expect(redirectFor(`/scratch-meow/%23%2Fg%2F${code}`)).toBe(`/scratch-meow/#/g/${code}`);
    expect(redirectFor(`/scratch-meow/%2523/g/${code}`)).toBe(`/scratch-meow/#/g/${code}`);
    expect(redirectFor('/scratch-meow/%23/g/AB%2BCD')).toBe('/scratch-meow/#/g/AB+CD');
  });
});

describe('store, round 2', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const fresh = () => {
    const st = useStore.getState();
    st.load(normalizeSave(null, Date.now()), Date.now());
    st.replaceAll(normalizeSave(null, Date.now()));
    useStore.setState((s) => {
      s.ui.modal = null;
      s.ui.queue = [];
      s.ui.tab = 'scratch';
    });
    return useStore.getState();
  };

  it('an opened 福袋 of another card type stays on show; picking another chip then puts it away', () => {
    const st = fresh();
    useStore.setState((s) => {
      s.game.tiers.forEach((t, i) => (t.unlocked = i < 4));
      s.game.manualTier = 2;
      s.game.current = L.makeCard(s.game, 4, 'daily', seeded(9), 3);
    });
    st.reveal();
    expect(useStore.getState().game.current?.revealed).toBe(true); // still the card on show
    expect(useStore.getState().game.manualTier).toBe(2); // the strip still shows the type picked before
    st.setManualTier(4); // the chip of the card's own type: it stays
    expect(useStore.getState().game.current).not.toBeNull();
    st.setManualTier(3); // a chip of another type: the finished card is put away
    expect(useStore.getState().game.current).toBeNull();
  });

  it('a card still being scratched is never put away by a chip', () => {
    const st = fresh();
    useStore.setState((s) => {
      s.game.tiers.forEach((t, i) => (t.unlocked = i < 4));
      s.game.coins = 1e9;
    });
    st.buyCard(1);
    st.setManualTier(3);
    expect(useStore.getState().game.current?.revealed).toBe(false);
  });

  it('a big-win dialog waits behind another dialog instead of being lost', () => {
    const st = fresh();
    useStore.setState((s) => {
      s.game.current = L.makeCard(s.game, 1, 'daily', seeded(5), 6);
    });
    st.openModal({ kind: 'about' });
    st.reveal();
    vi.advanceTimersByTime(1000);
    expect(useStore.getState().ui.modal?.kind).toBe('about');
    st.closeModal();
    expect(useStore.getState().ui.modal?.kind).toBe('bigwin');
  });

  it('the break note waits for a calm moment, not the tick right after a card opens', () => {
    const st = fresh();
    const now = Date.now();
    useStore.setState((s) => {
      s.settings.breakReminder = 30;
      s.ui.session.lastBreak = now - 31 * 60_000;
      s.game.lastRevealAt = now - 500;
    });
    st.tick(now + 200);
    expect(useStore.getState().ui.modal).toBeNull();
    st.tick(now + 4600);
    expect(useStore.getState().ui.modal?.kind).toBe('break');
  });

  it('the tutorial is remembered once seen; a reset shows it again', () => {
    const st = fresh();
    st.openModal({ kind: 'tutorial' });
    st.closeModal();
    expect(useStore.getState().game.hints.tutorial).toBe(true);
    st.resetAll();
    expect(useStore.getState().ui.modal?.kind).toBe('tutorial');
  });

  it('news waits while a gift card is open, and a tip about something already done is dropped', () => {
    const st = fresh();
    st.setHoldModals(true);
    st.toast({ icon: '🎁', title: '成就达成：收到惊喜', tone: 'gold' });
    let stillTrue = true;
    st.toast({ icon: '🐱', title: '可以雇第一只猫了', tone: 'good' }, () => stillTrue);
    vi.advanceTimersByTime(10_000);
    expect(useStore.getState().ui.toasts).toHaveLength(0); // nothing shown, nothing used up
    st.setHoldModals(false);
    expect(useStore.getState().ui.toasts.map((t) => t.title)).toEqual(['成就达成：收到惊喜']);
    stillTrue = false; // the player hired a cat meanwhile
    vi.advanceTimersByTime(3000);
    expect(useStore.getState().ui.toasts).toHaveLength(0);
  });

  it('the player\'s own cards are remembered beyond the list of 50, and after deleting', () => {
    const st = fresh();
    const r = { id: 'x', createdAt: 0, code, payload: card };
    st.addMadeGift(r);
    st.deleteMadeGift('x');
    expect(useStore.getState().gifts.made).toHaveLength(0);
    expect(useStore.getState().gifts.mine).toContain(String(seedFromCode(code)));
    // and through a save round trip, also for saves from before the list existed
    const back = normalizeSave({ gifts: { made: [r], received: [] } }, Date.now());
    expect(back.gifts.mine).toContain(String(seedFromCode(code)));
  });
});

describe('numbers as written', () => {
  it('multipliers keep two decimals while small, units when big', () => {
    expect(formatMultiplier(2.5678)).toBe('2.56');
    expect(formatMultiplier(1.5)).toBe('1.5');
    expect(formatMultiplier(3)).toBe('3');
    expect(formatMultiplier(6e11)).toBe('6000亿');
    expect(formatMultiplier(5.98e95)).toMatch(/e95$/);
  });
});
