import type { MsgKey } from '../../keys';
import type { Msg } from '../../types';
import { esLate } from './late';
import { esPlaytest } from './playtest';
import { esStart } from './start';
import { esTeam } from './team';

/** The complete table, for the key types, tools and tests; the game loads the parts (`src/i18n/index.ts`). */
export const es = { ...esStart, ...esLate, ...esPlaytest, ...esTeam } satisfies Record<MsgKey, Msg>;
