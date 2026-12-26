import { describe, expect, it } from 'vitest';
import LZString from 'lz-string';
import { exportCode, importCode, normalizeSave, parseSave, serialize } from '../src/game/save';
import { initialState } from '../src/game/state';
import { formatDuration, formatNumber } from '../src/game/format';
import { decodeGift, encodeGift, extractGiftCode, giftLink, sanitizePayload, type GiftPayload } from '../src/gift/codec';
import { GIFT_TEMPLATES } from '../src/gift/templates';
import { buyCard } from '../src/game/logic';
import { seeded } from '../src/game/rng';

const T0 = 1_700_000_000_000;

describe('save files', () => {
  it('round-trips a game in progress', () => {
    const save = normalizeSave(null, T0);
    save.game.coins = 12345;
    save.game.tiers[1].unlocked = true;
    save.game.tiers[1].cats = 7;
    buyCard(save.game, 1, seeded(1));
    const back = parseSave(serialize(save), T0);
    expect(back.game.coins).toBe(save.game.coins);
    expect(back.game.tiers[1].cats).toBe(7);
    expect(back.game.current?.uid).toBe(save.game.current?.uid);
  });

  it('repairs damaged or missing fields instead of crashing', () => {
    const bad = {
      game: { coins: 'lots', tiers: [{ unlocked: false, cats: -4 }, null], upgrades: { luck: NaN, gild: 2 }, current: { nope: true }, manualTier: 9 },
      settings: { sound: false },
    };
    const s = normalizeSave(bad, T0);
    expect(s.game.coins).toBe(initialState(T0).coins);
    expect(s.game.tiers[0].unlocked).toBe(true);
    expect(s.game.tiers[0].cats).toBe(0);
    expect(s.game.upgrades.luck).toBe(0);
    expect(s.game.upgrades.gild).toBe(2);
    expect(s.game.current).toBeNull();
    expect(s.game.manualTier).toBe(1);
    expect(s.settings.sound).toBe(false);
    expect(s.settings.numberFormat).toBe('cn');
  });

  it('export / import codes move progress between devices', () => {
    const save = normalizeSave(null, T0);
    save.game.fu = 42;
    const code = exportCode(save);
    expect(code.startsWith('GGM1:')).toBe(true);
    expect(importCode(code, T0)?.game.fu).toBe(42);
    expect(importCode('GGM1:garbage', T0)).toBeNull();
    expect(importCode('hello', T0)).toBeNull();
  });
});

