import { frAdmin } from './admin';
import { frBoard } from './board';
import { frCup } from './cup';
import { frLateScreens } from './late-screens';
import { frWatch } from './watch';

/** The late part (#2951): texts of the screens fetched after the start. No text the start can show belongs here (`late-texts.test.ts`). */
export const frLate = { ...frAdmin, ...frBoard, ...frCup, ...frLateScreens, ...frWatch };
