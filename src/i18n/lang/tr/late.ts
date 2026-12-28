import { trAdmin } from './admin';
import { trBoard } from './board';
import { trBonusRun } from './bonus-run';
import { trCosmetics } from './cosmetics';
import { trCup } from './cup';
import { trLateScreens } from './late-screens';
import { trRanked } from './ranked';
import { trWatch } from './watch';

/** The late part (#2951): texts of the screens fetched after the start. No text the start can show belongs here (`late-texts.test.ts`). */
export const trLate = { ...trAdmin, ...trBoard, ...trBonusRun, ...trCosmetics, ...trCup, ...trLateScreens, ...trRanked, ...trWatch };
