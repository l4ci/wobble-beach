import { deAdmin } from './admin';
import { deBoard } from './board';
import { deBonusRun } from './bonus-run';
import { deCosmetics } from './cosmetics';
import { deCup } from './cup';
import { deFeedback } from './feedback';
import { deLateScreens } from './late-screens';
import { deRanked } from './ranked';
import { deWatch } from './watch';

/** The late part (#2951): texts of the screens fetched after the start. No text the start can show belongs here (`late-texts.test.ts`). */
export const deLate = { ...deAdmin, ...deBoard, ...deBonusRun, ...deCosmetics, ...deCup, ...deFeedback, ...deLateScreens, ...deRanked, ...deWatch };
