import type { MsgKey } from '../../keys';
import type { Msg } from '../../types';
import { enAdmin } from './admin';
import { enLate } from './late';
import { enPlaytest } from './playtest';
import { enStart } from './start';
import { enTeam } from './team';

/** The complete table, for the key types, tools and tests; the game loads the parts (`src/i18n/index.ts`). */
export const en = { ...enStart, ...enLate, ...enPlaytest, ...enTeam, ...enAdmin } satisfies Record<MsgKey, Msg>;
