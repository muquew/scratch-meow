/**
 * In English, no Chinese is left anywhere a player can see: every screen, every card type, every
 * dialog, the gift editor for every template and a gift card as the friend sees it. (Kept on purpose:
 * the language picker's 中文 option and its bilingual label, and decorative glyphs marked data-glyph.)
 */
import { expect, test, type Page } from '@playwright/test';
import { TIERS, CHALLENGES } from '../src/game/config';
import { fixture, store } from './helpers';

const ALLOWED = new Set(['中文', '语言 · Language']);

async function bootEnglish(page: Page, save?: object, path = '/') {
  await page.addInitScript((s) => {
    if (!sessionStorage.getItem('e2e-seeded')) {
      sessionStorage.setItem('e2e-seeded', '1');
      localStorage.clear();
      if (s) localStorage.setItem('guaguamiao.save', s);
    }
    localStorage.setItem('guaguamiao.lang', 'en');
  }, save ? JSON.stringify(save) : null);
  await page.goto(path);
  await page.waitForFunction(() => !!(window as unknown as { __store?: unknown }).__store);
}

/** Chinese text a player could see (text, aria-label, placeholder, title), with where it is. */
async function chinese(page: Page, where: string): Promise<string[]> {
  const found = await page.evaluate(() => {
    const out: string[] = [];
    const han = /[\u3400-\u9fff]/;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const n = walker.currentNode;
      const el = n.parentElement;
      const text = (n.textContent ?? '').trim();
      if (!el || !han.test(text) || el.closest('[data-glyph], script, style, noscript')) continue;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (!r.width || !r.height || cs.visibility === 'hidden' || cs.display === 'none') continue;
      out.push(text.slice(0, 60));
    }
    for (const el of document.querySelectorAll('[aria-label], [placeholder], [title]')) {
      if (el.closest('[data-glyph]')) continue;
      for (const a of ['aria-label', 'placeholder', 'title']) {
        const v = el.getAttribute(a);
        if (v && han.test(v)) out.push(`${a}=${v.slice(0, 60)}`);
      }
    }
    if (han.test(document.title)) out.push(`title=${document.title}`);
    return out;
  });
  return found.filter((s) => !ALLOWED.has(s)).map((s) => `${where}: ${s}`);
}

async function closeDialogs(page: Page) {
  for (let i = 0; i < 8 && (await page.getByRole('dialog').count()); i++) {
    await page.locator('.modal .actions .btn').first().click();
    await page.waitForTimeout(150);
  }
}

function lateSave() {
  const save = fixture('lategame');
  for (const t of save.game.tiers) t.unlocked = true;
  save.game.coins = 1e40;
  save.game.current = null;
  save.game.pending = [];
  save.settings = { ...(save.settings ?? {}), numberFormat: 'en' };
  return save;
}

