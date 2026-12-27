import { deLate } from './late';
import { deStart } from './start';

/** The complete table, for the key types, tools and tests; the game loads the two parts (`src/i18n/index.ts`). */
export const de = { ...deStart, ...deLate };
