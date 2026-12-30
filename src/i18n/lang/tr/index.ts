import type { MsgKey } from '../../keys';
import type { Msg } from '../../types';
import { trAdmin } from './admin';
import { trLate } from './late';
import { trPlaytest } from './playtest';
import { trStart } from './start';
import { trTeam } from './team';

/** The complete table, for the key types, tools and tests; the game loads the parts (`src/i18n/index.ts`). */
export const tr = { ...trStart, ...trLate, ...trPlaytest, ...trTeam, ...trAdmin } satisfies Record<MsgKey, Msg>;
