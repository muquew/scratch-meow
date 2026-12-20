/**
 * All tunable game content lives here. Numbers are tuned with `npm run balance`
 * (scripts/balance-sim.ts), which drives the real economy formulas.
 */

export type Mechanic =
  | 'match3'
  | 'numbers'
  | 'treasure'
  | 'multiplier'
  | 'lines'
  | 'beat'
  | 'symbol'
  | 'slots'
  | 'blackjack'
  | 'bingo'
  | 'words'
  | 'combo';

/** Prize levels: index 0 is "no prize"; the rest are multiples of the card price. */
export const PRIZE_MULTS = [0, 1, 2, 5, 10, 25, 100, 1000] as const;
export const PRIZE_LEVELS = PRIZE_MULTS.length; // 8
/** Base chance of each winning level at luck 0. Level 0 takes the remainder. */
export const BASE_WIN_PROBS = [0, 0.22, 0.12, 0.06, 0.025, 0.008, 0.0015, 0.00008];
export const LEVEL_NAMES = ['未中奖', '回本', '小奖', '中奖', '好运', '大奖', '巨奖', '头奖'];

/** How a card type spreads its prizes (same average return for all three). */
export type RiskProfile = 'steady' | 'balanced' | 'volatile';
export const RISK_NAMES: Record<RiskProfile, string> = { steady: '稳健型', balanced: '均衡型', volatile: '刺激型' };
/** Per-level weights (index 1..7) applied to the base table, then rescaled to the same expected prize. */
export const RISK_WEIGHTS: Record<RiskProfile, readonly number[]> = {
  steady: [0, 1.3, 1.2, 1.0, 0.85, 0.7, 0.45, 0.3],
  balanced: [0, 1, 1, 1, 1, 1, 1, 1],
  volatile: [0, 0.7, 0.75, 0.9, 1.1, 1.45, 2.2, 3.2],
};
/** Each luck point scales every winning chance by this fraction. */
export const LUCK_STEP = 0.05;
/** Never let the losing chance drop below this, whatever the luck. Max luck (15) stays under it. */
export const MIN_LOSE_PROB = 0.2;
/** Floor with the 招财体质 talent; its 5 extra luck levels (20) stay under this one. */
export const LUCKY_MIN_LOSE_PROB = 0.1;

export interface TierDef {
  id: number; // 1-based
  name: string;
  mechanic: Mechanic;
  /** card face colours: [paper, accent, ink-on-accent]; ink on accent keeps ≥ 4.5:1 contrast */
  colors: [string, string, string];
  /** symbol for each prize level 1..7 (index 0 unused) — used by match3 and as the tier icon */
  symbols: string[];
  /** cosmetic cat breed that staffs this tier's counter */
  cat: CatLook;
  /** the card's own emblem (header, tier chips, news) — unique per card type */
  icon: string;
  /** tagline on the card */
  slogan: string;
  /** how its prizes are spread (see RISK_WEIGHTS) */
  risk: RiskProfile;
  /** requires this talent to unlock (late tiers) */
  talent?: TalentId;
}

export interface CatLook {
  breed: string;
  fur: string;
  patch?: string;
  patch2?: string;
  pattern: 'plain' | 'tabby' | 'tuxedo' | 'calico' | 'points' | 'fluffy';
  eye: string;
}

