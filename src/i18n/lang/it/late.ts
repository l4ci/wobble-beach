import { itAdmin } from './admin';
import { itCup } from './cup';
import { itLateScreens } from './late-screens';
import { itWatch } from './watch';

/** The late part (#2951): texts of the screens fetched after the start. No text the start can show belongs here (`late-texts.test.ts`). */
export const itLate = { ...itAdmin, ...itCup, ...itLateScreens, ...itWatch };
