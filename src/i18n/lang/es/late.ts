import { esAdmin } from './admin';
import { esBoard } from './board';
import { esCosmetics } from './cosmetics';
import { esCup } from './cup';
import { esLateScreens } from './late-screens';
import { esRanked } from './ranked';
import { esWatch } from './watch';

/** The late part (#2951): texts of the screens fetched after the start. No text the start can show belongs here (`late-texts.test.ts`). */
export const esLate = { ...esAdmin, ...esBoard, ...esCosmetics, ...esCup, ...esLateScreens, ...esRanked, ...esWatch };