describe('gift links', () => {
  const sample: GiftPayload = { v: 1, t: 'birthday', th: 'rose', to: '小雨', fr: '阿杰', c: '寿星专属', h: '生日快乐！', m: '今晚火锅我请', e: '🎂' };

  it('round-trips every template', () => {
    for (const t of GIFT_TEMPLATES) {
      const p: GiftPayload = { v: 1, t: t.id, th: t.theme, c: t.cover, h: t.headline || '惊喜', m: t.message, e: t.emoji, o: t.options };
      const clean = sanitizePayload(p)!;
      expect(clean).toBeTruthy();
      expect(decodeGift(encodeGift(clean))).toEqual(clean);
    }
    expect(decodeGift(encodeGift(sample))).toEqual(sanitizePayload(sample));
  });

  it('rejects broken or hostile payloads and clips long text', () => {
    expect(decodeGift('not-a-code')).toBeNull();
    expect(sanitizePayload({ v: 2, t: 'birthday', h: 'x' })).toBeNull();
    expect(sanitizePayload({ v: 1, t: 'nope', h: 'x' })).toBeNull();
    expect(sanitizePayload({ v: 1, t: 'birthday', h: '' })).toBeNull();
    expect(sanitizePayload({ v: 1, t: 'food', o: ['only one'] })).toBeNull();
    // limits count Chinese characters; a Latin letter takes half the room, so English gets twice as many
    const long = sanitizePayload({ ...sample, m: 'x'.repeat(5000), h: '<img src=x onerror=alert(1)>' + 'y'.repeat(100) })!;
    expect(long.m!.length).toBe(240);
    expect(long.h!.length).toBeLessThanOrEqual(48); // React renders text, never HTML; length is bounded too
    expect(sanitizePayload({ ...sample, m: '字'.repeat(500) })!.m!.length).toBe(120);
    expect(sanitizePayload({ ...sample, m: '😀'.repeat(500) })!.m!.length).toBe(240); // 120 emoji (2 code units each)
    const weird = sanitizePayload({ ...sample, th: 'neon' })!;
    expect(weird.th).toBe('sunset');
  });

  it('finds the code in links, share messages and bare codes', () => {
    const code = encodeGift(sample);
    const link = giftLink('https://example.com/app/', code);
    expect(link).toBe(`https://example.com/app/#/g/${code}`);
    expect(extractGiftCode(link)).toBe(code);
    expect(extractGiftCode(`小雨，我给你做了一张刮刮卡🎁 打开链接：\n${link}`)).toBe(code);
    expect(extractGiftCode(`guaguamiao://g/${code}`)).toBe(code);
    expect(extractGiftCode(code)).toBe(code);
    expect(extractGiftCode('   ')).toBeNull();
  });

  it('keeps links short by leaving out template defaults', () => {
    const tpl = GIFT_TEMPLATES[0];
    const p: GiftPayload = { v: 1, t: tpl.id, th: tpl.theme, c: tpl.cover, h: '生日快乐！', e: tpl.emoji };
    const withDefaults = encodeGift(p);
    const json = JSON.stringify(p);
    expect(withDefaults.length).toBeLessThan(json.length);
    expect(decodeGift(withDefaults)).toEqual(sanitizePayload(p));
  });
});

describe('number formatting', () => {
  it('uses Chinese units by default', () => {
    expect(formatNumber(0)).toBe('0');
    expect(formatNumber(12.34)).toBe('12.3');
    expect(formatNumber(9999)).toBe('9999');
    expect(formatNumber(12345)).toBe('1.234万');
    expect(formatNumber(1.5e8)).toBe('1.5亿');
    expect(formatNumber(3e12)).toBe('3万亿');
    expect(formatNumber(2.5e17)).toBe('25亿亿');
    expect(formatNumber(-12345)).toBe('-1.234万');
    expect(formatNumber(2e21)).toBe('2e21');
  });
  it('never drops the zeros of a whole number (1000万 is not 1万)', () => {
    expect(formatNumber(1e7)).toBe('1000万');
    expect(formatNumber(1.26e7)).toBe('1260万');
    expect(formatNumber(5e7)).toBe('5000万');
    expect(formatNumber(1e11)).toBe('1000亿');
    expect(formatNumber(1.5e11)).toBe('1500亿');
    expect(formatNumber(5e11)).toBe('5000亿');
    expect(formatNumber(1e15)).toBe('1000万亿');
    expect(formatNumber(10_000)).toBe('1万');
    expect(formatNumber(100_000)).toBe('10万');
    expect(formatNumber(1500)).toBe('1500');
    expect(formatNumber(20_000_000, 'en')).toBe('20M');
    expect(formatNumber(100e9, 'en')).toBe('100B');
    expect(formatNumber(1000e9, 'en')).toBe('1T');
    expect(formatNumber(5e9, 'sci')).toBe('5e9');
  });
  it('never rounds up into the next unit', () => {
    expect(formatNumber(99999999.99999)).toBe('9999万');
    expect(formatNumber(999_999_999_999, 'sci')).toBe('9.99e11');
    expect(formatNumber(999_999.9999, 'en')).toBe('999.9K');
  });
  it('rounds every price exactly: tier prices print as they are charged', () => {
    for (let t = 0; t < 12; t++) {
      const p = 5 * 10 ** t;
      const shown = formatNumber(p);
      const [, num, unit] = shown.match(/^([\d.]+)(.*)$/)!;
      const mult = { '': 1, 万: 1e4, 亿: 1e8, 万亿: 1e12, 亿亿: 1e16 }[unit]!;
      expect(Number(num) * mult).toBeCloseTo(p, -Math.floor(Math.log10(p)) + 3);
    }
  });
  it('supports K/M and scientific', () => {
    expect(formatNumber(12345, 'en')).toBe('12.34K');
    expect(formatNumber(2.5e9, 'en')).toBe('2.5B');
    expect(formatNumber(123456, 'sci')).toBe('1.23e5');
    expect(formatNumber(1e60)).toMatch(/e60$/);
  });
  it('formats durations', () => {
    expect(formatDuration(42)).toBe('42 秒');
    expect(formatDuration(125)).toBe('2 分 5 秒');
    expect(formatDuration(3 * 3600 + 120)).toBe('3 小时 2 分');
  });
});

