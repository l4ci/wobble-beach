import { frAdmin } from './admin';
import { frBoard } from './board';
import { frCosmetics } from './cosmetics';
import { frCup } from './cup';
import { frLateScreens } from './late-screens';
import { frRanked } from './ranked';
import { frWatch } from './watch';

/** The late part (#2951): texts of the screens fetched after the start. No text the start can show belongs here (`late-texts.test.ts`). */
export const frLate = { ...frAdmin, ...frBoard, ...frCosmetics, ...frCup, ...frLateScreens, ...frRanked, ...frWatch };
