import type { FixtureEvent } from './types';

/**
 * The action log shows what the person at the preview did. A state act is the harness reaching a declared state through
 * the real control (the Settings shake switch), so the actions that click causes are set-up, not log entries: `quietly`
 * drops them. Events outside `quietly` pass through.
 */
export function gateEmit(emit: (event: FixtureEvent) => void): { emit: (event: FixtureEvent) => void; quietly: <T>(run: () => Promise<T> | T) => Promise<T> } {
  let quiet = 0;
  return {
    emit: event => { if (!quiet) emit(event); },
    async quietly(run) {
      quiet++;
      try { return await run(); } finally { quiet--; }
    },
  };
}
