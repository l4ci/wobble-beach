import { plAchievements } from './achievements';
import { plAdmin } from './admin';
import { plBoard } from './board';
import { plBonusRun } from './bonus-run';
import { plCosmetics } from './cosmetics';
import { plCup } from './cup';
import { plFeedback } from './feedback';
import { plLateScreens } from './late-screens';
import { plQuestsLate } from './quests-late';
import { plRanked } from './ranked';
import { plReferral } from './referral';
import { plWatch } from './watch';

/** The late part (#2951): texts of the screens fetched after the start. No text the start can show belongs here (`late-texts.test.ts`). */
export const plLate = { ...plAchievements, ...plAdmin, ...plBoard, ...plBonusRun, ...plCosmetics, ...plCup, ...plFeedback, ...plLateScreens, ...plRanked, ...plWatch, ...plQuestsLate, ...plReferral };
