import type { MsgKey } from '../../keys';
import type { Msg } from '../../types';
import { frAdmin } from './admin';
import { frLate } from './late';
import { frPlaytest } from './playtest';
import { frStart } from './start';
import { frTeam } from './team';

/** The complete table, for the key types, tools and tests; the game loads the parts (`src/i18n/index.ts`). */
export const fr = { ...frStart, ...frLate, ...frPlaytest, ...frTeam, ...frAdmin } satisfies Record<MsgKey, Msg>;