export const TIERS: TierDef[] = [
  {
    id: 1, name: '喵喵三连', mechanic: 'match3', risk: 'balanced', icon: '👑', colors: ['#FFF1DE', '#FF8A3D', '#2B2118'],
    symbols: ['', '🐟', '🧶', '🥛', '🐭', '🎀', '🐾', '👑'],
    cat: { breed: '橘猫', fur: '#F6A04D', patch: '#E07B24', pattern: 'tabby', eye: '#3B7D3A' },
    slogan: '三个一样就中奖',
  },
  {
    id: 2, name: '幸运号码', mechanic: 'numbers', risk: 'steady', icon: '🍀', colors: ['#E9F8EF', '#2FB36B', '#2B2118'],
    symbols: ['', '🍀', '🌱', '🌼', '🍄', '🌻', '🌈', '💚'],
    cat: { breed: '狸花猫', fur: '#B89A7A', patch: '#6E5640', pattern: 'tabby', eye: '#C7A12B' },
    slogan: '对上号码就中奖',
  },
  {
    id: 3, name: '猫咪寻宝', mechanic: 'treasure', risk: 'steady', icon: '🏆', colors: ['#FFF7D6', '#E8A400', '#2B2118'],
    symbols: ['', '🪙', '💴', '🏺', '🗝️', '💎', '🧭', '🏆'],
    cat: { breed: '奶牛猫', fur: '#FFFFFF', patch: '#2B2B2B', pattern: 'tuxedo', eye: '#E0A92B' },
    slogan: '刮出的金额全归你',
  },
  {
    id: 4, name: '翻倍喵', mechanic: 'multiplier', risk: 'volatile', icon: '🎆', colors: ['#F3ECFF', '#7C4DEB', '#FFFFFF'],
    symbols: ['', '✨', '⚡', '🔥', '💫', '🌟', '🚀', '🎆'],
    cat: { breed: '三花猫', fur: '#FFFFFF', patch: '#F29B3C', patch2: '#3A302A', pattern: 'calico', eye: '#4C8C4A' },
    slogan: '奖金乘以倍数',
  },
  {
    id: 5, name: '锦鲤比大小', mechanic: 'beat', risk: 'steady', icon: '🎏', colors: ['#E6F6FF', '#1E9BE0', '#2B2118'],
    symbols: ['', '💧', '🐚', '🪷', '🐠', '🦀', '🎏', '🐉'],
    cat: { breed: '暹罗猫', fur: '#F2E3CC', patch: '#5A4636', pattern: 'points', eye: '#3A8FD9' },
    slogan: '我的点数比对方大就中奖',
  },
  {
    id: 6, name: '招财进宝', mechanic: 'symbol', risk: 'balanced', icon: '🧧', colors: ['#FFECEC', '#D63229', '#FFFFFF'],
    symbols: ['', '🧧', '🏮', '🍊', '🧨', '🎐', '🎋', '🐲'],
    cat: { breed: '布偶猫', fur: '#F7F3EE', patch: '#8C7B6B', pattern: 'points', eye: '#4F8FE8' },
    slogan: '刮出红包即中，灯笼五倍',
  },
  {
    id: 7, name: '连线喵', mechanic: 'lines', risk: 'volatile', icon: '🐾', colors: ['#EAFBF7', '#14A58C', '#2B2118'],
    symbols: ['', '🧦', '🪀', '🧸', '🎈', '🎁', '🏅', '🏆'],
    cat: { breed: '英短蓝猫', fur: '#8E9AA8', patch: '#6F7B89', pattern: 'plain', eye: '#E6A23C' },
    slogan: '爪印连成一线就中奖',
  },
  {
    id: 8, name: '龙宫老虎机', mechanic: 'slots', risk: 'volatile', icon: '🐉', colors: ['#E8F0FF', '#3D63DD', '#FFFFFF'],
    symbols: ['', '🐚', '🦪', '🔱', '🪸', '💠', '🧜', '🐲'],
    cat: { breed: '黑猫', fur: '#2A2A30', patch: '#1C1C20', pattern: 'plain', eye: '#F2C230' },
    slogan: '一排三个一样就中奖',
  },
  {
    id: 9, name: '星河二十一点', mechanic: 'blackjack', risk: 'balanced', icon: '🃏', colors: ['#EEF0FF', '#4B3FC4', '#FFFFFF'],
    symbols: ['', '🌙', '⭐', '🔮', '🪐', '☄️', '🌌', '💎'],
    cat: { breed: '缅因猫', fur: '#9C7A5B', patch: '#5E4632', pattern: 'fluffy', eye: '#D9A43A' },
    slogan: '点数胜过庄家就中奖',
    talent: 'tier9',
  },
  {
    id: 10, name: '九命宾果', mechanic: 'bingo', risk: 'volatile', icon: '🔢', colors: ['#FFF0F6', '#D12E78', '#FFFFFF'],
    symbols: ['', '🍡', '🍙', '🍣', '🦐', '🍱', '🎎', '😺'],
    cat: { breed: '金吉拉', fur: '#F4ECDF', patch: '#D9C9AE', pattern: 'fluffy', eye: '#3FAF6E' },
    slogan: '标出图案就中奖',
    talent: 'tier10',
  },
  {
    id: 11, name: '金喵集字', mechanic: 'words', risk: 'balanced', icon: '📜', colors: ['#FFF6DA', '#D49A00', '#2B2118'],
    symbols: ['', '🥉', '🥈', '🥇', '🏅', '🎖️', '🏆', '👑'],
    cat: { breed: '狮子猫', fur: '#FFFFFF', patch: '#F0E4D0', pattern: 'fluffy', eye: '#E8B931' },
    slogan: '拼成的词越多奖越大',
    talent: 'tier11',
  },
  {
    id: 12, name: '福满乾坤', mechanic: 'combo', risk: 'steady', icon: '🪭', colors: ['#FFF0E0', '#C2410C', '#FFFFFF'],
    symbols: ['', '🥟', '🧧', '🏮', '🎊', '🐉', '🀄', '🪭'],
    cat: { breed: '招财猫', fur: '#FFFFFF', patch: '#E8443A', patch2: '#F2C230', pattern: 'calico', eye: '#2B2118' },
    slogan: '两个游戏，兼中兼得',
    talent: 'tier12',
  },
];

