import type { MsgKey } from '../../keys';
import type { Msg } from '../../types';
import { daLate } from './late';
import { daStart } from './start';

/** The complete table, for the key types, tools and tests; the game loads the two parts (`src/i18n/index.ts`). */
export const da = { ...daStart, ...daLate } satisfies Record<MsgKey, Msg>;
