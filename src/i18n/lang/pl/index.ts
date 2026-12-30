import type { MsgKey } from '../../keys';
import type { Msg } from '../../types';
import { plAdmin } from './admin';
import { plLate } from './late';
import { plPlaytest } from './playtest';
import { plStart } from './start';
import { plTeam } from './team';

/** The complete table, for the key types, tools and tests; the game loads the parts (`src/i18n/index.ts`). */
export const pl = { ...plStart, ...plLate, ...plPlaytest, ...plTeam, ...plAdmin } satisfies Record<MsgKey, Msg>;
