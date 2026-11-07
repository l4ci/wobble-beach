/** Phases in which a match is running or paused: the toolbar then offers Menu/Resume, not Settings. */
const IN_MATCH_PHASES: readonly string[] = ['countdown', 'serve', 'play', 'point', 'setend', 'paused'];

/** `over` is excluded on purpose: the result screen keeps the settings cog. */
export function inMatch(phase: string): boolean {
  return IN_MATCH_PHASES.includes(phase);
}
