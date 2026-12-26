import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import { ACHIEVEMENTS, TALENTS, TIERS, UPGRADES, type ChallengeId, type TalentId, type UpgradeId } from './config';
import { bus, type RevealSummary } from './bus';
import { catCost, collectionComplete, maxAffordableCats, tierDef, totalCats, totalIncome, unlockCost, upgradeCost, upgradeMax } from './economy';
import { formatNumber } from './format';
import * as L from './logic';
import { defaultRng } from './rng';
import { initialState, type GameState } from './state';
import { defaultSettings, MINE_KEPT, type GiftBook, type SaveFile, type Settings } from './save';
import { seedFromCode, type GiftRecord } from '../gift/codec';
import { t } from '../i18n';

export type Tab = 'scratch' | 'cats' | 'upgrades' | 'gift' | 'me';

export interface Toast {
  id: number;
  icon: string;
  title: string;
  body?: string;
  tone: 'gold' | 'info' | 'good';
}

export type Modal =
  | { kind: 'offline'; report: L.OfflineReport }
  | { kind: 'prestige' }
  | { kind: 'reward'; reward: L.EventReward }
  | { kind: 'bigwin'; summary: RevealSummary }
  | { kind: 'export' }
  | { kind: 'import' }
  | { kind: 'reset' }
  | { kind: 'about' }
  | { kind: 'rules'; tier: number }
  | { kind: 'challenge'; id: ChallengeId }
  | { kind: 'abandon' }
  | { kind: 'break'; minutes: number }
  | { kind: 'ending' }
  | { kind: 'tutorial' };

export interface UiState {
  tab: Tab;
  toasts: Toast[];
  modal: Modal | null;
  /** modals waiting their turn (one dialog at a time) */
  queue: Modal[];
  /** while a gift card is open, game dialogs wait until the player leaves it */
  holdModals: boolean;
  /** another tab/window saved newer progress; this one stops saving */
  stale: boolean;
  /** a newer version of the web app has been installed; reloading picks it up */
  updateReady: boolean;
  lastReveal: RevealSummary | null;
  /** achievements the player has looked at (for the red dot) */
  seenAchievements: number;
  ready: boolean;
  /** this sitting: when it started and where the counters stood, for the session summary */
  session: SessionInfo;
  /** bumped when the current tab is tapped again */
  retap: number;
  /** the clock as of the last tick (the game's own clock never runs backwards; this is "now" for display) */
  now: number;
  /** which half of the 升级 page is showing */
  upgradesSeg: 'upg' | 'fu';
  /** a place on the next screen to bring into view (consumed by that screen) */
  jump: 'unlock' | null;
  /** the last save could not be written (storage full or blocked) */
  saveFailed: boolean;
}

export interface SessionInfo {
  start: number;
  handCards: number;
  earned: number;
  /** last break (a pause of 5+ minutes, or the break note) */
  lastBreak: number;
}

/** The tab open in this visit (session storage): a refresh returns to it. */
export const TAB_KEY = 'guaguamiao.tab';
const TABS_KNOWN: readonly Tab[] = ['scratch', 'cats', 'upgrades', 'gift', 'me'];
/** The tab this visit was on before a refresh, if any. */
export function savedTab(): Tab | null {
  try {
    const t = sessionStorage.getItem(TAB_KEY) as Tab | null;
    return t && TABS_KNOWN.includes(t) ? t : null;
  } catch {
    return null;
  }
}

/** A pause this long counts as a break. */
const BREAK_GAP_MS = 5 * 60_000;
/** The break note waits this long after a card opens (the result, and a big-win dialog, come first). */
const CALM_AFTER_REVEAL_MS = 4000;

/** The game's tutorial waits while the player is busy making a gift card (a new player who came in
 *  through a friend's card); every other dialog may show there. */
const mayShowNow = (ui: UiState, m: Modal) => !(m.kind === 'tutorial' && ui.tab === 'gift');