describe('a sent card draws the same answer for everyone', () => {
  it('the draw is fixed by the link: reopening never rerolls it', async () => {
    const { seedFromCode } = await import('../src/gift/GiftCard');
    const a = encodeGift({ v: 1, t: 'lottery', th: 'sky', c: '谁洗碗？', o: ['我洗碗', '你洗碗', '一起洗', '明天再说'] } as GiftPayload);
    expect(seedFromCode(a)).toBe(seedFromCode(a));
    const other = encodeGift({ v: 1, t: 'lottery', th: 'sky', c: '谁洗碗？', o: ['我洗碗', '你洗碗', '一起洗', '明天洗'] } as GiftPayload);
    expect(seedFromCode(other)).not.toBe(seedFromCode(a));
  });
});

describe('三选一 links', () => {
  it('need exactly three boxes and carry no headline', () => {
    expect(sanitizePayload({ v: 1, t: 'pick3', o: ['a', 'b'] })).toBeNull();
    expect(sanitizePayload({ v: 1, t: 'pick3', o: ['a', ' ', 'b'] })).toBeNull();
    const p = sanitizePayload({ v: 1, t: 'pick3', h: '偷偷写的大字', o: ['a', 'b', 'c', 'd'] })!;
    expect(p.o).toEqual(['a', 'b', 'c']);
    expect(p.h).toBeUndefined();
    expect(decodeGift(encodeGift(p))).toEqual(p);
  });
});

describe('damaged links', () => {
  const p = sanitizePayload({ v: 1, t: 'redpacket', h: '恭喜发财', m: '口令：天天开心' })!;
  const code = encodeGift(p);

  it('a link with one character changed never shows altered text', () => {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+-$';
    let altered = 0;
    for (let i = 0; i < code.length; i++) {
      for (const ch of alphabet) {
        if (ch === code[i]) continue;
        const d = decodeGift(code.slice(0, i) + ch + code.slice(i + 1));
        if (d && JSON.stringify(d) !== JSON.stringify(p)) altered++;
      }
    }
    expect(altered).toBe(0);
  });

  it('links made before the check value still open', () => {
    const old = LZString.compressToEncodedURIComponent(JSON.stringify({ v: 1, t: 'birthday', h: '生日快乐！' }));
    expect(decodeGift(old)?.h).toBe('生日快乐！');
  });

  it('a link broken across lines by a chat app is joined back up', () => {
    const cut = `快来刮：https://example.com/app/#/g/${code.slice(0, 20)}\n${code.slice(20)}\n好玩吗`;
    expect(extractGiftCode(cut)).toBe(code);
  });

  it('text after a link never changes which card it is (same code, same draw and choice)', () => {
    const link = `https://example.com/app/#/g/${code}`;
    for (const tail of ['\nok', ' ok', 'ok', '\n收到了吗', '\nhaha123', '-ok', '$x']) {
      expect(extractGiftCode(link + tail)).toBe(code);
    }
    expect(extractGiftCode(`${code}\nok`)).toBe(code);
  });
});
