import { daAdmin } from './admin';
import { daBoard } from './board';
import { daCosmetics } from './cosmetics';
import { daCup } from './cup';
import { daLateScreens } from './late-screens';
import { daRanked } from './ranked';
import { daWatch } from './watch';

/** The late part (#2951): texts of the screens fetched after the start. No text the start can show belongs here (`late-texts.test.ts`). */
export const daLate = { ...daAdmin, ...daBoard, ...daCosmetics, ...daCup, ...daLateScreens, ...daRanked, ...daWatch };