/** Take the next dialog in line that may show right now (or null). */
function takeNext(ui: UiState): Modal | null {
  const i = ui.queue.findIndex((m) => mayShowNow(ui, m));
  return i < 0 ? null : ui.queue.splice(i, 1)[0];
}

export interface Store {
  game: GameState;
  settings: Settings;
  gifts: GiftBook;
  ui: UiState;

  load(save: SaveFile, now: number): void;
  setTab(tab: Tab): void;
  /** go to 升级 › 转运 · 天赋 */
  openTalents(): void;
  /** go to 猫咪 and bring the next card to unlock into view */
  openUnlock(): void;
  setUpgradesSeg(seg: 'upg' | 'fu'): void;
  clearJump(): void;
  setSaveFailed(failed: boolean): void;
  buyCard(tier?: number): boolean;
  takeFreeCard(): boolean;
  reveal(): RevealSummary | null;
  selectPending(uid: string): void;
  claimDaily(): void;
  setManualTier(tier: number): void;
  buyCats(tier: number, count?: number): number;
  unlockTier(tier: number): void;
  buyUpgrade(id: UpgradeId): void;
  buyTalent(id: TalentId): void;
  prestige(): number;
  startChallenge(id: ChallengeId): number;
  abandonChallenge(): void;
  catchEvent(): void;
  tick(now: number): void;
  applyOffline(now: number): void;
  setSetting<K extends keyof Settings>(key: K, value: Settings[K]): void;
  /** `stillValid`: asked again when the news' turn comes (a tip about something already done is dropped) */
  toast(t: Omit<Toast, 'id'>, stillValid?: () => boolean, hooks?: ToastHooks): void;
  dismissToast(id: number): void;
  openModal(m: Modal): void;
  closeModal(): void;
  setHoldModals(hold: boolean): void;
  setStale(): void;
  setUpdateReady(): void;
  markHint(key: string): void;
  markAchievementsSeen(): void;
  addMadeGift(r: GiftRecord): void;
  deleteMadeGift(id: string): void;
  addReceivedGift(r: GiftRecord): void;
  replaceAll(save: SaveFile): void;
  resetAll(): void;
  snapshot(): SaveFile;
}

let toastSeq = 0;
/** Told when a piece of news is actually shown, or dropped without being shown. */
export interface ToastHooks {
  shown?(): void;
  dropped?(): void;
}
const toastQueue: { t: Toast; valid?: () => boolean; hooks?: ToastHooks }[] = [];
/** Tips waiting in line (each is marked as seen only once it has really been shown). */
const queuedTips = new Set<string>();
const toastTimers = new Map<number, ReturnType<typeof setTimeout>>();
/** How long one piece of news stays up (shorter while more news is waiting). */
const TOAST_MS = 3000;
const TOAST_BUSY_MS = 2000;
let lastTick = 0;
let lastInputAt = Date.now();
/**
 * An open game that nobody has touched for this long counts as away, like a closed one: the shop
 * earns nothing more live, and the whole stretch is credited on return the way time away is —
 * capped (午睡软垫) and at the away rate. Leaving the app open doesn't get around the cap.
 */
export const AWAY_AFTER_MS = 5 * 60_000;
let awayInPlace = false;
/** Called on any touch/key: lets an untouched, open app count as a break. */
export function noteUserInput(now: number) {
  lastInputAt = now;
}
let lastCatToast = 0;
/** Cats' wins only interrupt you when they matter: worth at least this many seconds of income… */
const CAT_TOAST_MIN_SECONDS = 60;
/** …and no more often than this (jackpots always show). */
const CAT_TOAST_GAP_MS = 30_000;

