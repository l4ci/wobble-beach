import type { MsgKey } from '../../keys';
import type { Msg } from '../../types';
import { daAdmin } from './admin';
import { daLate } from './late';
import { daPlaytest } from './playtest';
import { daStart } from './start';
import { daTeam } from './team';

/** The complete table, for the key types, tools and tests; the game loads the parts (`src/i18n/index.ts`). */
export const da = { ...daStart, ...daLate, ...daPlaytest, ...daTeam, ...daAdmin } satisfies Record<MsgKey, Msg>;
