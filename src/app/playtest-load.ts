import { isPlaytest } from '../game/playtest';
import type { Session } from '../game/state';
import type { InputApi } from '../input/types';
import { createCodeLoader } from '../ui/late-code';

/** Whether the selected match has the moves. The first loader installs their controls, for two against two as well (#3000). */
export const movesOn = (session: Session) => (): boolean => isPlaytest(session);

const playtest = createCodeLoader(() => import('./playtest'));

/** Loads what only a playtest match needs (#2982) and installs it; safe to call again. A failed load can be tried again. */
export async function loadPlaytestCode(input: Pick<InputApi, 'installMoves'>, session: Session) {
  const m = await playtest.load();
  m.installPlaytest(input, movesOn(session));
  return m;
}
