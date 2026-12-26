/** Every text the code passes to t() has an English version. */
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EN } from '../src/i18n/en';
import { hasEnglish, setLangForTests, t } from '../src/i18n';

const files = execSync('git ls-files src', { encoding: 'utf8' })
  .split('\n')
  .filter((f) => /\.(ts|tsx)$/.test(f) && !f.startsWith('src/i18n/'));

/** Every t('…') / t("…") literal in the code (a template literal can't be a key: tests/i18n checks that too). */
function keys(): { file: string; key: string }[] {
  const out: { file: string; key: string }[] = [];
  for (const file of files) {
    const s = readFileSync(file, 'utf8');
    for (const m of s.matchAll(/\bt\(\s*(['"])((?:\\.|(?!\1).)*)\1/g)) out.push({ file, key: m[2].replace(/\\(['"\\])/g, '$1') });
  }
  return out;
}

describe('English', () => {
  it('every t() text has an English entry', () => {
    const missing = keys().filter(({ key }) => !hasEnglish(key));
    expect(missing.map((m) => `${m.file}: ${m.key}`)).toEqual([]);
  });

  it('no t() is given a template literal (it could never match a key)', () => {
    const bad: string[] = [];
    for (const file of files) {
      const s = readFileSync(file, 'utf8');
      for (const m of s.matchAll(/\bt\(\s*`/g)) bad.push(`${file}:${s.slice(0, m.index).split('\n').length}`);
    }
    expect(bad).toEqual([]);
  });

  it('English texts keep every {placeholder} of the Chinese one, and contain no Chinese', () => {
    const bad: string[] = [];
    for (const [zh, en] of Object.entries(EN)) {
      const ph = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
      if (ph(zh) !== ph(en)) bad.push(`placeholders: ${zh} → ${en}`);
      if (/[\u3400-\u9fff]/.test(en)) bad.push(`Chinese left: ${zh} → ${en}`);
    }
    expect(bad).toEqual([]);
  });

  it('fills placeholders and falls back to the Chinese text', () => {
    setLangForTests('en');
    expect(t('刮刮喵')).toBe('Scratch Meow');
    expect(t('不存在的字 {n}', { n: 3 })).toBe('不存在的字 3');
    setLangForTests('zh');
    expect(t('刮刮喵')).toBe('刮刮喵');
  });
});
