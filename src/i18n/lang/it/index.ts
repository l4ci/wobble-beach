import type { MsgKey } from '../../keys';
import type { Msg } from '../../types';
import { itAdmin } from './admin';
import { itLate } from './late';
import { itPlaytest } from './playtest';
import { itStart } from './start';
import { itTeam } from './team';

/** The complete table, for the key types, tools and tests; the game loads the parts (`src/i18n/index.ts`). */
export const it = { ...itStart, ...itLate, ...itPlaytest, ...itTeam, ...itAdmin } satisfies Record<MsgKey, Msg>;
