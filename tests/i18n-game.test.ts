/** English for the game's own data and news, and the English 金喵集字 (Golden Words) card. */
import { afterEach, describe, expect, it } from 'vitest';
import { ACHIEVEMENTS, CHALLENGES, LEVEL_NAMES, PRIZE_MULTS, RISK_NAMES, TALENTS, TIERS, UPGRADES } from '../src/game/config';
import {
  BINGO_PATTERNS,
  BONUS_CHARS,
  completedWords,
  evaluateLayout,
  generateLayout,
  WORD_BANK,
  WORD_BANK_EN,
  WORD_COUNT,
  WORD_MINE,
  wordsFit,
} from '../src/game/layouts';
import { formatDuration } from '../src/game/format';
import * as L from '../src/game/logic';
import { seeded, shuffle } from '../src/game/rng';
import { normalizeSave } from '../src/game/save';
import { initialState } from '../src/game/state';
import { useStore } from '../src/game/store';
import { hasEnglish, setLangForTests, t } from '../src/i18n';
import { common } from '../src/i18n/en/common';
import { game } from '../src/i18n/en/game';

const T0 = 1_700_000_000_000;

afterEach(() => setLangForTests('zh'));

/** Every text of config.ts / layouts.ts that the player sees (shown with t() where it appears). */
const DATA_TEXTS = [
  ...TIERS.flatMap((d) => [d.name, d.slogan, d.cat.breed]),
  ...UPGRADES.flatMap((u) => [u.name, u.desc]),
  ...TALENTS.flatMap((d) => [d.name, d.desc]),
  ...ACHIEVEMENTS.flatMap((a) => [a.name, a.desc]),
  ...CHALLENGES.flatMap((c) => [c.name, c.rule, c.reward]),
  ...LEVEL_NAMES,
  ...Object.values(RISK_NAMES),
  ...BINGO_PATTERNS.map((p) => p.name),
  ...BONUS_CHARS,
];

/** The English counterpart of not-lottery.test.ts (docs/i18n.md › words to avoid). */
const BANNED_EN = /\b(lottery|lotto|tickets?|jackpots?|bets?|betting|wagers?|stakes?|casinos?|slots?|blackjack|bingo|dealers?|gambl\w*|cash|money|payouts?)\b|\$/i;

describe('English for the game data', () => {
  it('every data text shown to the player has an English entry', () => {
    expect(DATA_TEXTS.filter((x) => !hasEnglish(x))).toEqual([]);
  });

  it('and reads in English: no Chinese left, no lottery or gambling words', () => {
    setLangForTests('en');
    const english = [...DATA_TEXTS.map((x) => t(x)), ...Object.values(game), ...WORD_BANK_EN];
    expect(english.filter((x) => /[\u3400-\u9fff]/.test(x))).toEqual([]);
    expect(english.filter((x) => BANNED_EN.test(x))).toEqual([]);
  });

  it('keeps the fixed terms of common.ts (no key redefined)', () => {
    expect(Object.keys(game).filter((k) => k in common)).toEqual([]);
  });

  it('the bonus game characters and card names read as agreed', () => {
    setLangForTests('en');
    expect(BONUS_CHARS.map((c) => t(c))).toEqual(['WIN', 'LUCK', 'JOY', 'GOLD', 'STAR']);
    expect(TIERS.map((d) => t(d.name))).toContain('Golden Words');
  });
});

