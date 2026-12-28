import { isPlaytest } from '../game/playtest';
import type { Session } from '../game/state';
import type { InputApi } from '../input/types';

/** Loads what only a playtest match needs (#2982) and installs it; safe to call again. A failed load can be tried again. */
export async function loadPlaytestCode(input: Pick<InputApi, 'installMoves'>, session: Session) {
  const m = await import('./playtest');
  m.installPlaytest(input, () => isPlaytest(session));
  return m;
}
