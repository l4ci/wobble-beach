import type { Session } from '../game/state';
import type { InputApi } from '../input/types';
import { movesOn } from './playtest-load';

/** Loads what only a team match (#3000) or its replay needs and installs it; safe to call again. A failed load can be tried again. */
export async function loadTeamCode(input: Pick<InputApi, 'installMoves' | 'installTeam'>, session: Session): Promise<void> {
  (await import('./team')).installTeamCode(input, session, movesOn(session));
}
