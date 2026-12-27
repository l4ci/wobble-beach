import type { MsgKey } from '../../keys';
import type { Msg } from '../../types';
import { frLate } from './late';
import { frStart } from './start';

/** The complete table, for the key types, tools and tests; the game loads the two parts (`src/i18n/index.ts`). */
export const fr = { ...frStart, ...frLate } satisfies Record<MsgKey, Msg>;
