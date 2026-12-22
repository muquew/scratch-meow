/** Regression tests for the third bug-hunt round (code review of round two, real-world testing). */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clipText, decodeGift, encodeGift, extractGiftCode, graphemes, LIMITS, sanitizePayload, type GiftPayload } from '../src/gift/codec';
import { catCost } from '../src/game/economy';
import { normalizeSave } from '../src/game/save';
import { useStore } from '../src/game/store';

const card: GiftPayload = { v: 1, t: 'newyear', th: 'red', c: '刮开有惊喜', h: '新年快乐！' };

describe('a card can not be made huge by stacking accents on one letter', () => {
  it('one "character" of thousands of combining marks is cut back to its letter', () => {
    const tower = 'a' + '\u0301'.repeat(50_000);
    expect(graphemes(tower)).toEqual(['a']);
    const p = sanitizePayload({ ...card, to: tower.repeat(12), fr: tower.repeat(12), m: tower.repeat(120) })!;
    expect(p.to!.length).toBeLessThanOrEqual(12 * 24);
    expect(p.m!.length).toBeLessThanOrEqual(120 * 24);
  });

  it('real emoji, even long ones, are left whole', () => {
    const family = '👨🏻‍👩🏻‍👧🏻‍👦🏻';
    expect(graphemes(family)).toEqual([family]);
    expect(clipText(family.repeat(20), LIMITS.name)).toBe(family.repeat(12));
  });
});

describe('every card made is its own link', () => {
  it('the same words made twice (by two people) are two links; both open the same card', () => {
    const a = encodeGift(card, 'ab12');
    const b = encodeGift(card, 'cd34');
    expect(a).not.toBe(b);
    expect(decodeGift(a)).toEqual(decodeGift(b));
    expect(decodeGift(a)?.h).toBe('新年快乐！');
    expect(extractGiftCode(`https://x.example/#/g/${a}`)).toBe(a);
  });
});

describe('the 404 page keeps what follows the code', () => {
  function redirectFor(pathname: string): string {
    const html = readFileSync(new URL('../public/404.html', import.meta.url), 'utf8');
    const script = html.match(/<script>([\s\S]*?)<\/script>/)![1];
    let to = '';
    new Function('location', script)({ pathname, replace: (u: string) => (to = u) });
    return to;
  }
  it('punctuation, an emoji or words glued after a %23-mangled code: the card still opens', () => {
    const code = encodeGift(card, 'zz99');
    for (const tail of ['。', '）', ',', '🎉', '快来刮']) {
      const to = redirectFor(`/scratch-meow/%23/g/${code}${encodeURIComponent(tail)}`);
      expect(to.startsWith('/scratch-meow/#/g/')).toBe(true);
      expect(extractGiftCode(to.slice('/scratch-meow/'.length))).toBe(code);
    }
  });
});

describe('a tip that waits its turn', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('is dropped unseen if it stops holding, and comes back once it holds again', () => {
    const st = useStore.getState();
    st.load(normalizeSave(null, Date.now()), Date.now());
    st.replaceAll(normalizeSave(null, Date.now()));
    const price = catCost(1, 0, 1);
    useStore.setState((s) => {
      s.game.hints.firstReveal = true;
      s.game.coins = price + 10; // the first cat is affordable…
    });
    st.toast({ icon: '🏅', title: '一条成就', tone: 'gold' }); // …while other news is up
    st.tick(Date.now() + 200);
    expect(useStore.getState().ui.toasts.map((t) => t.title)).toEqual(['一条成就']);
    useStore.setState((s) => {
      s.game.coins = 5; // spent on a card meanwhile
    });
    vi.advanceTimersByTime(3200);
    expect(useStore.getState().ui.toasts).toHaveLength(0); // dropped, unseen
    expect(useStore.getState().game.hints.nudgeCat).toBeUndefined(); // so not "seen"
    useStore.setState((s) => {
      s.game.coins = price * 5; // affordable again, still no cat
    });
    st.tick(Date.now() + 3600);
    expect(useStore.getState().ui.toasts.map((t) => t.title)).toEqual(['可以雇第一只猫了']);
    expect(useStore.getState().game.hints.nudgeCat).toBe(true);
  });
});

describe('invisible characters as a browser writes them into an address', () => {
  it('a link opened with a zero-width space (etc.) inside still reads the right code', () => {
    const code = encodeGift(card, 'zw01');
    for (const esc of ['%E2%80%8B', '%E2%81%A0', '%C2%AD', '%EF%BB%BF', '%e2%80%8c']) {
      expect(extractGiftCode(`#/g/${code.slice(0, 9)}${esc}${code.slice(9)}`)).toBe(code);
    }
  });
});
