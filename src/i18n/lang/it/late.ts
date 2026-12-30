import { itAdmin } from './admin';
import { itBoard } from './board';
import { itBonusRun } from './bonus-run';
import { itCosmetics } from './cosmetics';
import { itCup } from './cup';
import { itFeedback } from './feedback';
import { itLateScreens } from './late-screens';
import { itRanked } from './ranked';
import { itWatch } from './watch';

/** The late part (#2951): texts of the screens fetched after the start. No text the start can show belongs here (`late-texts.test.ts`). */
export const itLate = { ...itAdmin, ...itBoard, ...itBonusRun, ...itCosmetics, ...itCup, ...itFeedback, ...itLateScreens, ...itRanked, ...itWatch };
