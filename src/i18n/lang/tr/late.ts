import { trAdmin } from './admin';
import { trCup } from './cup';
import { trLateScreens } from './late-screens';
import { trWatch } from './watch';

/** The late part (#2951): texts of the screens fetched after the start. No text the start can show belongs here (`late-texts.test.ts`). */
export const trLate = { ...trAdmin, ...trCup, ...trLateScreens, ...trWatch };
