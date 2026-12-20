export type GiftTemplateId = 'birthday' | 'love' | 'gender' | 'redpacket' | 'food' | 'lottery' | 'thanks' | 'custom';
export type GiftThemeId = 'sunset' | 'rose' | 'sky' | 'mint' | 'violet' | 'gold' | 'night';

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
  mode: 'fixed' | 'random';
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
    id: 'gender', name: '性别揭晓', icon: '👶', desc: '让亲友亲手刮出答案', theme: 'violet', mode: 'fixed',
    cover: '是男孩还是女孩？', headline: '', message: '', emoji: '🍼',
    headlineHint: '先点上面的 男孩 / 女孩', messageHint: '一句欢迎词', headlineRequired: '先选是男孩还是女孩',
  },
  {
    id: 'redpacket', name: '红包口令', icon: '🧧', desc: '把红包口令藏起来', theme: 'gold', mode: 'fixed',
    cover: '刮开领红包', headline: '恭喜发财', message: '口令：', emoji: '🧧',
    headlineHint: '一句吉利话', messageHint: '把红包口令写在这里', messageRequired: '把红包口令写上再发吧',
  },
  {
    id: 'food', name: '今天吃什么', icon: '🍜', desc: '每刮一次随机一个答案', theme: 'mint', mode: 'random',
    cover: '今天吃什么？刮！', options: ['火锅', '烧烤', '麻辣烫', '寿司', '炸鸡', '螺蛳粉', '饺子', '汉堡'], emoji: '🍜', redraw: true,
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
    id: 'custom', name: '自由创作', icon: '✨', desc: '想藏什么都可以', theme: 'night', mode: 'fixed',
    cover: '刮开有惊喜', headline: '惊喜！', message: '', emoji: '🎁',
    headlineHint: '刮开后最大的那行字', messageHint: '补充说明（可不填）',
  },
];

export const templateById = (id: GiftTemplateId) => GIFT_TEMPLATES.find((t) => t.id === id)!;
export const themeById = (id: GiftThemeId) => GIFT_THEMES.find((t) => t.id === id) ?? GIFT_THEMES[0];

export const EMOJI_CHOICES = ['🎁', '🎂', '💗', '🌹', '🧧', '🎉', '🍀', '⭐', '🐱', '👶', '👧', '👦', '🍜', '🍰', '🌷', '🏆', '💍', '✈️'];
