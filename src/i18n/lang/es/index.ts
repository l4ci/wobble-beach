import type { MsgKey } from '../../keys';
import type { Msg } from '../../types';
import { esLate } from './late';
import { esStart } from './start';

/** The complete table, for the key types, tools and tests; the game loads the two parts (`src/i18n/index.ts`). */
export const es = { ...esStart, ...esLate } satisfies Record<MsgKey, Msg>;