function handleGameEvents(
  events: L.GameEvent[],
  push: (t: Omit<Toast, 'id'>) => void,
  fmt: (n: number) => string,
  income: () => number = () => 0,
) {
  for (const e of events) {
    switch (e.type) {
      case 'achievement': {
        const a = ACHIEVEMENTS.find((x) => x.id === e.id);
        if (a) {
          const desc = t(a.desc);
          push({ icon: a.icon, title: t('成就达成：{name}', { name: t(a.name) }), body: a.badge ? t('{desc} · 纪念徽章', { desc }) : t('{desc} · 奖金 +2%', { desc }), tone: 'gold' });
        }
        bus.emit({ type: 'achievement', id: e.id });
        break;
      }
      case 'collection': {
        const def = tierDef(e.tier);
        push({ icon: '📖', title: t('集齐「{card}」全部奖级', { card: t(def.name) }), body: t('这种卡奖金永久 ×1.5'), tone: 'gold' });
        bus.emit({ type: 'collection', tier: e.tier });
        break;
      }
      case 'challenge': {
        const def = L.challengeDef(e.id);
        if (e.result === 'done') {
          push({ icon: def.icon, title: t('挑战完成：{name}', { name: t(def.name) }), body: t(def.reward), tone: 'gold' });
          bus.emit({ type: 'achievement', id: `challenge_${e.id}` });
        } else {
          push({ icon: '⏱️', title: t('挑战「{name}」时间到了', { name: t(def.name) }), body: t('这一轮照常继续，随时可再试'), tone: 'info' });
        }
        break;
      }
      case 'milestone': {
        const def = tierDef(e.tier);
        push({ icon: '⚡', title: t('{cat}团队壮大到 {n} 只', { cat: t(def.cat.breed), n: e.cats }), body: t('「{card}」柜台速度 ×2', { card: t(def.name) }), tone: 'good' });
        bus.emit({ type: 'milestone', tier: e.tier, cats: e.cats });
        break;
      }
      case 'bigwin': {
        const now = Date.now();
        const worth = e.amount / Math.max(1e-9, income());
        const notable = e.level >= 7 ? worth >= 10 : worth >= CAT_TOAST_MIN_SECONDS && now - lastCatToast > CAT_TOAST_GAP_MS;
        if (e.by === 'cat' && notable) {
          lastCatToast = now;
          const def = tierDef(e.tier);
          push({
            icon: e.level >= 7 ? '👑' : '🎉',
            title: e.level >= 7 ? t('{cat}刮中头奖！', { cat: t(def.cat.breed) }) : t('{cat}刮中巨奖！', { cat: t(def.cat.breed) }),
            body: t('「{card}」+{amount}', { card: t(def.name), amount: fmt(e.amount) }),
            tone: 'gold',
          });
        }
        bus.emit({ type: 'bigwin', tier: e.tier, level: e.level, amount: e.amount, by: e.by });
        break;
      }
    }
  }
}

/**
 * One-time nudges toward the next thing to try. Each fires once, only for a player who hasn't
 * done that thing yet, the first time it becomes possible.
 */
const NUDGES: { key: string; when(g: GameState): boolean; toast(): Omit<Toast, 'id'> }[] = [
  {
    key: 'nudgeCat',
    when: (g) => totalCats(g) === 0 && g.prestiges === 0 && g.coins >= catCost(1, 0, 1),
    toast: () => ({ icon: '🐱', title: t('可以雇第一只猫了'), body: t('在「猫咪」页'), tone: 'good' }),
  },
  {
    key: 'nudgeUnlock',
    when: (g) => !g.tiers[1].unlocked && g.prestiges === 0 && g.coins >= unlockCost(2),
    toast: () => ({ icon: '🗂️', title: t('新卡可以解锁了'), body: t('在「猫咪」页底部'), tone: 'good' }),
  },
  {
    // the tip names 肉垫按摩, so it waits until that one is affordable (金刚刮片 is cheaper)
    key: 'nudgeUpgrade',
    when: (g) => g.prestiges === 0 && UPGRADES.every((u) => g.upgrades[u.id] === 0) && upgradeMax(g, 'paw') > 0 && g.coins >= upgradeCost('paw', 0, g),
    toast: () => ({ icon: '⬆️', title: t('可以买第一个升级了'), body: t('在「升级」页'), tone: 'good' }),
  },
  {
    key: 'nudgePrestige',
    when: (g) => g.prestiges === 0 && L.prestigeGain(g) >= 5,
    toast: () => ({ icon: '🔄', title: t('可以转运了'), body: t('在「升级 › 转运」'), tone: 'gold' }),
  },
];