export const TIER_COUNT = TIERS.length;

/* ---------------- economy constants ---------------- */

export const ECON = {
  /** card price of tier t = PRICE_BASE * PRICE_GROWTH^(t-1) */
  PRICE_BASE: 5,
  PRICE_GROWTH: 10,
  /** cards per second one cat scratches at tier t = CAT_SPEED_BASE * CAT_SPEED_DECAY^(t-1) */
  CAT_SPEED_BASE: 0.5,
  CAT_SPEED_DECAY: 0.5,
  /** first cat of tier t costs price * CAT_COST_MULT * CAT_COST_RAMP^(t-1); each further cat costs CAT_COST_GROWTH more.
   *  The ramp makes higher tiers less efficient per coin, so each new counter takes longer to pay back. */
  CAT_COST_MULT: 40,
  CAT_COST_RAMP: 2.0,
  CAT_COST_GROWTH: 1.14,
  /** one-time unlock fee for tier t (t>=2) = price * UNLOCK_MULT * UNLOCK_RAMP^(t-2) * UNLOCK_RAMP2^((t-2)(t-3)/2).
   *  The second, quadratic ramp makes every new tier a bigger wall than the last, so multipliers
   *  from prestige speed up the early game without letting a run blow through all content. */
  UNLOCK_MULT: 25,
  UNLOCK_RAMP: 3,
  UNLOCK_RAMP2: 1.3,
  /** owning this many cats in one counter doubles its speed (each step) */
  MILESTONES: [10, 25, 50, 100, 150, 200, 300, 400, 500, 750, 1000],
  /** manual (hand-scratched) prize multiplier before upgrades */
  MANUAL_BASE: 2,
  /** every hand-scratched card also pays this many seconds of the cats' income ("cheering"),
   *  so scratching by hand stays worthwhile all game long, not just before automation */
  /** 猫咪助威: for COMBO_WINDOW_MS after each hand-scratched card, cats work this much faster (+80%) */
  CHEER_BOOST: 0.8,
  /** must-win special cards also bring a lump of income (红利), in seconds of the shop's income */
  BONUS_SECONDS: { golden: 90, daily: 300 } as Record<string, number>,
  /** combo: max stacks, prize bonus per stack, window in ms */
  COMBO_MAX: 10,
  COMBO_BONUS: 0.08,
  COMBO_WINDOW_MS: 12_000,
  /** golden & daily cards */
  GOLDEN_MULT: 7,
  GOLDEN_MIN_LEVEL: 3,
  DAILY_MULT: 3,
  DAILY_MIN_LEVEL: 3,
  /** red-envelope events */
  EVENT_MIN_S: 80,
  EVENT_MAX_S: 200,
  EVENT_LIFETIME_S: 14,
  FRENZY_MULT: 6,
  FRENZY_S: 30,
  /** offline */
  OFFLINE_BASE_H: 2,
  OFFLINE_EFFICIENCY: 0.6,
  /** prestige: fu = floor((runEarned / PRESTIGE_DIVISOR)^(1/PRESTIGE_ROOT)) */
  PRESTIGE_DIVISOR: 1e9,
  PRESTIGE_ROOT: 3,
  FU_BONUS: 0.06,
  /** collection: completing all prize levels of a tier boosts its prizes */
  COLLECTION_BONUS: 0.5,
  ACHIEVEMENT_BONUS: 0.02,
};

