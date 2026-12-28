import { plAdmin } from './admin';
import { plBoard } from './board';
import { plCosmetics } from './cosmetics';
import { plCup } from './cup';
import { plLateScreens } from './late-screens';
import { plRanked } from './ranked';
import { plWatch } from './watch';

/** The late part (#2951): texts of the screens fetched after the start. No text the start can show belongs here (`late-texts.test.ts`). */
export const plLate = { ...plAdmin, ...plBoard, ...plCosmetics, ...plCup, ...plLateScreens, ...plRanked, ...plWatch };
