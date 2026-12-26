/** English for the ui area (see ../index.ts): the header, tab bar, news, dialogs and the card faces. */
export const ui: Record<string, string> = {
  /* ---- header ---- */
  '进度没能保存：点这里导出存档码': 'Progress not saved: tap to export a save code',
  未保存: 'Not saved',
  '有新版本：点一下更新': 'New version: tap to update',
  更新: 'Update',
  '+{n}/秒': '+{n}/s',
  '猫咪集体加班：刮卡速度 ×{x}': 'Cats on overtime: scratching ×{x} faster',
  '加班×{x} {s}s': 'Overtime ×{x} {s}s',
  '猫咪助威：你在刮卡时猫咪刮得更快': 'Cheer: your cats scratch faster while you scratch',
  '助威+{n}%': 'Cheer +{n}%',
  '连刮：{s} 秒内接着刮，奖金更高': 'Combo: scratch again within {s}s for bigger prizes',
  抢红包: 'Grab',
  '抢红包!': 'Grab!',
  '抢{envelope}': 'Grab the {envelope}',
  // the news, read out: title, then body
  '{title}，{body}': '{title}, {body}',

  /* ---- tab bar ---- */
  主菜单: 'Main menu',
  有新内容: 'New',

  /* ---- save code ---- */
  导出存档码: 'Export save code',
  '复制下面整段文字，在新设备的「我的 › 设置 › 导入存档码」里粘贴。': 'Copy all of the text below, then paste it on your new device in Me › Settings › Import save code.',
  存档码已复制: 'Save code copied',
  '复制失败，请长按手动复制': "Couldn't copy. Long-press the text to copy it.",
  复制: 'Copy',
  导入存档码: 'Import save code',
  '粘贴从其他设备导出的存档码。当前进度会被覆盖。': 'Paste a save code from another device. It replaces your current progress.',
  '存档码无效，请确认复制完整（以 GGM1: 开头）': "That save code doesn't work. Make sure you copied all of it (it starts with GGM1:).",
  存档已导入: 'Save imported',
  导入: 'Import',

  /* ---- welcome back ---- */
  '欢迎回来！': 'Welcome back!',
  '离开了 {d}': 'Away for {d}',
  '最多算 {d}': 'capped at {d}',
  '效率 {n}%': 'Efficiency {n}%',
  收下: 'Collect',

  /* ---- prestige ---- */
  '确定转运吗？': 'Prestige now?',
  '会清零：': 'Resets: ',
  '会保留：': 'Keeps: ',
  '福气、天赋、成就、图鉴、统计、送出的卡': 'Fortune, talents, achievements, collection, stats, gifted cards',
  '转运后所有奖金 ×{after}（现在 ×{now}）': 'After prestige, all prizes ×{after} (now ×{now})',
  '转运会结束正在进行的挑战「{name}」，之后随时可以再开。': 'Prestige ends the challenge "{name}". You can start it again any time.',
  '注意：还有 {n} 张没刮的卡，转运后会作废。': 'Note: unscratched cards ({n}) are lost when you prestige.',
  '转运成功，获得 {n} 点福气': 'Prestige done: +{n} Fortune',
  下面就能点亮天赋: 'Unlock talents below',
  新的一轮开始了: 'A new round begins',
  再想想: 'Not now',

  /* ---- rewards ---- */
  '抢到一张金卡！': 'You got a Golden card!',
  '「{name}」金卡必中，奖金 ×{x}，还要亲手刮才算数。': 'A {name} Golden card always wins, with prizes ×{x}. Scratch it yourself to collect.',
  马上刮: 'Scratch now',
  放进待刮区: 'Save for later',
  '猫咪集体加班！': 'Cats on overtime!',
  '接下来 {s} 秒，所有猫咪刮卡速度 ×{x}': 'For the next {s} seconds, every cat scratches ×{x} faster',
  '冲！': "Let's go!",
  红包到账: 'Lucky envelope!',

  /* ---- a big win, and the result under a card ---- */
  '头奖！！！': 'Top prize!!!',
  '巨奖！': 'Huge prize!',
  '大奖！': 'Big prize!',
  红利到手: 'Bonus collected',
  票面: 'Base',
  加成: 'Boost',
  手刮: 'By hand',
  金卡红利: 'Golden card bonus',
  福袋红利: 'Lucky bag bonus',
  太棒了: 'Awesome!',
  // the same, in one line under the card
  '票面 {n}': 'Base {n}',
  '加成×{x}': 'Boost ×{x}',
  '手刮×{x}': 'By hand ×{x}',
  '金卡×{x}': 'Golden card ×{x}',
  '福袋×{x}': 'Lucky bag ×{x}',
  '连刮×{x}': 'Combo ×{x}',
  '金卡红利+{n}': 'Golden card bonus +{n}',
  '福袋红利+{n}': 'Lucky bag bonus +{n}',
  这张没中: 'No prize this time',

  /* ---- start over ---- */
  '清空全部进度？': 'Erase all progress?',
  '金币、猫咪、福气、天赋、成就、图鉴和做过的卡都会删除，无法恢复。建议先导出存档码。':
    'Coins, cats, Fortune, talents, achievements, collection and the cards you made will be deleted for good. Export a save code first.',
  已重新开始: 'Started over',
  确认清空: 'Erase all',

  /* ---- about ---- */
  '猫咪开的刮卡小铺：亲手刮、雇猫刮，再把惊喜卡送给朋友。娱乐卡，非彩票。':
    'A little scratch-card shop run by cats: scratch by hand, hire cats to scratch, and send surprise cards to friends. Game cards, just for fun.',
  '{nocash}概率在「我的 › 图鉴」公示。': '{nocash} Odds are published in Me › Collection.',
  '进度只存在你的设备上。版本 {v}': 'Progress is stored only on this device. Version {v}',

  /* ---- take a break ---- */
  歇一会儿吧: 'Time for a break',
  '连续玩了 {n} 分钟，起来走走吧。': "You've played for {n} minutes. Get up and stretch!",
  '这次亲手刮了 {cards} 张 · 赚了 {coins}': 'This time: scratched by hand {cards} · earned {coins}',

  /* ---- the ending ---- */
  '大结局：十二金卡老店': 'Grand finale: the Twelve Golden Cards shop',
  '十二种卡的每个奖级都刮出来了！': "You've scratched every prize level on all twelve cards!",
  游戏时长: 'Time played',
  亲手刮开: 'Scratched by hand',
  '{n} 张': '{n}',
  猫咪刮开: 'Scratched by cats',
  '{n} 次': '{n}',
  完成挑战: 'Challenges done',
  '{n} 个': '{n}',
  继续经营: 'Keep playing',

  /* ---- challenges ---- */
  '放弃挑战「{name}」？': 'Quit the challenge "{name}"?',
  '限制会立刻解除，这一轮照常继续：金币、猫咪、升级都不受影响。这个挑战以后随时可以再开。':
    'The rule is lifted at once and the round goes on: your coins, cats and upgrades stay. You can start this challenge again any time.',
  放弃挑战: 'Quit challenge',
  继续挑战: 'Keep going',
  这个挑战已经结束了: 'This challenge has already ended',
  '不用再放弃了，这一轮照常继续。': 'Nothing to quit: the round goes on as usual.',
  '挑战「{name}」': 'Challenge: {name}',
  '规则：': 'Rule: ',
  '目标：': 'Goal: ',
  '奖励：': 'Reward: ',
  '开始后会像转运一样重开这一轮：金币、猫咪、升级和卡种清零，本轮可得的 {n} 点福气照常领取。挑战中随时可以放弃：放弃后限制解除、这一轮照常继续。':
    'Starting resets this round like a prestige: coins, cats, upgrades and unlocked cards go back to zero, and you still get the {n} Fortune earned this round. You can quit any time: the rule is lifted and the round goes on.',
  '开始后会像转运一样重开这一轮：金币、猫咪、升级和卡种清零。挑战中随时可以放弃：放弃后限制解除、这一轮照常继续。':
    'Starting resets this round like a prestige: coins, cats, upgrades and unlocked cards go back to zero. You can quit any time: the rule is lifted and the round goes on.',
  '正在进行的挑战「{name}」会结束。': 'The challenge "{name}" in progress will end.',
  '注意：还有 {n} 张没刮的卡，开始挑战后会作废。先刮完再开始也可以。': 'Note: unscratched cards ({n}) are lost when the challenge starts. You can scratch them first.',
  '转运获得 {n} 点福气': 'Prestige: +{n} Fortune',
  '挑战「{name}」开始': 'Challenge "{name}" started',
  开始挑战: 'Start challenge',

  /* ---- a card's rules (the 「?」) ---- */
  '{name} · 玩法与奖级': '{name} · Rules & prizes',
  '{name} 玩法与奖级': '{name}: rules and prizes',
  '图案：{row}、{col}、{diag}是任意一整排、一整列、一条对角线（各五格）；{corners}是四个角；{cross}是正中的横排加竖列；{x}是两条对角线；{frame}是最外一圈十六格。免费格算已标记。':
    'Patterns: {row}, {col} and {diag} are any full row, column or diagonal (five squares each); {corners} is the four corners; {cross} is the middle row plus the middle column; {x} is both diagonals; {frame} is the outer ring of sixteen squares. The free square counts as marked.',
  '每张 {price} · {risk} · {n} 次中奖机会 · 中奖率约 1:{odds}': '{price} per card · {risk} · win chances: {n} · about 1 win in {odds}',
  '表里是卡面奖金，你的加成另算：奖金 ×{bonus}（福气、镀金、成就、图鉴、挑战），亲手刮再 ×{hand}。':
    'The table shows printed prizes. Your boosts come on top: prizes ×{bonus} (Fortune, gilding, achievements, collection, challenges), and ×{hand} more when you scratch by hand.',
  '{pattern}（{level}）': '{pattern} ({level})',
  '拼成 {n} 个词（{level}）': '{n} words ({level})',
  '拼成 1 个词（{level}）': '1 word ({level})',
  '平均每张返还（按票价）': 'Average prize per card (% of price)',
  知道了: 'Got it',

  /* ---- how to play ---- */
  怎么玩: 'How to play',
  '用手指来回抹，刮开涂层': 'Rub back and forth to scratch off the coating',
  '亲手刮，奖金翻倍': 'Scratch by hand for double prizes',
  '{s} 秒内接着刮，奖金越叠越高': 'Scratch again within {s}s and prizes keep growing',
  '雇猫咪自动刮，红包点一下就拿': 'Hire cats to scratch for you; tap a lucky envelope to grab it',
  '开刮！': "Let's scratch!",

  /* ---- the card ---- */
  每张: 'Per card',
  '金卡 · 必中': 'Golden · Sure win',
  每日福袋: 'Daily Lucky bag',
  刮开有奖: 'Scratch to win',
  免费: 'Free',
  中奖了: 'A win!',
  轻点揭晓: 'Tap to reveal',
  用手指刮开涂层: 'Scratch off the coating',
  '轻点揭晓 👆': 'Tap to reveal 👆',
  '👆 用手指来回刮': '👆 Rub back and forth',
  玩法与奖金表: 'Rules and prizes',

  /* ---- card faces: captions printed on the card ---- */
  // the board's five column letters (one per letter)
  九命连珠喵: 'MEOWS',
  空: 'Empty',
  空碗: 'Empty',
  '奖金合计 × 倍数': 'Total × multiplier',
  对方点数: 'Their number',
  我的点数: 'My number',
  图案: 'Symbols',
  该排奖金: 'Row prize',
  '第 {n} 组': 'Set {n}',
  '凑满 21 ×{x}': 'Exactly 21 ×{x}',
  '{n} 星': '{n} stars',
  '游戏一 · 对号码': 'Game 1 · Match numbers',
  '游戏二 · 奖中奖': 'Game 2 · Bonus prizes',
  连珠卡: 'Board',
  词语: 'Words',
  '拼成{n}个': '{n} words',
  拼成1个: '1 word',

  /* ---- how each card is played ---- */
  '刮出三个一样的图案，得这个图案的奖金。': "Find three matching symbols to win that symbol's prize.",
  '我的号码对上任一幸运号码，得它下面的奖金。': 'Match any of My numbers to a Lucky number to win the prize under it.',
  '宝箱里刮出的奖金都归你。': 'Every prize you find in the chests is yours.',
  '刮出的奖金加起来，再乘以倍数。': 'Your prizes are added up, then multiplied by the Multiplier.',
  '三个爪印连成一线（横、竖、斜），得线端的奖金。': 'Three paws in a line (across, down or diagonal) win the prize at the end of that line.',
  '同一行我的数比对面大，得这一行的奖金；一样大不算。': "Win a row's prize when My number beats Their number. A tie doesn't count.",
  '刮出🧧得它下面的奖金，刮出🏮得 {x} 倍。': 'Find 🧧 to win the prize under it; find 🏮 to win it ×{x}.',
  '同一排三个一样，得这一排右边的奖金。': 'Three alike in a row win the prize on the right of that row.',
  '一组两颗星加起来比守关喵大，得这一组的奖金；正好凑满 21，奖金 ×{x}（两颗 11 合计算 12）。':
    "Win a set's prize when its two stars add up to more than the Gatekeeper cat's. Exactly 21 makes it ×{x} (two 11s count as 12).",
  '刮出的幸运号码会在上面的连珠卡上标出（中间格免费）。连成下面的图案之一就中，只算最高的一个。':
    'Lucky numbers you scratch are marked on the board above (the middle square is free). Complete one of the patterns below to win; only the best one counts.',
  '刮出的字会点亮上面的词，拼成的词越多奖越大。': 'Letters you scratch light up the words above. The more words you complete, the bigger the prize.',
  '游戏一：我的号码对上任一幸运号码，得它下面的奖金；刮出🐉得 {x} 倍。游戏二：刮出「{w}」字得它的奖金。两个游戏都算。':
    'Game 1: match any of My numbers to a Lucky number to win the prize under it; 🐉 wins it ×{x}. Game 2: find "{w}" to win its prize. Both games count.',
  隐私政策: 'Privacy policy',
};
