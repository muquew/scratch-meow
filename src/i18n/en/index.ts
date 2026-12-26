/** English texts, keyed by the Chinese source text (see ../index.ts). One file per area. */
import { common } from './common';
import { game } from './game';
import { ui } from './ui';
import { screens } from './screens';
import { gift } from './gift';

export const EN: Record<string, string> = { ...common, ...game, ...ui, ...screens, ...gift };
