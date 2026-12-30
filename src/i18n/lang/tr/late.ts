import { trAchievements } from './achievements';
import { trAdmin } from './admin';
import { trBoard } from './board';
import { trBonusRun } from './bonus-run';
import { trCosmetics } from './cosmetics';
import { trCup } from './cup';
import { trLateScreens } from './late-screens';
import { trQuestsLate } from './quests-late';
import { trRanked } from './ranked';
import { trReferral } from './referral';
import { trWatch } from './watch';

/** The late part (#2951): texts of the screens fetched after the start. No text the start can show belongs here (`late-texts.test.ts`). */
export const trLate = { ...trAchievements, ...trAdmin, ...trBoard, ...trBonusRun, ...trCosmetics, ...trCup, ...trLateScreens, ...trRanked, ...trWatch, ...trQuestsLate, ...trReferral };
