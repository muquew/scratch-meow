/**
 * 软著鉴别材料: builds docs/软著/源程序.pdf and docs/软著/操作说明书.pdf from the current code and UI.
 *
 *   node scripts/ruanzhu/make.cjs <base url of a running build>   e.g. http://localhost:5174/
 *
 * 源程序: the program's source in a reading order (entry point first), blank lines left out, long
 * lines wrapped, 50 lines a page; the first 30 and the last 30 pages (all of it if it is 60 pages
 * or fewer), each headed 「刮刮喵游戏软件 V1.0」 with its page number.
 * 操作说明书: what each screen is for, with screenshots taken from the running build (in Chinese).
 */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { chromium, devices } = require('playwright');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'docs/软著');
const NAME = '刮刮喵游戏软件 V1.0';
const LINES = 50;
const WIDTH = 96;
const BASE = process.argv[2] || 'http://localhost:5174/';

/* ---------------- 源程序 ---------------- */

/** Reading order: start-up, then the game, engine, screens, gift feature; files not named come last. */
const FIRST = ['src/main.tsx', 'src/ui/App.tsx', 'src/game/config.ts', 'src/game/state.ts', 'src/game/layouts.ts', 'src/game/economy.ts', 'src/game/logic.ts', 'src/game/store.ts', 'src/engine/scratch.ts', 'src/engine/coverage.ts', 'src/engine/foil.ts'];

