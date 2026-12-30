import { enAchievements } from './achievements';
import { enAdmin } from './admin';
import { enBoard } from './board';
import { enBonusRun } from './bonus-run';
import { enCosmetics } from './cosmetics';
import { enCup } from './cup';
import { enLateScreens } from './late-screens';
import { enQuestsLate } from './quests-late';
import { enRanked } from './ranked';
import { enReferral } from './referral';
import { enWatch } from './watch';

/** The late part (#2951): texts of the screens fetched after the start. No text the start can show belongs here (`late-texts.test.ts`). */
export const enLate = { ...enAchievements, ...enAdmin, ...enBoard, ...enBonusRun, ...enCosmetics, ...enCup, ...enLateScreens, ...enRanked, ...enWatch, ...enQuestsLate, ...enReferral };
