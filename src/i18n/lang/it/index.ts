import type { MsgKey } from '../../keys';
import type { Msg } from '../../types';
import { itLate } from './late';
import { itStart } from './start';

/** The complete table, for the key types, tools and tests; the game loads the two parts (`src/i18n/index.ts`). */
export const it = { ...itStart, ...itLate } satisfies Record<MsgKey, Msg>;