function sourceLines() {
  const all = execSync('git ls-files src sw', { cwd: ROOT, encoding: 'utf8' })
    .split('\n')
    .filter((f) => /\.(ts|tsx|js|css)$/.test(f) && !/\.test\./.test(f));
  const order = [...FIRST.filter((f) => all.includes(f)), ...all.filter((f) => !FIRST.includes(f)).sort()];
  const lines = [];
  for (const f of order) {
    for (const raw of fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n')) {
      const l = raw.replace(/\t/g, '  ').replace(/\s+$/, '');
      if (!l.trim()) continue;
      // a long line goes on over as many lines as it needs (each counts as a line on the page)
      for (let i = 0; i < l.length; i += WIDTH) lines.push(l.slice(i, i + WIDTH));
    }
  }
  return lines;
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function sourceHtml(lines) {
  const pages = [];
  for (let i = 0; i < lines.length; i += LINES) pages.push(lines.slice(i, i + LINES));
  const total = pages.length;
  const picked = total <= 60 ? pages.map((p, i) => [i, p]) : [...pages.slice(0, 30).map((p, i) => [i, p]), ...pages.slice(-30).map((p, i) => [total - 30 + i, p])];
  const body = picked
    .map(([i, p], k) => `<section class="page"><header><span>${NAME}</span><span>源程序 · 第 ${k + 1} 页</span></header><pre>${p.map(esc).join('\n')}</pre></section>`)
    .join('');
  return {
    total,
    count: lines.length,
    html: `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><style>
@page { size: A4; margin: 12mm 12mm 10mm; }
body { margin: 0; font-family: "Noto Sans Mono CJK SC", "Noto Sans CJK SC", monospace; }
.page { page-break-after: always; height: 273mm; overflow: hidden; }
.page:last-child { page-break-after: auto; }
header { display: flex; justify-content: space-between; font: 9pt "Noto Sans CJK SC", sans-serif; border-bottom: 0.6pt solid #000; padding-bottom: 2mm; margin-bottom: 3mm; }
pre { margin: 0; font-size: 7.6pt; line-height: 1.32; white-space: pre; }
</style><body>${body}</body></html>`,
  };
}

/* ---------------- 操作说明书 ---------------- */

async function shots(dir) {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['Pixel 7'], deviceScaleFactor: 1.5 });
  const page = await ctx.newPage();
  const shot = async (name, el) => {
    const file = path.join(dir, `${name}.png`);
    await (el ?? page).screenshot({ path: file });
    return file;
  };
  const closeDialogs = async () => {
    for (let i = 0; i < 6 && (await page.getByRole('dialog').count()); i++) {
      await page.locator('.modal .actions .btn').first().click();
      await page.waitForTimeout(250);
    }
  };
  const out = {};
  await page.addInitScript(() => localStorage.setItem('guaguamiao.lang', 'zh'));
  await page.goto(BASE);
  await page.waitForTimeout(1500);
  out.tutorial = await shot('tutorial');
  await closeDialogs();
  out.home = await shot('home');
  await page.getByTestId('buy-card').click();
  await page.waitForTimeout(900);
  out.card = await shot('card', page.getByTestId('game-card'));
  // rub part of it with touch strokes
  const cdp = await ctx.newCDPSession(page);
  const box = await page.locator('[data-testid=game-card] [data-testid=scratch-cover]').boundingBox();
  const rub = async (fy) => {
    const y = box.y + box.height * fy;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + 6, y }] });
    for (let s = 1; s <= 12; s++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: box.x + 6 + ((box.width - 12) * s) / 12, y: y + (s % 2) * 5 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  await rub(0.35);
  await rub(0.6);
  await page.waitForTimeout(300);
  out.scratching = await shot('scratching', page.getByTestId('game-card'));
  for (let r = 0; r < 30 && !(await page.getByTestId('result').count()); r++) await rub(0.08 + ((r % 12) * 0.84) / 11);
  await page.waitForTimeout(1300);
  await closeDialogs();
  out.result = await shot('result');

  // a player further on: every card type, cats, upgrades, collection
  const save = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/lategame.json'), 'utf8'));
  for (const t of save.game.tiers) t.unlocked = true;
  save.game.lastSeen = Date.now();
  save.game.current = null;
  save.game.pending = [];
  const p2 = await ctx.newPage();
  await p2.addInitScript((s) => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('guaguamiao.save', s);
      localStorage.setItem('guaguamiao.lang', 'zh');
      sessionStorage.setItem('seeded', '1');
    }
  }, JSON.stringify(save));
  await p2.goto(BASE);
  await p2.waitForFunction(() => !!window.__store);
  await p2.waitForTimeout(1200);
  for (let i = 0; i < 6 && (await p2.getByRole('dialog').count()); i++) {
    await p2.locator('.modal .actions .btn').first().click();
    await p2.waitForTimeout(250);
  }
  out.tiers = [];
  const close2 = async () => {
    for (let i = 0; i < 6 && (await p2.getByRole('dialog').count()); i++) {
      await p2.locator('.modal .actions .btn').first().click();
      await p2.waitForTimeout(250);
    }
  };
  for (let tier = 1; tier <= 12; tier++) {
    for (let attempt = 0; attempt < 3; attempt++) {
      await close2();
      await p2.evaluate((t) => {
        const s = window.__store;
        s.setState((x) => ({ game: { ...x.game, current: null, pending: [], coins: 1e40 }, ui: { ...x.ui, modal: null, queue: [] } }));
        s.getState().setManualTier(t);
        s.getState().buyCard(t);
      }, tier);
      if (await p2.locator(`[data-testid=game-card][data-tier="${tier}"]`).waitFor({ timeout: 4000 }).then(() => true, () => false)) break;
    }
    await p2.waitForTimeout(600);
    await p2.locator('[data-testid=game-card] [data-testid=scratch-cover]').focus();
    await p2.keyboard.press('Enter');
    await p2.waitForTimeout(1200);
    for (let i = 0; i < 4 && (await p2.getByRole('dialog').count()); i++) {
      await p2.locator('.modal .actions .btn').first().click();
      await p2.waitForTimeout(250);
    }
    out.tiers.push(await (async () => {
      const file = path.join(dir, `tier${tier}.png`);
      await p2.getByTestId('game-card').screenshot({ path: file });
      return file;
    })());
  }
  const tab = async (id, name, seg) => {
    await p2.getByTestId(`tab-${id}`).click();
    if (seg) await p2.getByTestId(seg).click();
    await p2.waitForTimeout(500);
    await p2.locator('main.screen').evaluate((el) => el.scrollTo(0, 0));
    const file = path.join(dir, `${name}.png`);
    await p2.screenshot({ path: file });
    return file;
  };
  out.cats = await tab('cats', 'cats');
  out.upgrades = await tab('upgrades', 'upgrades');
  out.prestige = await tab('upgrades', 'prestige', 'seg-prestige');
  out.me = await tab('me', 'me');
  out.gift = await tab('gift', 'gift');
  await p2.getByTestId('tpl-birthday').click();
  await p2.waitForTimeout(400);
  out.editor = await (async () => {
    const file = path.join(dir, 'editor.png');
    await p2.screenshot({ path: file });
    return file;
  })();
  await p2.locator('#g-to').fill('小明');
  await p2.getByTestId('gift-create').click();
  await p2.waitForTimeout(700);
  out.share = await (async () => {
    const file = path.join(dir, 'share.png');
    await p2.screenshot({ path: file });
    return file;
  })();
  const link = (await p2.getByTestId('share-link').innerText()).trim();
  const p3 = await ctx.newPage();
  await p3.addInitScript(() => localStorage.setItem('guaguamiao.lang', 'zh'));
  await p3.goto(link.replace(/^https?:\/\/[^/]+\/(scratch-meow\/)?/, BASE));
  await p3.waitForTimeout(1500);
  out.received = await (async () => {
    const file = path.join(dir, 'received.png');
    await p3.screenshot({ path: file });
    return file;
  })();
  await browser.close();
  return out;
}

