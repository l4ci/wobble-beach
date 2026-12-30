import { deAchievements } from './achievements';
import { deAdmin } from './admin';
import { deBoard } from './board';
import { deBonusRun } from './bonus-run';
import { deCosmetics } from './cosmetics';
import { deCup } from './cup';
import { deFeedback } from './feedback';
import { deLateScreens } from './late-screens';
import { deQuestsLate } from './quests-late';
import { deRanked } from './ranked';
import { deReferral } from './referral';
import { deWatch } from './watch';

/** The late part (#2951): texts of the screens fetched after the start. No text the start can show belongs here (`late-texts.test.ts`). */
export const deLate = { ...deAchievements, ...deAdmin, ...deBoard, ...deBonusRun, ...deCosmetics, ...deCup, ...deFeedback, ...deLateScreens, ...deRanked, ...deWatch, ...deQuestsLate, ...deReferral };
