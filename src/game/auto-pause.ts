import type { GameMode } from '../config/rules';

/** Phases of a running game (same list as the pause gesture). */
const LIVE_PHASES: readonly string[] = ['countdown', 'serve', 'play', 'point', 'setend'];
/** Modes without auto-pause: demo has no player. Online pauses mirrored (net event, reason `focus`): the opponent waits and sees why. */
const NO_AUTO_PAUSE: readonly GameMode[] = ['bots'];

/** Decides whether a loss of focus/visibility pauses the running game. Browser-free. */
export function shouldAutoPause(mode: GameMode, phase: string): boolean {
  return LIVE_PHASES.includes(phase) && !NO_AUTO_PAUSE.includes(mode);
}