/** A fresh start (转运, a challenge, an imported or cleared save): news about the old run is dropped. */
/** Shows one piece of news and starts its timer. */
let showToast: (t: Toast, hooks?: ToastHooks) => void = () => {};
/** Shows the next waiting news that still holds, if nothing is up and no gift card is open. */
let showNextToast: () => void = () => {};

function clearNews(set: (fn: (s: Store) => void) => void) {
  for (const t of toastTimers.values()) clearTimeout(t);
  toastTimers.clear();
  for (const q of toastQueue.splice(0)) q.hooks?.dropped?.();
  set((s) => {
    s.ui.toasts = [];
  });
}

function summarize(r: L.RevealResult): RevealSummary {
  return {
    uid: r.card.uid,
    tier: r.card.tier,
    kind: r.card.kind,
    level: r.card.level,
    units: r.card.units,
    base: r.base,
    bonus: r.bonus,
    prize: r.prize,
    cheer: r.cheer,
    manual: r.manual,
    combo: r.combo,
    comboMult: r.comboMult,
    kindMult: r.kindMult,
    payout: r.payout,
  };
}

export const useStore = create<Store>()(
  immer((set, get) => {
    const fmt = (n: number) => formatNumber(n, get().settings.numberFormat);
    const push = (t: Omit<Toast, 'id'>) => get().toast(t);
    showToast = (item, hooks) => {
      set((s) => {
        s.ui.toasts.push(item);
      });
      toastTimers.set(item.id, setTimeout(() => get().dismissToast(item.id), toastQueue.length ? TOAST_BUSY_MS : TOAST_MS));
      hooks?.shown?.();
    };
    showNextToast = () => {
      if (get().ui.toasts.length || get().ui.holdModals) return;
      while (toastQueue.length) {
        const next = toastQueue.shift()!;
        if (next.valid && !next.valid()) {
          next.hooks?.dropped?.();
          continue;
        }
        showToast(next.t, next.hooks);
        return;
      }
    };
    /** Run a logic action on an immer draft. Results are copied out while the draft is still
     *  alive, since drafts are revoked once `set` returns. */
    const mutate = <T>(fn: (g: GameState) => T): T => {
      let out!: T;
      set((s) => {
        const r = fn(s.game as GameState);
        out = r !== null && typeof r === 'object' ? (JSON.parse(JSON.stringify(r)) as T) : r;
      });
      return out;
    };

    return {
      game: initialState(Date.now()),
      settings: defaultSettings(),
      gifts: { made: [], received: [], mine: [] },
      ui: {
        tab: 'scratch', toasts: [], modal: null, queue: [], holdModals: false, stale: false, updateReady: false, lastReveal: null, seenAchievements: 0, ready: false,
        session: { start: 0, handCards: 0, earned: 0, lastBreak: 0 }, retap: 0, now: Date.now(), upgradesSeg: 'upg', jump: null, saveFailed: false,
      },

      load(save, now) {
        set((s) => {
          s.game = save.game;
          s.settings = save.settings;
          s.gifts = save.gifts;
          s.ui.seenAchievements = Object.keys(save.game.achievements).length;
          s.ui.ready = true;
          s.ui.now = now;
          s.ui.session = { start: now, handCards: save.game.stats.handCards, earned: save.game.stats.lifetimeEarned, lastBreak: now };
        });
        lastTick = now;
        lastInputAt = now;
      },

      setTab(tab) {
        set((s) => {
          // tapping the tab you're on starts that screen afresh (e.g. back to the 送卡 editor)
          if (s.ui.tab === tab) s.ui.retap++;
          s.ui.tab = tab;
          // a dialog that waited for the player to leave 送卡 (the tutorial) shows now
          if (!s.ui.holdModals && !s.ui.modal) s.ui.modal = takeNext(s.ui);
        });
      },

      openTalents() {
        get().setTab('upgrades');
        set((s) => {
          s.ui.upgradesSeg = 'fu';
        });
      },

      openUnlock() {
        get().setTab('cats');
        set((s) => {
          s.ui.jump = 'unlock';
        });
      },

      setUpgradesSeg(seg) {
        set((s) => {
          s.ui.upgradesSeg = seg;
        });
      },

      clearJump() {
        set((s) => {
          s.ui.jump = null;
        });
      },

      setSaveFailed(failed) {
        if (get().ui.saveFailed === failed) return;
        set((s) => {
          s.ui.saveFailed = failed;
        });
      },

      buyCard(tier) {
        const t = tier ?? get().game.manualTier;
        const card = mutate((g) => L.buyCard(g, t, defaultRng));
        if (card) {
          set((s) => {
            s.ui.lastReveal = null;
          });
          bus.emit({ type: 'purchase', what: 'card' });
        } else bus.emit({ type: 'denied' });
        return !!card;
      },

      takeFreeCard() {
        const card = mutate((g) => L.takeFreeCard(g, defaultRng, Date.now()));
        if (card) {
          set((s) => {
            s.ui.lastReveal = null;
          });
        }
        return !!card;
      },

      reveal() {
        const r = mutate((g) => L.revealCurrent(g, Date.now()));
        if (!r) return null;
        const summary = summarize(r);
        set((s) => {
          s.ui.lastReveal = summary;
        });
        bus.emit({ type: 'reveal', summary });
        handleGameEvents(r.events, push, fmt);
        if (summary.level >= 5 || summary.kind === 'golden' || summary.kind === 'daily') {
          // let the card's own reveal animation play first — unless the player has already moved on to
          // the next card by then: a dialog must never land on a card that is being scratched
          // (another dialog already up: it waits its turn behind that one, it is not lost)
          setTimeout(() => {
            const g = get().game;
            const movedOn = !!g.current && g.current.uid !== summary.uid && !g.current.revealed;
            if (!movedOn) get().openModal({ kind: 'bigwin', summary });
          }, 900);
        }
        return summary;
      },

      selectPending(uid) {
        mutate((g) => L.selectPending(g, uid));
        set((s) => {
          s.ui.lastReveal = null;
          s.ui.tab = 'scratch';
        });
      },

      claimDaily() {
        const card = mutate((g) => L.claimDaily(g, Date.now(), defaultRng));
        if (card) {
          bus.emit({ type: 'daily' });
          push({ icon: '👛', title: t('每日福袋已放进待刮区'), body: t('一张必中的「{card}」，奖金 ×3', { card: t(tierDef(card.tier).name) }), tone: 'good' });
        }
      },

      setManualTier(tier) {
        const g0 = get().game;
        // picking another card type puts a finished card away (its result has been seen): the picked
        // type's card is shown, ready to buy. A card still being scratched stays where it is.
        const putAway = !!g0.current?.revealed && g0.current.tier !== tier && !!g0.tiers[tier - 1]?.unlocked;
        mutate((g) => {
          if (!g.tiers[tier - 1]?.unlocked) return;
          g.manualTier = tier;
          if (putAway) g.current = null;
        });
        if (putAway) {
          set((s) => {
            s.ui.lastReveal = null;
          });
        }
      },

      buyCats(tier, count) {
        const g0 = get().game;
        const mode = get().settings.buyMode;
        const n = count ?? (mode === 'max' ? maxAffordableCats(tier, g0.tiers[tier - 1].cats, g0.coins) : mode);
        if (n <= 0) {
          bus.emit({ type: 'denied' });
          return 0;
        }
        const before = g0.tiers[tier - 1].cats;
        const events = mutate((g) => L.buyCats(g, tier, n));
        const bought = get().game.tiers[tier - 1].cats - before;
        if (bought > 0) bus.emit({ type: 'purchase', what: 'cat' });
        else bus.emit({ type: 'denied' });
        handleGameEvents(events, push, fmt);
        return bought;
      },

      unlockTier(tier) {
        const wasUnlocked = get().game.tiers[tier - 1].unlocked;
        const events = mutate((g) => L.unlockTier(g, tier));
        if (!wasUnlocked && get().game.tiers[tier - 1].unlocked) {
          const def = tierDef(tier);
          bus.emit({ type: 'purchase', what: 'unlock' });
          push({ icon: def.icon, title: t('新卡上架：「{card}」', { card: t(def.name) }), body: t(def.slogan), tone: 'good' });
          mutate((g) => {
            g.manualTier = tier;
          });
        }
        handleGameEvents(events, push, fmt);
      },

      buyUpgrade(id) {
        const ok = mutate((g) => L.buyUpgrade(g, id));
        bus.emit(ok ? { type: 'purchase', what: 'upgrade' } : { type: 'denied' });
      },

      buyTalent(id) {
        const ok = mutate((g) => L.buyTalent(g, id));
        bus.emit(ok ? { type: 'purchase', what: 'talent' } : { type: 'denied' });
        if (ok) {
          const def = L.talentDef(id);
          push({ icon: def.icon, title: t('天赋「{name}」已点亮', { name: t(def.name) }), body: t(def.desc), tone: 'gold' });
        }
      },

      startChallenge(id) {
        clearNews(set);
        const gain = mutate((g) => L.startChallenge(g, id, Date.now()));
        set((s) => {
          s.ui.lastReveal = null;
          s.ui.tab = 'scratch';
        });
        bus.emit({ type: 'prestige', gain });
        return gain;
      },

      abandonChallenge() {
        const id = get().game.challenge;
        mutate((g) => L.abandonChallenge(g));
        if (id) push({ icon: '🏳️', title: t('已放弃挑战「{name}」', { name: t(L.challengeDef(id).name) }), body: t('限制已解除，这一轮照常继续'), tone: 'info' });
      },

      prestige() {
        const ended = get().game.challenge;
        const gain = mutate((g) => L.prestige(g, Date.now()));
        if (gain > 0) clearNews(set);
        if (gain > 0 && ended) push({ icon: '🏁', title: t('挑战「{name}」已结束', { name: t(L.challengeDef(ended).name) }), body: t('转运会结束挑战，随时可再开'), tone: 'info' });
        if (gain > 0) {
          // with 福 to spend on a talent, the player stays where the talents are; otherwise the new run
          // starts on 刮卡
          const g = get().game;
          const canSpend = TALENTS.some((t) => L.canBuyTalent(g, t.id));
          set((s) => {
            s.ui.lastReveal = null;
            s.ui.tab = canSpend ? 'upgrades' : 'scratch';
            if (canSpend) s.ui.upgradesSeg = 'fu';
          });
          bus.emit({ type: 'prestige', gain });
        }
        return gain;
      },

      catchEvent() {
        const reward = mutate((g) => L.catchEvent(g, Date.now(), defaultRng));
        if (reward) {
          bus.emit({ type: 'event', reward });
          get().openModal({ kind: 'reward', reward });
        }
      },

      tick(now) {
        const dt = lastTick ? now - lastTick : 0;
        lastTick = now;
        if (get().ui.now !== now) {
          set((s) => {
            s.ui.now = now;
          });
        }
        if (dt <= 0) return;
        if (dt >= BREAK_GAP_MS) {
          // they were away: that was a break, and coming back starts a new sitting
          const g = get().game;
          set((s) => {
            s.ui.session = { start: now, handCards: g.stats.handCards, earned: g.stats.lifetimeEarned, lastBreak: now };
          });
        } else if (now - lastInputAt >= BREAK_GAP_MS) {
          // the app stayed open but nobody touched it: that counts as a break too
          set((s) => {
            s.ui.session.lastBreak = now;
          });
        }
        if (dt > 60_000) {
          get().applyOffline(now);
          return;
        }
        if (now - lastInputAt >= AWAY_AFTER_MS) {
          // nobody here: the shop's clock (lastSeen) stops until the player is back (see AWAY_AFTER_MS)
          awayInPlace = true;
          return;
        }
        if (awayInPlace) {
          awayInPlace = false;
          get().applyOffline(now);
          return;
        }
        const events = mutate((g) => [...L.tick(g, dt, now, defaultRng), ...L.checkAchievements(g, now)]);
        if (events.length) handleGameEvents(events, push, fmt, () => totalIncome(get().game, now, false));
        if (!get().ui.holdModals) {
          const g = get().game;
          for (const n of NUDGES) {
            // tips wait until the first card has been played, and never interrupt a card being scratched
            if (!g.hints.firstReveal || (g.current && !g.current.revealed)) break;
            if (!g.hints[n.key] && !queuedTips.has(n.key) && n.when(g)) {
              // seen once it is really shown; if it no longer holds when its turn comes it is dropped
              // unseen, and comes back the next time it holds
              const key = n.key;
              queuedTips.add(key);
              get().toast(n.toast(), () => n.when(get().game), {
                shown: () => {
                  queuedTips.delete(key);
                  get().markHint(key);
                },
                dropped: () => queuedTips.delete(key),
              });
              break; // one at a time
            }
          }
          // the ending: every prize of every card collected (shown once; the game goes on)
          if (!g.hints.ending && !(g.current && !g.current.revealed) && TIERS.every((t) => collectionComplete(g, t.id))) {
            get().markHint('ending');
            get().openModal({ kind: 'ending' });
          }
          // an optional, gentle note after long continuous play — at a calm moment: never while a card is
          // being scratched, nor right after one opens (its result and any big-win dialog come first)
          const every = get().settings.breakReminder;
          const ui = get().ui;
          const calm = !(g.current && !g.current.revealed) && now - g.lastRevealAt > CALM_AFTER_REVEAL_MS;
          if (every > 0 && !ui.modal && ui.queue.length === 0 && calm && now - ui.session.lastBreak >= every * 60_000) {
            set((s) => {
              s.ui.session.lastBreak = now;
            });
            get().openModal({ kind: 'break', minutes: Math.round((now - ui.session.lastBreak) / 60_000) });
          }
        }
      },

      applyOffline(now) {
        const report = mutate((g) => L.applyOffline(g, now, defaultRng));
        lastTick = now;
        // money made while away isn't part of "this sitting" in the session summary
        if (report && report.earned > 0) {
          set((s) => {
            s.ui.session.earned += report.earned;
          });
        }
        if (report && report.earned > 0) get().openModal({ kind: 'offline', report });
      },

      setSetting(key, value) {
        set((s) => {
          (s.settings as Settings)[key] = value;
        });
      },

      toast(t, stillValid, hooks) {
        const item = { ...t, id: ++toastSeq };
        // one at a time, beside the coin count; the rest wait their turn (a short line, oldest dropped
        // first). While a gift card is open nothing is shown, so news waits until the player is back.
        if (get().ui.toasts.length >= 1 || get().ui.holdModals) {
          toastQueue.push({ t: item, valid: stillValid, hooks });
          if (toastQueue.length > 6) toastQueue.shift()!.hooks?.dropped?.();
          return;
        }
        showToast(item, hooks);
      },

      dismissToast(id) {
        clearTimeout(toastTimers.get(id));
        toastTimers.delete(id);
        set((s) => {
          s.ui.toasts = s.ui.toasts.filter((x) => x.id !== id);
        });
        showNextToast();
      },

      openModal(m) {
        set((s) => {
          if (s.ui.holdModals || s.ui.modal || !mayShowNow(s.ui, m)) {
            if (s.ui.modal?.kind !== m.kind && !s.ui.queue.some((q) => q.kind === m.kind)) s.ui.queue.push(m);
          } else s.ui.modal = m;
        });
      },

      closeModal() {
        // the tutorial, once seen, never comes back by itself (a player who only sends cards never
        // scratches one, so "has played" can't tell)
        if (get().ui.modal?.kind === 'tutorial') get().markHint('tutorial');
        set((s) => {
          s.ui.modal = s.ui.holdModals ? null : takeNext(s.ui);
        });
      },

      setHoldModals(hold) {
        set((s) => {
          s.ui.holdModals = hold;
          if (hold && s.ui.modal) {
            // e.g. a deep link arrives while a dialog is up: put it back in line
            s.ui.queue.unshift(s.ui.modal);
            s.ui.modal = null;
          }
          if (!hold && !s.ui.modal) s.ui.modal = takeNext(s.ui);
        });
        // news that waited while a gift card was open
        if (!hold) showNextToast();
      },

      setStale() {
        set((s) => {
          s.ui.stale = true;
        });
      },

      setUpdateReady() {
        set((s) => {
          s.ui.updateReady = true;
        });
      },

      markHint(key) {
        if (get().game.hints[key]) return;
        mutate((g) => {
          g.hints[key] = true;
        });
      },

      markAchievementsSeen() {
        set((s) => {
          s.ui.seenAchievements = Object.keys(s.game.achievements).length;
        });
      },

      addMadeGift(r) {
        const known = get().gifts.made.some((x) => x.code === r.code);
        set((s) => {
          // the same card made again is the same link: one entry, moved to the top
          s.gifts.made = [r, ...s.gifts.made.filter((x) => x.code !== r.code)].slice(0, 50);
          const seed = String(seedFromCode(r.code));
          s.gifts.mine = [seed, ...s.gifts.mine.filter((x) => x !== seed)].slice(0, MINE_KEPT);
        });
        if (known) return;
        const events = mutate((g) => L.recordGift(g, 'made', Date.now()));
        handleGameEvents(events, push, fmt);
      },

      deleteMadeGift(id) {
        set((s) => {
          s.gifts.made = s.gifts.made.filter((x) => x.id !== id);
        });
      },

      addReceivedGift(r) {
        const known = get().gifts.received.some((x) => x.code === r.code);
        set((s) => {
          s.gifts.received = [r, ...s.gifts.received.filter((x) => x.code !== r.code)].slice(0, 50);
        });
        if (!known) {
          const events = mutate((g) => L.recordGift(g, 'opened', Date.now()));
          handleGameEvents(events, push, fmt);
        }
      },

      replaceAll(save) {
        clearNews(set);
        get().load(save, Date.now());
        set((s) => {
          s.ui.modal = null;
          s.ui.queue = [];
          s.ui.lastReveal = null;
          s.ui.tab = 'scratch';
        });
      },

      resetAll() {
        clearNews(set);
        const now = Date.now();
        set((s) => {
          s.game = initialState(now);
          s.gifts = { made: [], received: [], mine: [] };
          s.ui.modal = null;
          s.ui.queue = [];
          s.ui.lastReveal = null;
          s.ui.tab = 'scratch';
          s.ui.seenAchievements = 0;
          s.ui.session = { start: now, handCards: 0, earned: 0, lastBreak: now };
        });
        lastTick = now;
        // a fresh start, like a first visit
        get().openModal({ kind: 'tutorial' });
      },

      snapshot() {
        const s = get();
        return { v: 1, savedAt: Date.now(), game: s.game, settings: s.settings, gifts: s.gifts };
      },
    };
  }),
);

export const TIER_IDS = TIERS.map((t) => t.id);
export const getGame = () => useStore.getState().game;
