import { esAchievements } from './achievements';
import { esAdmin } from './admin';
import { esBoard } from './board';
import { esBonusRun } from './bonus-run';
import { esCosmetics } from './cosmetics';
import { esCup } from './cup';
import { esFeedback } from './feedback';
import { esLateScreens } from './late-screens';
import { esQuestsLate } from './quests-late';
import { esRanked } from './ranked';
import { esReferral } from './referral';
import { esWatch } from './watch';

/** The late part (#2951): texts of the screens fetched after the start. No text the start can show belongs here (`late-texts.test.ts`). */
export const esLate = { ...esAchievements, ...esAdmin, ...esBoard, ...esBonusRun, ...esCosmetics, ...esCup, ...esFeedback, ...esLateScreens, ...esRanked, ...esWatch, ...esQuestsLate, ...esReferral };
