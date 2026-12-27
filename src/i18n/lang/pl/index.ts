import type { MsgKey } from '../../keys';
import type { Msg } from '../../types';
import { plLate } from './late';
import { plStart } from './start';

/** The complete table, for the key types, tools and tests; the game loads the two parts (`src/i18n/index.ts`). */
export const pl = { ...plStart, ...plLate } satisfies Record<MsgKey, Msg>;