function img(file, cls = '') {
  const data = fs.readFileSync(file).toString('base64');
  return `<img class="${cls}" src="data:image/png;base64,${data}">`;
}

function manualHtml(s) {
  const pair = (a, b, ca, cb) => `<div class="pair"><figure>${img(a)}<figcaption>${ca}</figcaption></figure><figure>${img(b)}<figcaption>${cb}</figcaption></figure></div>`;
  const TIER_NAMES = ['喵喵三连', '幸运号码', '猫咪寻宝', '翻倍喵', '锦鲤比一比', '招财进宝', '连线喵', '龙宫排排坐', '星河凑星', '九命连珠', '金喵集字', '福满乾坤'];
  const tiers = s.tiers.map((f, i) => `<figure>${img(f)}<figcaption>${i + 1}. ${TIER_NAMES[i]}</figcaption></figure>`).join('');
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><style>
@page { size: A4; margin: 16mm 16mm 14mm; }
body { font: 11pt/1.75 "Noto Sans CJK SC", sans-serif; color: #111; }
h1 { font-size: 20pt; text-align: center; margin: 30mm 0 6mm; }
h2 { font-size: 14pt; margin: 8mm 0 2mm; page-break-after: avoid; }
p, li { margin: 1.5mm 0; }
.cover p { text-align: center; }
.pb { page-break-before: always; }
.pair { display: flex; gap: 6mm; justify-content: center; page-break-inside: avoid; }
.pair figure, .grid figure { margin: 2mm 0; text-align: center; }
.pair img { height: 118mm; border: 0.5pt solid #999; }
.grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3mm; page-break-inside: avoid; }
.grid img { width: 100%; border: 0.5pt solid #999; }
figcaption { font-size: 9pt; color: #444; }
.one img { height: 150mm; border: 0.5pt solid #999; }
.one { text-align: center; page-break-inside: avoid; }
</style><body>
<section class="cover"><h1>${NAME}<br>操作说明书</h1><p>适用平台：网页（PWA）、Android、iOS</p></section>

<section class="pb"><h2>一、软件简介</h2>
<p>刮刮喵是一款以猫咪经营刮刮卡小铺为主题的休闲放置小游戏。玩家用手指在屏幕上来回涂抹，刮开卡片上的涂层，看到卡面内容；雇佣猫咪自动刮卡，通过升级、转运、天赋和挑战不断成长；还可以制作惊喜刮刮卡，把想说的话藏在涂层下面，用链接、二维码或图片发给朋友，由对方亲手刮开。</p>
<p>游戏中的金币（喵币）是虚拟数值，只在游戏里使用：不能购买，不能提现，没有现金价值。每张卡都印有「娱乐卡 · 非彩票」标记。</p>
<h2>二、运行环境与启动</h2>
<p>1. 网页版：在手机或电脑的浏览器中打开游戏网址即可，无需安装；首次打开后断网也能继续玩，也可以通过浏览器菜单「添加到主屏幕」像 App 一样从桌面打开。</p>
<p>2. Android 版：安装 APK 后点击「刮刮喵」图标启动，支持 Android 7.0 及以上。</p>
<p>3. iOS 版：从 App Store 安装后点击图标启动，支持 iOS 15 及以上。</p>
<p>游戏不需要注册账号，进度自动保存在本机。</p>
<h2>三、新手引导</h2>
<p>第一次打开时显示「怎么玩」：用手指来回抹刮开涂层；亲手刮奖金翻倍；短时间内接着刮奖金越叠越高；雇猫咪自动刮，红包点一下就拿。点「开刮！」开始游戏。</p>
${pair(s.tutorial, s.home, '图 1 新手引导', '图 2 刮卡页')}
</section>

<section class="pb"><h2>四、刮卡</h2>
<p>1. 买卡：在刮卡页选择卡种，点「买一张」花金币买一张卡。</p>
<p>2. 刮开：卡面上方印有区域名（如「幸运号码」「我的号码」），每个区域各有一块独立的银色涂层。用手指在涂层上来回涂抹即可刮开，点一下不会刮开。刮开的部分已经显示出奖励时，中奖的格子会立即亮起，卡上盖「中奖」章。</p>
<p>3. 结算：卡上所有关键信息都刮出来后，卡片刮完，显示本张卡获得的金币，剩余涂层自动褪去。点「再来一张」继续。</p>
<p>4. 规则：点卡头右侧的「?」可以查看这种卡的玩法、各奖级金额和概率。</p>
${pair(s.card, s.scratching, '图 3 新卡（区域名印在涂层外）', '图 4 刮开一部分')}
<div class="one">${img(s.result)}<figcaption>图 5 刮完后的结果</figcaption></div>
</section>

<section class="pb"><h2>五、12 种卡</h2>
<p>卡种从便宜到贵依次解锁，每种卡有自己的玩法：三连（三个相同图案）、幸运号码（我的号码对上幸运号码）、寻宝（每个宝箱各自刮开）、翻倍（奖金之和乘以倍数）、比一比（我的数比对面大）、招财进宝（刮出指定符号）、连线（三个爪印连成一线）、排排坐（一排三个相同）、凑星（两颗星加起来比守关喵大）、连珠（刮出的号码在卡板上连成图案）、集字（刮出的字拼成词语）、福满乾坤（两个游戏同时进行）。</p>
<div class="grid">${tiers}</div>
</section>

<section class="pb"><h2>六、猫咪</h2>
<p>在「猫咪」页雇佣猫咪，猫咪会自动买卡、刮卡，金币归玩家所有。每个柜台的猫咪数量达到 10、25、50、100 等数量时速度翻倍。页面上方显示全店每秒收入，以及离开游戏后最多能累计的收益时长和比例。点击页面底部可以解锁新的卡种。</p>
<h2>七、升级、转运与天赋、挑战</h2>
<p>「升级」页可购买肉垫按摩、金刚刮片、好运铃铛、高级猫粮、镀金印刷、红包雷达、午睡软垫等升级，每项只显示一行当前效果和下一级效果。「转运 · 天赋」页：本轮赚到足够金币后可以转运，清空本轮进度换取福气；福气用于点亮天赋，带来永久加成。第一次转运后开放挑战：在有限制的一轮中完成目标，获得永久奖励。</p>
${pair(s.cats, s.upgrades, '图 6 猫咪页', '图 7 升级页')}
</section>

<section class="pb"><div class="one">${img(s.prestige)}<figcaption>图 8 转运与天赋</figcaption></div>
<h2>八、送卡</h2>
<p>1. 在「送卡」页选择模板：生日惊喜、心动告白、三选一盲盒、新年祝福、红包口令、性别揭晓、今天吃什么、随机抽签、感谢卡、道歉卡、加油打气、祝贺卡、自由创作。</p>
<p>2. 编辑：填写送给谁、涂层上的字、刮开后显示的大字和想说的话，可选主题颜色，并能先试刮预览。卡上不能写彩票相关的字和货币符号。</p>
<p>3. 分享：点「做好了」生成链接和二维码，可以复制链接、系统分享，或生成一张带二维码的图片。卡片内容只保存在链接里。</p>
<p>4. 收卡：朋友打开链接后看到这张卡，用手指刮开查看；也可以在「送卡」页的「收到别人的卡」里粘贴链接或口令打开。</p>
</section>

<section class="pb">${pair(s.gift, s.editor, '图 9 选择模板', '图 10 编辑卡片')}
${pair(s.share, s.received, '图 11 分享链接和二维码', '图 12 朋友打开后的卡片')}
</section>

<section class="pb"><h2>九、我的</h2>
<p>1. 图鉴：每种卡刮出过的奖级会被点亮，集齐一种卡的 7 个奖级，这种卡奖金永久提高；底部是概率公示。</p>
<p>2. 成就：完成成就获得永久奖金加成。</p>
<p>3. 统计：游戏时长、刮卡数量、收入等数据。</p>
<p>4. 设置：音效、震动、减少动效、轻点揭晓（无障碍）、数字显示方式、语言（中文 / English）、休息提醒、离开提醒（App）、导出和导入存档码、清空进度。</p>
<div class="one">${img(s.me)}<figcaption>图 13 我的</figcaption></div>
<h2>十、常见问题</h2>
<p>问：换手机后进度还在吗？答：进度保存在本机。换设备前在「我的 › 设置」导出存档码，在新设备上导入即可。</p>
<p>问：为什么点一下不能刮开？答：和真实的刮刮卡一样，需要用手指来回涂抹。需要时可在设置中打开「轻点揭晓」。</p>
<p>问：金币能买或者提现吗？答：不能。金币只是游戏里的数值，没有现金价值。</p>
</section>
</body></html>`;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const src = sourceHtml(sourceLines());
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setContent(src.html, { waitUntil: 'load' });
  await page.pdf({ path: path.join(OUT, '源程序.pdf'), format: 'A4', printBackground: true });
  console.log(`源程序: ${src.count} 行（不含空行），共 ${src.total} 页，取 ${Math.min(60, src.total)} 页`);
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ruanzhu-'));
  const s = await shots(dir);
  await page.setContent(manualHtml(s), { waitUntil: 'load' });
  await page.pdf({
    path: path.join(OUT, '操作说明书.pdf'),
    format: 'A4',
    printBackground: true,
    displayHeaderFooter: true,
    headerTemplate: `<div style="font-size:8pt;width:100%;padding:0 16mm;display:flex;justify-content:space-between;font-family:'Noto Sans CJK SC'"><span>${NAME} 操作说明书</span></div>`,
    footerTemplate: `<div style="font-size:8pt;width:100%;text-align:center;font-family:'Noto Sans CJK SC'">第 <span class="pageNumber"></span> 页 / 共 <span class="totalPages"></span> 页</div>`,
    margin: { top: '18mm', bottom: '16mm', left: '16mm', right: '16mm' },
  });
  await browser.close();
  console.log('操作说明书: done');
})();
