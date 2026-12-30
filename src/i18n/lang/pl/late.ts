import { plAdmin } from './admin';
import { plBoard } from './board';
import { plBonusRun } from './bonus-run';
import { plCosmetics } from './cosmetics';
import { plCup } from './cup';
import { plFeedback } from './feedback';
import { plLateScreens } from './late-screens';
import { plRanked } from './ranked';
import { plWatch } from './watch';

/** The late part (#2951): texts of the screens fetched after the start. No text the start can show belongs here (`late-texts.test.ts`). */
export const plLate = { ...plAdmin, ...plBoard, ...plBonusRun, ...plCosmetics, ...plCup, ...plFeedback, ...plLateScreens, ...plRanked, ...plWatch };
