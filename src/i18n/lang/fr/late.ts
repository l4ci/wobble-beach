import { frAchievements } from './achievements';
import { frAdmin } from './admin';
import { frBoard } from './board';
import { frBonusRun } from './bonus-run';
import { frCosmetics } from './cosmetics';
import { frCup } from './cup';
import { frFeedback } from './feedback';
import { frLateScreens } from './late-screens';
import { frQuestsLate } from './quests-late';
import { frRanked } from './ranked';
import { frReferral } from './referral';
import { frWatch } from './watch';

/** The late part (#2951): texts of the screens fetched after the start. No text the start can show belongs here (`late-texts.test.ts`). */
export const frLate = { ...frAchievements, ...frAdmin, ...frBoard, ...frBonusRun, ...frCosmetics, ...frCup, ...frFeedback, ...frLateScreens, ...frRanked, ...frWatch, ...frQuestsLate, ...frReferral };