/* ---------------- upgrades (bought with coins, reset on prestige) ---------------- */

export type UpgradeId = 'luck' | 'gild' | 'catfood' | 'paw' | 'blade' | 'radar' | 'pillow';

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  icon: string;
  desc: string;
  max: number; // Infinity for unlimited
  baseCost: number;
  costGrowth: number;
}

export const UPGRADES: UpgradeDef[] = [
  { id: 'paw', name: '肉垫按摩', icon: '🐾', desc: '亲手刮卡的奖金倍数 +1', max: 50, baseCost: 60, costGrowth: 12 },
  { id: 'blade', name: '金刚刮片', icon: '🪒', desc: '刮痕更宽，图案和号码刮出更少一点就算刮开', max: 6, baseCost: 40, costGrowth: 6 },
  { id: 'luck', name: '好运铃铛', icon: '🔔', desc: '每级让所有中奖概率再提高 5%', max: 15, baseCost: 500, costGrowth: 10 },
  { id: 'catfood', name: '高级猫粮', icon: '🍗', desc: '所有猫咪刮卡速度 ×1.3', max: Infinity, baseCost: 1500, costGrowth: 30 },
  { id: 'gild', name: '镀金印刷', icon: '🪙', desc: '所有奖金 ×1.3', max: Infinity, baseCost: 5000, costGrowth: 45 },
  { id: 'radar', name: '红包雷达', icon: '📡', desc: '红包出现得更频繁（-12% 间隔）', max: 5, baseCost: 5000, costGrowth: 12 },
  { id: 'pillow', name: '午睡软垫', icon: '🛏️', desc: '离线收益上限 +1 小时', max: 10, baseCost: 3000, costGrowth: 10 },
];

/* ---------------- talents (bought with 福, permanent) ---------------- */

export type TalentId =
  | 'starter' | 'autonext' | 'veterans' | 'school1' | 'lucky' | 'rain' | 'goldmaster'
  | 'tier9' | 'tier10' | 'tier11' | 'tier12' | 'dream' | 'school2' | 'fortune' | 'handofgold' | 'keeper';

export interface TalentDef {
  id: TalentId;
  name: string;
  icon: string;
  desc: string;
  cost: number;
  requires?: TalentId;
}

export const TALENTS: TalentDef[] = [
  { id: 'starter', name: '开张大吉', icon: '🎉', desc: '每次转运后自带 2000 金币，并直接解锁「幸运号码」', cost: 1 },
  { id: 'autonext', name: '自动续卡', icon: '🔁', desc: '刮完一张自动买下一张同款卡', cost: 1 },
  { id: 'keeper', name: '老物件', icon: '🧰', desc: '转运时保留「金刚刮片」「红包雷达」「午睡软垫」等级', cost: 2 },
  { id: 'tier9', name: '星河二十一点', icon: '🌌', desc: '解锁第 9 种卡「星河二十一点」', cost: 3 },
  { id: 'school1', name: '猫咪学堂', icon: '🎓', desc: '所有猫咪速度 ×2', cost: 3 },
  { id: 'veterans', name: '老员工', icon: '🐈', desc: '转运后前三个柜台各自带 10 只猫', cost: 4, requires: 'starter' },
  { id: 'rain', name: '红包雨', icon: '🧧', desc: '红包出现间隔 ×0.6', cost: 4 },
  { id: 'lucky', name: '招财体质', icon: '🍀', desc: '好运铃铛上限 +5 级，中奖率上限 80% → 90%', cost: 6 },
  { id: 'dream', name: '美梦成真', icon: '💤', desc: '离线收益效率 60% → 100%，上限 ×2', cost: 6 },
  { id: 'goldmaster', name: '金卡大师', icon: '🌟', desc: '金卡奖金 ×7 → ×15', cost: 8 },
  { id: 'tier10', name: '九命宾果', icon: '🔢', desc: '解锁第 10 种卡「九命宾果」', cost: 10, requires: 'tier9' },
  { id: 'handofgold', name: '点金爪', icon: '🫳', desc: '亲手刮卡的奖金和猫咪助威再 ×3', cost: 25 },
  { id: 'school2', name: '猫咪大学', icon: '🏛️', desc: '所有猫咪速度再 ×3', cost: 40, requires: 'school1' },
  { id: 'tier11', name: '金喵集字', icon: '🐾', desc: '解锁第 11 种卡「金喵集字」', cost: 80, requires: 'tier10' },
  { id: 'fortune', name: '福星高照', icon: '🌠', desc: '每点福气的加成 6% → 10%', cost: 150 },
  { id: 'tier12', name: '福满乾坤', icon: '🪭', desc: '解锁第 12 种卡「福满乾坤」', cost: 400, requires: 'tier11' },
];

