import { daAdmin } from './admin';
import { daCup } from './cup';
import { daLateScreens } from './late-screens';
import { daWatch } from './watch';

/** The late part (#2951): texts of the screens fetched after the start. No text the start can show belongs here (`late-texts.test.ts`). */
export const daLate = { ...daAdmin, ...daCup, ...daLateScreens, ...daWatch };
