import type { MsgKey } from '../../keys';
import type { Msg } from '../../types';
import { trLate } from './late';
import { trStart } from './start';

/** The complete table, for the key types, tools and tests; the game loads the two parts (`src/i18n/index.ts`). */
export const tr = { ...trStart, ...trLate } satisfies Record<MsgKey, Msg>;
