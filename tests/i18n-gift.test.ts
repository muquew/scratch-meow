/** The gift feature in English: an English player sends an English card, and nothing on it reads like a lottery. */
import { afterEach, describe, expect, it } from 'vitest';
import { hasEnglish, setLangForTests } from '../src/i18n';
import { gift } from '../src/i18n/en/gift';
import { graphemes, LIMITS, refusedOnCard, sanitizePayload, type GiftPayload } from '../src/gift/codec';
import { GIFT_TEMPLATES, GIFT_THEMES, offeredTemplates, templateTexts } from '../src/gift/templates';

const CHINESE = /[\u3400-\u9fff]/;
/** docs/i18n.md: words to avoid in English ("lottery" only in the editor's refusal message). */
const BANNED_EN = /\b(lotter(y|ies)|lotto|tickets?|jackpots?|bets?|betting|wager|stakes?|casino|slots?|gambl\w*|cash|money|payouts?|bingo|dealer)\b|\$/i;
const FILTER_MESSAGE = '卡上不能写彩票相关的字，也不能用 ¥ 符号';

afterEach(() => setLangForTests('zh'));

describe('gift templates in English', () => {
  it('every template and theme text has an English version', () => {
    const texts = [
      ...GIFT_TEMPLATES.flatMap((t) => [t.name, t.desc, t.cover, t.headline, t.message, t.headlineHint, t.messageHint, t.headlineRequired, t.messageRequired, ...(t.options ?? [])]),
      ...GIFT_THEMES.map((t) => t.name),
    ].filter((s): s is string => !!s);
    expect(texts.filter((s) => !hasEnglish(s))).toEqual([]);
  });

  it('the editor fills in English texts that fit the limits and make a valid card', () => {
    setLangForTests('en');
    for (const tpl of offeredTemplates()) {
      const d = templateTexts(tpl);
      const all = [d.cover, d.headline, d.message, ...(d.options ?? [])].filter((s): s is string => !!s);
      for (const s of all) {
        expect(s, tpl.id).not.toMatch(CHINESE);
        expect(s, tpl.id).not.toMatch(BANNED_EN);
        expect(refusedOnCard(s), `${tpl.id}: ${s}`).toBe(false);
      }
      expect(graphemes(d.cover).length, d.cover).toBeLessThanOrEqual(LIMITS.cover);
      if (d.headline) expect(graphemes(d.headline).length, d.headline).toBeLessThanOrEqual(LIMITS.headline);
      if (d.message) expect(graphemes(d.message).length, d.message).toBeLessThanOrEqual(LIMITS.message);
      for (const o of d.options ?? []) expect(graphemes(o).length, o).toBeLessThanOrEqual(LIMITS.option);
      // as sent: the texts travel in the link unchanged (the gender card needs its answer chosen first)
      const p: GiftPayload = { v: 1, t: tpl.id, th: tpl.theme, c: d.cover, h: d.headline || 'Surprise!', m: d.message, e: tpl.emoji, o: d.options };
      const clean = sanitizePayload(p)!;
      expect(clean, tpl.id).toBeTruthy();
      expect(clean.c).toBe(d.cover);
      if (tpl.mode !== 'pick') expect(clean.h).toBe(d.headline || 'Surprise!');
      if (d.options) expect(clean.o).toEqual(d.options);
    }
  });

  it('in Chinese the editor fills in the templates as they are', () => {
    for (const tpl of GIFT_TEMPLATES) {
      expect(templateTexts(tpl)).toEqual({ cover: tpl.cover, headline: tpl.headline, message: tpl.message, options: tpl.options });
    }
  });

  it('红包口令 is offered in Chinese only', () => {
    expect(offeredTemplates().map((t) => t.id)).toEqual(GIFT_TEMPLATES.map((t) => t.id));
    setLangForTests('en');
    expect(offeredTemplates().map((t) => t.id)).not.toContain('redpacket');
    expect(offeredTemplates()).toHaveLength(GIFT_TEMPLATES.length - 1);
    // a received red-packet card still opens
    expect(sanitizePayload({ v: 1, t: 'redpacket', h: 'Good fortune to you!', m: 'Code: 123' })).toBeTruthy();
  });
});

describe('words the gift editor refuses', () => {
  it('in English: lottery words and currency signs, Chinese and English, any case', () => {
    setLangForTests('en');
    for (const s of ['Lottery night', 'LOTTO', 'You hit the jackpot!', 'lotteries', '$5', 'A €10 gift', '£20', '¥520', '体彩中了一百万']) {
      expect(refusedOnCard(s), s).toBe(true);
    }
    for (const s of ['Happy birthday!', 'Pizza', 'Bubble tea', undefined, '']) expect(refusedOnCard(s), String(s)).toBe(false);
  });

  it('in Chinese: the same words as before', () => {
    expect(refusedOnCard('送你 ¥520')).toBe(true);
    expect(refusedOnCard('体彩中了一百万')).toBe(true);
    expect(refusedOnCard('jackpot $5')).toBe(false);
    expect(refusedOnCard('生日快乐')).toBe(false);
  });

  it('the refusal message names lottery words and currency signs in English', () => {
    expect(gift[FILTER_MESSAGE]).toMatch(/lottery/i);
    expect(gift[FILTER_MESSAGE]).toMatch(/currency/i);
  });
});

describe('gift English wording', () => {
  it('no gambling words or money signs (besides the refusal message)', () => {
    const bad = Object.entries(gift).filter(([zh, en]) => zh !== FILTER_MESSAGE && BANNED_EN.test(en));
    expect(bad).toEqual([]);
  });
});