test.describe('English', () => {
  test.beforeEach(({ browserName }, info) => {
    void browserName;
    test.skip(info.project.name !== 'android-phone', 'one phone is enough');
  });

  test('a new player: tutorial, first card, every tab', async ({ page }) => {
    await bootEnglish(page);
    expect(await page.evaluate(() => document.documentElement.lang)).toBe('en');
    const left: string[] = [];
    await expect(page.getByRole('dialog')).toBeVisible();
    left.push(...(await chinese(page, 'tutorial')));
    await closeDialogs(page);
    await page.getByTestId('buy-card').click();
    await page.waitForTimeout(800);
    left.push(...(await chinese(page, 'first card')));
    for (const tab of ['cats', 'upgrades', 'gift', 'me']) {
      await page.getByTestId(`tab-${tab}`).click();
      await page.waitForTimeout(300);
      left.push(...(await chinese(page, `new player ${tab}`)));
    }
    expect(left).toEqual([]);
  });

  test('every card type, scratched and with its rules', async ({ page }) => {
    await bootEnglish(page, lateSave());
    await closeDialogs(page);
    const left: string[] = [];
    for (const def of TIERS) {
      await store(page, `(s) => { s.setState((x) => ({ game: { ...x.game, current: null, pending: [] } })); s.getState().setManualTier(${def.id}); s.getState().buyCard(${def.id}); }`);
      await expect(page.locator(`[data-testid=game-card][data-tier="${def.id}"]`)).toBeVisible();
      await page.waitForTimeout(500);
      left.push(...(await chinese(page, `${def.id} before`)));
      await page.locator('[data-testid=game-card] [data-testid=scratch-cover]').focus();
      await page.keyboard.press('Enter');
      await page.waitForTimeout(1200);
      left.push(...(await chinese(page, `${def.id} revealed`)));
      await closeDialogs(page);
      await page.getByTestId('rules-btn').click();
      left.push(...(await chinese(page, `${def.id} rules`)));
      await closeDialogs(page);
    }
    expect(left).toEqual([]);
  });

  test('every screen and segment of a player further on', async ({ page }) => {
    await bootEnglish(page, lateSave());
    await closeDialogs(page);
    const left: string[] = [];
    await page.getByTestId('tab-cats').click();
    left.push(...(await chinese(page, 'cats')));
    await page.getByTestId('tab-upgrades').click();
    left.push(...(await chinese(page, 'upgrades')));
    await page.getByTestId('seg-prestige').click();
    left.push(...(await chinese(page, 'prestige')));
    await page.getByTestId('tab-me').click();
    for (const seg of await page.locator('.seg button').all()) {
      await seg.click();
      await page.waitForTimeout(200);
      left.push(...(await chinese(page, `me ${await seg.innerText()}`)));
    }
    expect(left).toEqual([]);
  });

  test('every dialog', async ({ page }) => {
    await bootEnglish(page, lateSave());
    await closeDialogs(page);
    const left: string[] = [];
    const now = Date.now();
    const modals: [string, string][] = [
      ['offline', `{ kind: 'offline', report: { seconds: 7200, elapsed: 30000, earned: 123456 } }`],
      ['prestige', `{ kind: 'prestige' }`],
      ['reward coins', `{ kind: 'reward', reward: { kind: 'coins', amount: 5000 } }`],
      ['reward frenzy', `{ kind: 'reward', reward: { kind: 'frenzy', seconds: 30 } }`],
      ['bigwin', `{ kind: 'bigwin', summary: { uid: 'x', tier: 3, kind: 'normal', level: 6, units: 100, base: 50000, bonus: 2, prize: 100000, cheer: 0, manual: 2, combo: 3, comboMult: 1.2, kindMult: 1, payout: 240000 } }`],
      ['export', `{ kind: 'export' }`],
      ['import', `{ kind: 'import' }`],
      ['reset', `{ kind: 'reset' }`],
      ['about', `{ kind: 'about' }`],
      ['break', `{ kind: 'break', minutes: 60 }`],
      ['ending', `{ kind: 'ending' }`],
      ['tutorial', `{ kind: 'tutorial' }`],
      ...CHALLENGES.map((c) => [`challenge ${c.id}`, `{ kind: 'challenge', id: '${c.id}' }`] as [string, string]),
    ];
    void now;
    for (const [name, m] of modals) {
      await store(page, `(s) => s.getState().openModal(${m})`);
      await expect(page.getByRole('dialog')).toBeVisible();
      left.push(...(await chinese(page, name)));
      await page.keyboard.press('Escape');
      await closeDialogs(page);
    }
    // a challenge under way: its banner and the give-up dialog
    await store(page, `(s) => s.setState((x) => ({ game: { ...x.game, challenge: '${CHALLENGES[0].id}', challengeElapsedMs: 0 } }))`);
    await page.getByTestId('tab-scratch').click();
    left.push(...(await chinese(page, 'challenge banner')));
    await store(page, `(s) => s.getState().openModal({ kind: 'abandon' })`);
    left.push(...(await chinese(page, 'abandon')));
    expect(left).toEqual([]);
  });

  test('the gift editor for every template, the share panel and the friend\'s card', async ({ page, context }) => {
    await bootEnglish(page, lateSave());
    await closeDialogs(page);
    await page.getByTestId('tab-gift').click();
    const left: string[] = [];
    left.push(...(await chinese(page, 'templates')));
    const ids = await page.locator('[data-testid^=tpl-]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.testid!.slice(4)));
    expect(ids.length).toBeGreaterThan(5);
    for (const id of ids) {
      await page.getByTestId(`tpl-${id}`).click();
      await page.waitForTimeout(200);
      left.push(...(await chinese(page, `editor ${id}`)));
      await page.getByRole('button', { name: /Back/ }).first().click();
      if (await page.getByTestId('draft-discard').count()) await page.getByTestId('draft-discard').click();
    }
    await page.getByTestId(`tpl-${ids[0]}`).click();
    await page.getByTestId('gift-create').click();
    await expect(page.getByTestId('share-panel')).toBeVisible();
    left.push(...(await chinese(page, 'share')));
    const link = (await page.getByTestId('share-link').innerText()).trim();
    const friend = await context.newPage();
    await friend.addInitScript(() => localStorage.setItem('guaguamiao.lang', 'en'));
    await friend.goto(link.replace(/^https?:\/\/[^/]+\/(scratch-meow\/)?/, '/'));
    await expect(friend.getByTestId('gift-card')).toBeVisible();
    left.push(...(await chinese(friend, 'friend before')));
    await friend.locator('[data-testid=gift-card] [data-testid=scratch-cover]').focus();
    await friend.keyboard.press('Enter');
    await friend.waitForTimeout(800);
    left.push(...(await chinese(friend, 'friend after')));
    expect(left).toEqual([]);
  });
});
