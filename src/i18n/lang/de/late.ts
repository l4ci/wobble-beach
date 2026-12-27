import { deAdmin } from './admin';
import { deBoard } from './board';
import { deCup } from './cup';
import { deLateScreens } from './late-screens';
import { deRanked } from './ranked';
import { deWatch } from './watch';

/** The late part (#2951): texts of the screens fetched after the start. No text the start can show belongs here (`late-texts.test.ts`). */
export const deLate = { ...deAdmin, ...deBoard, ...deCup, ...deLateScreens, ...deRanked, ...deWatch };
