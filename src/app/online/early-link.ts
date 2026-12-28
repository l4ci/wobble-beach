import type { SeatTimers } from './match-ticket';

/** How long play waits for the inputs of the other side before another link is prepared. The wait begins about 200 ms after the last input (delay and prediction limit), so this is 1 s of silence (#2970). */
export const EARLY_WAIT_MS = 800;
/**
 * Pause from the end of one early try to the next one, and how many connections all early tries of a match may ask for, a repeat after a
 * failure included. After that only ICE, the signaling socket and the other side start a new link.
 */
export const EARLY_PAUSE_MS = 10_000, EARLY_MAX = 5;
const CHECK_MS = 100;

export interface EarlyLinkPorts {
  /** False once this match, or its attempt, is over: the watch ends for good. */
  running(): boolean;
  /** Play stands still because inputs of the other side are missing; false in a pause and without a link. */
  waiting(): boolean;
  /** `more` is asked before each connection of the try: whether the match has one left. */
  prepare(more: () => boolean): void;
  /** Play goes on over the old link. */
  recovered(): void;
  now(): number;
  timers: SeatTimers;
}
export interface EarlyLink {
  /** An early try was started and play has not gone on since: ICE that is back says nothing yet, the browser still holds the lost data back. */
  readonly active: boolean;
}

/**
 * The browser sends lost data again after waits of up to 3 s, although the path is back. A new connection has no such wait, so one is
 * prepared as soon as play has stood still for a while, seconds before ICE notices. It reads the wait for inputs, not the silence of the
 * link: when only one direction is lost, a ping still arrives every second.
 */
export function watchEarlyLink({ running, waiting, prepare, recovered, now, timers }: EarlyLinkPorts): EarlyLink {
  let since: number | null = null, active = false, asked = 0, endedAt = -Infinity;
  const more = (): boolean => asked < EARLY_MAX && ++asked > 0;
  const check = (): void => {
    if (!running()) { active = false; return; }
    const at = now();
    if (!waiting()) {
      since = null;
      if (active) { active = false; endedAt = at; recovered(); }
    } else {
      since ??= at;
      if (!active && at - since >= EARLY_WAIT_MS && asked < EARLY_MAX && at - endedAt >= EARLY_PAUSE_MS) { active = true; prepare(more); }
    }
    timers.set(check, CHECK_MS);
  };
  timers.set(check, CHECK_MS);
  return { get active() { return active; } };
}
