/** Nothing in the game reads like a lottery ticket or a gambling game. */
import { describe, expect, it } from 'vitest';
import { ACHIEVEMENTS, TALENTS, TIERS } from '../src/game/config';
import { generateLayout } from '../src/game/layouts';
import { seeded } from '../src/game/rng';
import { ruleText } from '../src/ui/components/Faces';
import { decodeGift, encodeGift, hasLotteryWords, sanitizePayload } from '../src/gift/codec';
import { GIFT_TEMPLATES } from '../src/gift/templates';

/** Words app stores and mini-game platforms single out (lottery names, gambling games, money signs). */
const BANNED = /彩票|福彩|体彩|刮刮乐|顶呱刮|开奖|兑奖|中奖号码|21点|二十一点|庄家|老虎机|宾果|比大小|赌|下注|筹码|[¥￥]|💴/u;

describe('no lottery or gambling words', () => {
  it('card names, slogans, talents, achievements and rules', () => {
    const texts = [
      ...TIERS.flatMap((t) => [t.name, t.slogan, ...t.symbols]),
      ...TALENTS.flatMap((t) => [t.name, t.desc]),
      ...ACHIEVEMENTS.flatMap((a) => [a.name, a.desc, a.icon]),
      ...TIERS.map((t) => ruleText(generateLayout(t.mechanic, 0, seeded(t.id)))),
    ];
    for (const t of texts) expect(t, t).not.toMatch(BANNED);
  });

  it('gift templates', () => {
    for (const t of GIFT_TEMPLATES) expect(JSON.stringify(t), t.id).not.toMatch(BANNED);
  });

  it('gift text: lottery names and ¥ are caught in the editor and blanked in a link made some other way', () => {
    expect(hasLotteryWords('体彩中了一百万')).toBe(true);
    expect(hasLotteryWords('送你 ¥520')).toBe(true);
    expect(hasLotteryWords('生日快乐')).toBe(false);
    const code = encodeGift({ v: 1, t: 'birthday', th: 'peach', c: '刮刮乐', h: '体彩头奖 ¥5000000', m: '去福彩站兑' } as never, 'lt01');
    const p = decodeGift(code)!;
    for (const s of [p.c, p.h, p.m]) expect(s).not.toMatch(/彩|刮刮乐|¥/);
    expect(p.h).toContain('头奖');
    expect(sanitizePayload({ v: 1, t: 'birthday', h: '生日快乐' })!.h).toBe('生日快乐');
  });
});