describe('the English word card (金喵集字)', () => {
  it('a bank of 36 different three-letter words in capitals', () => {
    expect(new Set(WORD_BANK_EN).size).toBe(WORD_BANK_EN.length);
    expect(WORD_BANK_EN.length).toBeGreaterThanOrEqual(WORD_BANK.length);
    for (const w of WORD_BANK_EN) expect(w).toMatch(/^[A-Z]{3}$/);
  });

  it('every level 0..7, 3000 faces each: 7 words of the bank, 15 different letters, exactly that many words made', () => {
    setLangForTests('en');
    const bank = new Set(WORD_BANK_EN);
    const rng = seeded(2024);
    const bad: string[] = [];
    for (let level = 0; level < PRIZE_MULTS.length; level++) {
      for (let i = 0; i < 3000; i++) {
        const l = generateLayout('words', level, rng); // throws if no face could be found
        if (l.kind !== 'words') throw new Error('not a words face');
        const ok =
          l.words.length === WORD_COUNT &&
          new Set(l.words).size === WORD_COUNT &&
          l.words.every((w) => bank.has(w)) &&
          l.mine.length === WORD_MINE &&
          new Set(l.mine).size === WORD_MINE &&
          l.mine.every((ch) => /^[A-Z]$/.test(ch)) &&
          completedWords(l.words, l.mine).length === level &&
          evaluateLayout(l) === PRIZE_MULTS[level];
        if (!ok) bad.push(`level ${level}: ${l.words.join(' ')} / ${l.mine.join('')}`);
      }
    }
    expect(bad).toEqual([]);
  }, 30_000);

  it('the words are drawn the same way whatever the result: every draw can show every result', () => {
    // 7 words with more than 15 letters between them can't all be made: such a draw is drawn again
    expect(wordsFit(['CAT', 'HUG', 'JOY', 'FIN', 'BED', 'MEW', 'PAL'])).toBe(false);
    expect(wordsFit(['CAT', 'MAT', 'TEA', 'PET', 'CAP', 'MAP', 'PAL'])).toBe(true);
    const rng = seeded(7);
    // every Chinese draw fits as it is (its faces are unchanged); the English draws that are kept fit
    for (let i = 0; i < 3000; i++) expect(wordsFit(shuffle(rng, [...WORD_BANK]).slice(0, WORD_COUNT))).toBe(true);
    setLangForTests('en');
    for (let i = 0; i < 2000; i++) {
      const l = generateLayout('words', i % 8, rng);
      if (l.kind === 'words') expect(wordsFit(l.words)).toBe(true);
    }
  });

  it('follows the language: Chinese words in Chinese', () => {
    const l = generateLayout('words', 3, seeded(5));
    if (l.kind !== 'words') throw new Error('not a words face');
    expect(l.words.every((w) => WORD_BANK.includes(w))).toBe(true);
  });

  it('a card printed in either language survives a save and reload in either language', () => {
    const base = L.buyCard(initialState(T0), 1, seeded(1))!;
    for (const printed of ['en', 'zh'] as const) {
      setLangForTests(printed);
      const layout = generateLayout('words', 4, seeded(11));
      const card = { ...base, uid: `w-${printed}`, tier: 11, level: 4, layout };
      for (const loading of ['en', 'zh'] as const) {
        setLangForTests(loading);
        const s = normalizeSave(JSON.parse(JSON.stringify({ game: { current: card, pending: [card] } })), T0);
        expect(s.game.current?.layout).toEqual(layout);
        expect(s.game.pending.map((c) => c.layout)).toEqual([layout]);
      }
    }
    // still checked: a broken face is dropped
    const bad = { ...base, uid: 'bad', tier: 11, layout: { kind: 'words', words: ['CATS', 'NAP'], mine: ['C'] } };
    expect(normalizeSave({ game: { pending: [bad] } }, T0).game.pending).toEqual([]);
  });
});

describe('English game texts', () => {
  it('durations', () => {
    expect(formatDuration(7500)).toBe('2 小时 5 分');
    setLangForTests('en');
    expect(formatDuration(7500)).toBe('2 h 5 min');
    expect(formatDuration(65)).toBe('1 min 5 s');
    expect(formatDuration(9)).toBe('9 s');
  });

  it('news from the store', () => {
    setLangForTests('en');
    const st = useStore.getState();
    const save = normalizeSave(null, T0);
    save.game.coins = 1e6;
    save.game.hints.firstReveal = true;
    st.load(save, T0);
    st.setHoldModals(false);
    useStore.setState((s) => ({ ui: { ...s.ui, toasts: [] } }));
    useStore.getState().tick(T0 + 100);
    expect(useStore.getState().ui.toasts[0]).toMatchObject({ title: 'You can hire your first cat', body: 'On the Cats tab' });
    useStore.setState((s) => ({ ui: { ...s.ui, toasts: [] } }));
    useStore.getState().unlockTier(2);
    expect(useStore.getState().ui.toasts[0]).toMatchObject({ title: `New card: ${t('幸运号码')}`, body: 'Match to win' });
  });
});

describe('English number style', () => {
  it('writes thousands with a comma below 10,000 (Chinese style unchanged)', async () => {
    const { formatNumber } = await import('../src/game/format');
    expect(formatNumber(5000, 'en')).toBe('5,000');
    expect(formatNumber(1250, 'en')).toBe('1,250');
    expect(formatNumber(999, 'en')).toBe('999');
    expect(formatNumber(12345, 'en')).toBe('12.34K');
    expect(formatNumber(5000, 'cn')).toBe('5000');
  });
});