/* ---------------- challenges (restricted runs with permanent rewards; never expire) ---------------- */

export type ChallengeId = 'nocats' | 'noluck' | 'noenvelopes' | 'onetier' | 'speedrun' | 'nocombo' | 'noupgrades' | 'notalents';

export type ChallengeGoal =
  | { kind: 'tier'; tier: number } // unlock this tier
  | { kind: 'earn'; coins: number } // earn this much this run
  | { kind: 'fu'; minutes: number }; // within this many minutes, reach a 转运 worth ¾ of your 福 (at least 3)

export interface ChallengeDef {
  id: ChallengeId;
  name: string;
  icon: string;
  /** the restriction while the challenge runs */
  rule: string;
  goal: ChallengeGoal;
  /** the permanent reward, in words */
  reward: string;
}

export const CHALLENGES: ChallengeDef[] = [
  { id: 'nocats', name: '徒手开店', icon: '✋', rule: '这一轮不能雇猫，全靠亲手刮', goal: { kind: 'tier', tier: 5 }, reward: '亲手刮的奖金永久 ×1.5' },
  { id: 'noluck', name: '不信运气', icon: '🔕', rule: '好运铃铛不起作用，也不能买', goal: { kind: 'earn', coins: 3e11 }, reward: '所有奖金永久 ×1.25' },
  { id: 'noenvelopes', name: '红包绝缘', icon: '🚫', rule: '这一轮不会飘来红包', goal: { kind: 'tier', tier: 6 }, reward: '红包出现得更勤（间隔 ×0.8）' },
  { id: 'onetier', name: '一心一意', icon: '1️⃣', rule: '只能经营第 1 种卡，不能解锁新卡', goal: { kind: 'earn', coins: 4e8 }, reward: '所有猫咪速度永久 ×1.5' },
  { id: 'speedrun', name: '闪电转运', icon: '⚡', rule: '限时：从开始算起 30 分钟内', goal: { kind: 'fu', minutes: 30 }, reward: '转运获得的福气永久 ×1.2' },
  { id: 'nocombo', name: '慢工细活', icon: '🐢', rule: '这一轮没有连刮加成', goal: { kind: 'earn', coins: 3e11 }, reward: '连刮上限 +5 层' },
  { id: 'noupgrades', name: '白手起家', icon: '🧺', rule: '这一轮不能买升级', goal: { kind: 'tier', tier: 5 }, reward: '所有升级永久 8 折' },
  { id: 'notalents', name: '从头再来', icon: '🌀', rule: '这一轮所有天赋都不起作用', goal: { kind: 'tier', tier: 6 }, reward: '离线收益上限永久 +2 小时' },
];

/* ---------------- achievements (permanent, each +2% prizes) ---------------- */

export type StatKey =
  | 'handCards' | 'catCards' | 'catsOwned' | 'lifetimeEarned' | 'bestMult' | 'tiersUnlocked'
  | 'prestiges' | 'goldenCards' | 'giftsMade' | 'giftsOpened' | 'collectionsDone' | 'bestCombo'
  | 'eventsCaught' | 'jackpots' | 'dailyClaims' | 'challenges';

export interface AchievementDef {
  id: string;
  name: string;
  desc: string;
  stat: StatKey;
  goal: number;
  icon: string;
  /** a keepsake only: adds no income (gift-card achievements must never reward sharing) */
  badge?: boolean;
}

function ach(stat: StatKey, icon: string, list: [number, string, string][]): AchievementDef[] {
  return list.map(([goal, name, desc]) => ({ id: `${stat}_${goal}`, stat, goal, name, desc, icon }));
}

