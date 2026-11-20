import { isMatchLive } from '../sim/phase-class';

/** Phases in which a match is running or paused: the toolbar then offers Menu/Resume, not Settings. `over` is excluded on purpose: the result screen keeps the settings cog. */
export function inMatch(phase: string): boolean {
  return isMatchLive(phase);
}
