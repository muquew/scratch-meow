/** Fire-and-forget channel from game actions to presentation (sound, particles, haptics). */
import type { EventReward } from './logic';

export interface RevealSummary {
  uid: string;
  tier: number;
  kind: 'normal' | 'golden' | 'daily' | 'free';
  level: number;
  units: number;
  base: number;
  bonus: number;
  prize: number;
  cheer: number;
  manual: number;
  combo: number;
  comboMult: number;
  kindMult: number;
  payout: number;
}

export type FxEvent =
  | { type: 'reveal'; summary: RevealSummary }
  | { type: 'achievement'; id: string }
  | { type: 'bigwin'; tier: number; level: number; amount: number; by: 'cat' | 'hand' }
  | { type: 'purchase'; what: 'card' | 'cat' | 'upgrade' | 'unlock' | 'talent' }
  | { type: 'denied' }
  | { type: 'milestone'; tier: number; cats: number }
  | { type: 'collection'; tier: number }
  | { type: 'event'; reward: EventReward }
  | { type: 'prestige'; gain: number }
  | { type: 'daily' };

type Listener = (e: FxEvent) => void;
const listeners = new Set<Listener>();

export const bus = {
  emit(e: FxEvent) {
    listeners.forEach((l) => {
      try {
        l(e);
      } catch (err) {
        console.error(err);
      }
    });
  },
  on(l: Listener): () => void {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};
