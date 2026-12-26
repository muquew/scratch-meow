import { lang, t } from '../i18n';

export type GiftTemplateId =
  | 'birthday' | 'love' | 'pick3' | 'newyear' | 'gender' | 'redpacket' | 'food' | 'lottery'
  | 'thanks' | 'sorry' | 'cheer' | 'congrats' | 'custom';
export type GiftThemeId = 'sunset' | 'rose' | 'red' | 'sky' | 'mint' | 'violet' | 'gold' | 'night';

export interface GiftTheme {
  id: GiftThemeId;
  name: string;
  /** page background */
  bg: string;
  /** card paper */
  paper: string;
  accent: string;
  ink: string;
}

export const GIFT_THEMES: GiftTheme[] = [
  { id: 'sunset', name: '橘子汽水', bg: 'linear-gradient(160deg,#FFB36B 0%,#FF7A59 100%)', paper: '#FFF6EC', accent: '#FF7A3D', ink: '#3A2216' },
  { id: 'rose', name: '樱花', bg: 'linear-gradient(160deg,#FFB8CF 0%,#FF7FA8 100%)', paper: '#FFF3F7', accent: '#F0507F', ink: '#45192A' },
  { id: 'red', name: '中国红', bg: 'linear-gradient(160deg,#FF7A63 0%,#D7263D 100%)', paper: '#FFF5EE', accent: '#C8102E', ink: '#4A1010' },
  { id: 'sky', name: '晴空', bg: 'linear-gradient(160deg,#8FD3FF 0%,#4C9BFF 100%)', paper: '#F1F8FF', accent: '#2F7FEA', ink: '#13304F' },
  { id: 'mint', name: '薄荷', bg: 'linear-gradient(160deg,#9BEBC8 0%,#3FC19A 100%)', paper: '#F0FCF6', accent: '#1FA97F', ink: '#123A2D' },
  { id: 'violet', name: '葡萄', bg: 'linear-gradient(160deg,#C9B3FF 0%,#8A63F2 100%)', paper: '#F6F1FF', accent: '#7A4FE8', ink: '#271A4A' },
  { id: 'gold', name: '鎏金', bg: 'linear-gradient(160deg,#FFE08A 0%,#F2A93B 100%)', paper: '#FFF9E8', accent: '#D98A00', ink: '#3D2A05' },
  { id: 'night', name: '夜空', bg: 'linear-gradient(160deg,#3B3F7A 0%,#151832 100%)', paper: '#FFFDF7', accent: '#5B5FD6', ink: '#1B1C33' },
];

export interface GiftTemplate {
  id: GiftTemplateId;
  name: string;
  icon: string;
  desc: string;
  theme: GiftThemeId;
  cover: string;
  /** fixed: one answer · random: one option drawn per scratch · pick: three boxes, only one may be scratched */
  mode: 'fixed' | 'random' | 'pick';
  headline?: string;
  message?: string;
  emoji?: string;
  options?: string[];
  /** placeholder hints for the editor */
  headlineHint?: string;
  messageHint?: string;
  /** the prefilled message is only a prompt: the card can't be sent until it says more */
  messageRequired?: string;
  /** the headline must be chosen by the sender (no preset answer that could be sent by mistake) */
  headlineRequired?: string;
  /** random cards: may the receiver scratch again for another answer? (not for 谁洗碗) */
  redraw?: boolean;
  /** offered in Chinese only (红包口令 is about a Chinese payment app's red packets); a received card still opens */
  zhOnly?: boolean;
  /** The card's emoji in English, where the Chinese one doesn't fit (🍜 over "Pizza"). */
  emojiEn?: string;
}