export const ACHIEVEMENTS: AchievementDef[] = [
  ...ach('handCards', '✋', [
    [1, '第一刮', '亲手刮开第 1 张卡'],
    [25, '手感来了', '亲手刮开 25 张卡'],
    [200, '刮卡熟练工', '亲手刮开 200 张卡'],
    [1000, '指尖生花', '亲手刮开 1000 张卡'],
    [5000, '刮刮宗师', '亲手刮开 5000 张卡'],
  ]),
  ...ach('catsOwned', '🐱', [
    [1, '第一位员工', '雇第 1 只猫'],
    [25, '猫咪小铺', '同时拥有 25 只猫'],
    [100, '百猫争鸣', '同时拥有 100 只猫'],
    [500, '猫咪帝国', '同时拥有 500 只猫'],
    [2000, '喵星殖民', '同时拥有 2000 只猫'],
  ]),
  ...ach('lifetimeEarned', '💴', [
    [1e3, '小有积蓄', '累计赚到 1000 金币'],
    [1e6, '百万富喵', '累计赚到 100 万金币'],
    [1e9, '十亿身家', '累计赚到 10 亿金币'],
    [1e12, '富可敌国', '累计赚到 1 万亿金币'],
    [1e15, '富甲一方', '累计赚到 1000 万亿金币'],
    [1e18, '财神转世', '累计赚到 100 亿亿金币'],
    [1e24, '宇宙首富', '累计赚到 1 秭金币'],
  ]),
  ...ach('bestMult', '🎯', [
    [10, '好运开始', '单张刮出 10 倍奖'],
    [25, '大奖得主', '单张刮出 25 倍奖'],
    [100, '巨奖临门', '单张刮出 100 倍奖'],
    [1000, '天选之喵', '单张刮出 1000 倍头奖'],
  ]),
  ...ach('tiersUnlocked', '🗂️', [
    [3, '多点尝试', '解锁 3 种刮刮卡'],
    [6, '卡种收藏家', '解锁 6 种刮刮卡'],
    [8, '全柜台营业', '解锁 8 种刮刮卡'],
    [12, '十二金卡', '解锁全部 12 种刮刮卡'],
  ]),
  ...ach('prestiges', '🔄', [
    [1, '时来运转', '第 1 次转运'],
    [5, '运势如虹', '转运 5 次'],
    [15, '轮回之喵', '转运 15 次'],
  ]),
  ...ach('goldenCards', '🌟', [
    [1, '金光闪闪', '刮开第 1 张金卡'],
    [10, '点石成金', '刮开 10 张金卡'],
    [50, '金卡收割机', '刮开 50 张金卡'],
  ]),
  ...ach('eventsCaught', '🧧', [
    [1, '眼疾手快', '抢到第 1 个红包'],
    [25, '红包猎手', '抢到 25 个红包'],
  ]),
  ...ach('bestCombo', '🔥', [
    [5, '手气正旺', '连刮达到 5 层'],
    [10, '停不下来', '连刮达到满层 10 层'],
  ]),
  ...ach('collectionsDone', '📖', [
    [1, '图鉴一页', '集齐 1 种卡的全部奖级'],
    [4, '图鉴半本', '集齐 4 种卡的全部奖级'],
    [12, '图鉴大全', '集齐全部 12 种卡的奖级'],
  ]),
  ...ach('jackpots', '👑', [[1, '头奖！', '任意方式刮出 1 次头奖'], [10, '头奖专业户', '刮出 10 次头奖']]),
  // gift-card achievements are keepsakes: making or opening a gift never earns coins or bonuses
  ...ach('giftsMade', '🎁', [[1, '心意送达', '做 1 张送人的刮刮卡'], [5, '惊喜制造机', '做 5 张送人的刮刮卡']]).map((a) => ({ ...a, badge: true })),
  ...ach('giftsOpened', '💌', [[1, '收到惊喜', '刮开 1 张别人送你的卡']]).map((a) => ({ ...a, badge: true })),
  ...ach('challenges', '🏅', [[1, '迎难而上', '完成 1 个挑战'], [4, '身经百战', '完成 4 个挑战'], [8, '挑战大师', '完成全部 8 个挑战']]),
  ...ach('dailyClaims', '👛', [[1, '每日福袋', '领取 1 次每日福袋'], [7, '常来坐坐', '领取 7 次每日福袋']]),
];
