import type { MsgKey } from '../../keys';
import type { Msg } from '../../types';
import { enLate } from './late';
import { enStart } from './start';

/** The complete table, for the key types, tools and tests; the game loads the two parts (`src/i18n/index.ts`). */
export const en = { ...enStart, ...enLate } satisfies Record<MsgKey, Msg>;
