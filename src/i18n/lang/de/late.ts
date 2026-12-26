import { deAdmin } from './admin';
import { deCup } from './cup';
import { deLateScreens } from './late-screens';
import { deWatch } from './watch';

/** The late part (#2951): texts of the screens fetched after the start. No text the start can show belongs here (`late-texts.test.ts`). */
export const deLate = { ...deAdmin, ...deCup, ...deLateScreens, ...deWatch };
