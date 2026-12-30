import { daAchievements } from './achievements';
import { daAdmin } from './admin';
import { daBoard } from './board';
import { daBonusRun } from './bonus-run';
import { daCosmetics } from './cosmetics';
import { daCup } from './cup';
import { daFeedback } from './feedback';
import { daLateScreens } from './late-screens';
import { daQuestsLate } from './quests-late';
import { daRanked } from './ranked';
import { daReferral } from './referral';
import { daWatch } from './watch';

/** The late part (#2951): texts of the screens fetched after the start. No text the start can show belongs here (`late-texts.test.ts`). */
export const daLate = { ...daAchievements, ...daAdmin, ...daBoard, ...daBonusRun, ...daCosmetics, ...daCup, ...daFeedback, ...daLateScreens, ...daRanked, ...daWatch, ...daQuestsLate, ...daReferral };
