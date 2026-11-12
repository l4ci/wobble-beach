/**
 * One connect attempt's identity. Late promises, timers and socket callbacks of an earlier attempt hold its
 * `Attempt` and ask it before they touch the service: once superseded, nothing of theirs may run.
 */
export interface Attempt {
  /** False from the moment a later attempt, or a reset, superseded this one. */
  isCurrent(): boolean;
  /** Runs `fn` only while this attempt is current; returns `undefined` (and does nothing) once superseded. */
  run<T>(fn: () => T): T | undefined;
}

/** Hands out attempts; only the newest is current. */
export interface Attempts {
  /** The attempt in force right now. */
  current(): Attempt;
  /** Ends the current attempt and starts a new one; every earlier `Attempt` stops being current. Returns the new one. */
  supersede(): Attempt;
}

export function createAttempts(): Attempts {
  let id = 0;
  const make = (mine: number): Attempt => {
    const isCurrent = (): boolean => mine === id;
    return { isCurrent, run: fn => (isCurrent() ? fn() : undefined) };
  };
  let now = make(id);
  return {
    current: () => now,
    supersede() { id++; now = make(id); return now; },
  };
}
