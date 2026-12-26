import { esAdmin } from './admin';
import { esCup } from './cup';
import { esLateScreens } from './late-screens';
import { esWatch } from './watch';

/** The late part (#2951): texts of the screens fetched after the start. No text the start can show belongs here (`late-texts.test.ts`). */
export const esLate = { ...esAdmin, ...esCup, ...esLateScreens, ...esWatch };
