import { esAdmin } from './admin';
import { esBoard } from './board';
import { esBonusRun } from './bonus-run';
import { esCosmetics } from './cosmetics';
import { esCup } from './cup';
import { esFeedback } from './feedback';
import { esLateScreens } from './late-screens';
import { esRanked } from './ranked';
import { esWatch } from './watch';

/** The late part (#2951): texts of the screens fetched after the start. No text the start can show belongs here (`late-texts.test.ts`). */
export const esLate = { ...esAdmin, ...esBoard, ...esBonusRun, ...esCosmetics, ...esCup, ...esFeedback, ...esLateScreens, ...esRanked, ...esWatch };
