import { isPlaytest } from '../game/playtest';
import type { Session } from '../game/state';
import { teamMatch } from '../game/team-match';
import type { InputApi } from '../input/types';
import { createCodeLoader } from '../ui/late-code';

/** Whether the selected match has the moves: the first loader installs their controls for both kinds (#3000). */
export const movesOn = (session: Session) => (): boolean => isPlaytest(session) || teamMatch(session) !== null;

const playtest = createCodeLoader(() => import('./playtest'));

/** Loads what only a playtest match needs (#2982) and installs it; safe to call again. A failed load can be tried again. */
export async function loadPlaytestCode(input: Pick<InputApi, 'installMoves'>, session: Session) {
  const m = await playtest.load();
  m.installPlaytest(input, movesOn(session));
  return m;
}
