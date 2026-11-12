/**
 * One connect attempt: its identity and the state it owns. Late promises, timers and socket callbacks of an earlier
 * attempt hold its `Attempt` and reach that state only through `run`: once superseded, nothing of theirs may run.
 */
export interface Attempt<R = unknown> {
  /** False from the moment a later attempt, or a reset, superseded this one. */
  isCurrent(): boolean;
  /** Runs `fn` on this attempt's state only while it is current; returns `undefined` (and does nothing) once superseded. */
  run<T>(fn: (state: R) => T): T | undefined;
  /** Frees this attempt's resources (the `release` the attempts were made with) and keeps it current; nothing once superseded. */
  release(): void;
}

/** Hands out attempts; only the newest is current. */
export interface Attempts<R = unknown> {
  /** The attempt in force right now. */
  current(): Attempt<R>;
  /**
   * Ends the current attempt and starts a new one with fresh state; every earlier `Attempt` stops being current.
   * The old state is released after that, so a callback its release triggers already sees the old attempt as superseded.
   */
  supersede(): Attempt<R>;
}

export interface AttemptState<R> {
  /** A new attempt's state. */
  fresh(): R;
  /** Closes what the state holds; runs on supersede and on `Attempt.release`. */
  release(state: R): void;
}

/** Attempts that own no state (identity only). */
export function createAttempts(): Attempts<undefined>;
/** Attempts that each own a record from `states.fresh()`, released on supersede. */
export function createAttempts<R>(states: AttemptState<R>): Attempts<R>;
export function createAttempts(states: AttemptState<unknown> = { fresh: () => undefined, release: () => {} }): Attempts<unknown> {
  let id = 0;
  const make = (mine: number, state: unknown): Attempt<unknown> => {
    const isCurrent = (): boolean => mine === id;
    return {
      isCurrent,
      run: fn => (isCurrent() ? fn(state) : undefined),
      release() { if (isCurrent()) states.release(state); },
    };
  };
  let state = states.fresh();
  let now = make(id, state);
  return {
    current: () => now,
    supersede() {
      const old = state;
      id++; state = states.fresh(); now = make(id, state);
      states.release(old);
      return now;
    },
  };
}