export const GIFT_TEMPLATES: GiftTemplate[] = [
  {
    id: 'birthday', name: '生日惊喜', icon: '🎂', desc: '把生日礼物藏在涂层下', theme: 'sunset', mode: 'fixed',
    cover: '寿星专属 · 刮开有礼', headline: '生日快乐！', message: '今晚的火锅我请，礼物在路上～', emoji: '🎂',
    headlineHint: '比如：生日快乐！', messageHint: '想对 TA 说的话 / 礼物线索',
  },
  {
    id: 'love', name: '心动告白', icon: '💌', desc: '有些话，刮开才说', theme: 'rose', mode: 'fixed',
    cover: '只给你看的秘密', headline: '我喜欢你', message: '从第一次见面就开始了。', emoji: '💗',
    headlineHint: '一句最想说的话', messageHint: '补充几句（可不填）',
  },
  {
    id: 'pick3', name: '三选一盲盒', icon: '🎁', desc: '三个格子只能刮一个', theme: 'violet', mode: 'pick',
    cover: '选一个，只能刮一个', options: ['奶茶一杯', '按摩十分钟', '家务我包一天'], message: '截图找我兑现～', emoji: '🎁',
    messageHint: '刮完后显示的话，比如：截图找我兑现',
  },
  {
    id: 'newyear', name: '新年祝福', icon: '🧨', desc: '拜年不止发红包', theme: 'red', mode: 'fixed',
    cover: '新年好运 · 刮开接福', headline: '新年快乐！', message: '愿你新的一年好运常在，所愿皆成。', emoji: '🧨',
    headlineHint: '新年快乐！', messageHint: '新年祝福 / 一个小愿望',
  },
  {
    id: 'gender', name: '性别揭晓', icon: '👶', desc: '让亲友亲手刮出答案', theme: 'violet', mode: 'fixed',
    cover: '是男孩还是女孩？', headline: '', message: '', emoji: '🍼',
    headlineHint: '点下面的 男孩 / 女孩', messageHint: '一句欢迎词', headlineRequired: '先选是男孩还是女孩',
  },
  {
    id: 'redpacket', name: '红包口令', icon: '🧧', desc: '把红包口令藏起来', theme: 'gold', mode: 'fixed',
    cover: '刮开领红包', headline: '恭喜发财', message: '口令：', emoji: '🧧',
    headlineHint: '一句吉利话', messageHint: '把红包口令写在这里', messageRequired: '把红包口令写上再发吧', zhOnly: true,
  },
  {
    id: 'food', name: '今天吃什么', icon: '🍜', desc: '每刮一次随机一个答案', theme: 'mint', mode: 'random',
    cover: '今天吃什么？刮！', options: ['火锅', '烧烤', '麻辣烫', '寿司', '炸鸡', '螺蛳粉', '饺子', '汉堡'], emoji: '🍜', emojiEn: '🍽️', redraw: true,
  },
  {
    id: 'lottery', name: '随机抽签', icon: '🎲', desc: '谁洗碗？刮了就知道', theme: 'sky', mode: 'random',
    cover: '天意如此，刮开认命', options: ['你洗碗', '我洗碗', '一起洗', '明天再说'], emoji: '🎲', redraw: false,
  },
  {
    id: 'thanks', name: '感谢卡', icon: '🌷', desc: '给帮过你的人一个惊喜', theme: 'mint', mode: 'fixed',
    cover: '有句话想对你说', headline: '谢谢你！', message: '这次真的多亏有你。', emoji: '🌷',
    headlineHint: '谢谢你！', messageHint: '具体感谢什么',
  },
  {
    id: 'sorry', name: '道歉卡', icon: '🥺', desc: '当面说不出口的对不起', theme: 'sky', mode: 'fixed',
    cover: '对不起，请刮开', headline: '我错了', message: '原谅我这一次好不好？奶茶我包了。', emoji: '🥺',
    headlineHint: '我错了 / 对不起', messageHint: '为什么道歉、想怎么补偿',
  },
  {
    id: 'cheer', name: '加油打气', icon: '💪', desc: '考试面试前给 TA 力量', theme: 'sunset', mode: 'fixed',
    cover: '给你一点力量', headline: '你一定行！', message: '不管结果怎样，我都在。', emoji: '💪',
    headlineHint: '你一定行！', messageHint: '想对 TA 说的鼓励',
  },
  {
    id: 'congrats', name: '祝贺卡', icon: '🎓', desc: '毕业、升职、上岸都值得', theme: 'gold', mode: 'fixed',
    cover: '有个好消息要宣布', headline: '恭喜你！', message: '这是你应得的，必须庆祝一下！', emoji: '🎓',
    headlineHint: '恭喜毕业！/ 恭喜上岸！', messageHint: '祝贺的话 / 庆祝安排',
  },
  {
    id: 'custom', name: '自由创作', icon: '✨', desc: '想藏什么都可以', theme: 'night', mode: 'fixed',
    cover: '刮开有惊喜', headline: '惊喜！', message: '', emoji: '🎁',
    headlineHint: '刮开后最大的那行字', messageHint: '补充说明（可不填）',
  },
];

export const templateById = (id: GiftTemplateId) => GIFT_TEMPLATES.find((x) => x.id === id)!;

/** The templates offered on the list in the player's language. */
export const offeredTemplates = () => GIFT_TEMPLATES.filter((x) => !x.zhOnly || lang() === 'zh');

/**
 * What the editor fills in from a template, in the player's language: an English player sends an
 * English card. (The Chinese texts above stay the template's own: a link leaves out a Chinese cover
 * equal to them, and a received card fills it back in.)
 */
export function templateTexts(tpl: GiftTemplate): { cover: string; headline?: string; message?: string; options?: string[] } {
  return {
    cover: t(tpl.cover),
    headline: tpl.headline && t(tpl.headline),
    message: tpl.message && t(tpl.message),
    options: tpl.options?.map((o) => t(o)),
  };
}

function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/** Text colour for words printed straight on a theme's background: white or the theme's ink,
 *  whichever stays more readable across the whole gradient. */
export function headInk(theme: GiftTheme): string {
  const stops = (theme.bg.match(/#[0-9a-fA-F]{6}/g) ?? ['#000000']).map(luminance);
  const worst = (l: number) => Math.min(...stops.map((s) => contrast(l, s)));
  return worst(1) >= worst(luminance(theme.ink)) ? '#ffffff' : theme.ink;
}
export const themeById = (id: GiftThemeId) => GIFT_THEMES.find((x) => x.id === id) ?? GIFT_THEMES[0];

export const EMOJI_CHOICES = ['🎁', '🎂', '💗', '🌹', '🧧', '🧨', '🎉', '🍀', '⭐', '🐱', '👶', '👧', '👦', '🍜', '🍰', '🌷', '🏆', '🎓', '💪', '🥺', '💍', '✈️'];

/** A 三选一 card always has exactly this many boxes. */
export const PICK_BOXES = 3;
