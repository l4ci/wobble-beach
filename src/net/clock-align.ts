/**
 * Keeps both sides of a match at the same tick (#2925). The host used to begin when it sent `start` and led for the whole match,
 * so only the host had to guess the other player's moves. Now the host waits half a round trip, and in the match the side that
 * leads runs its tick clock a little slower until both agree. No tick is skipped or run twice, and nothing goes over the wire
 * for it: each side reads the other's clock from the tick numbers of its inputs and from the measured round trip.
 */

/** How much slower the leading side runs. */
export const SLOWDOWN = 0.02;
/**
 * How much slower it runs right after a dropout (#2968). While the path is away, the side that still hears the other one runs on to
 * its prediction limit, and `SLOWDOWN` alone would take about six seconds to give those eight ticks back.
 */
export const CATCH_UP = 0.1;
/** The faster way back begins above this lead in ticks, ends at the lower one, and lasts at most this long after the first input that came through. */
const CATCH_UP_START = 2, CATCH_UP_STOP = 1, CATCH_UP_MS = 3000;
/** This long without an input is a dropout. Inputs come every tick; one lost packet with its resend, or an uneven way, stays below it. */
export const DROPOUT_MS = 500;
/** Lead in ticks at which a side begins to run slower, and at which it stops. Screens that refresh half a tick apart must not make both sides take turns. */
const LEAD_START = 0.75, LEAD_STOP = 0.25;
/** Inputs the estimate reads (half a second of them): the smallest, so one late message is no lead. */
const HEARD = 30;

/** Time the input delay must cover beyond the way of an input. Without it a Turbo match at 100 ms gets more corrections in step than apart. */
const SPARE_MS = 4;

/** The input delay and the tick of one match. */
export interface TickTiming { delay: number; tickMs: number }

/**
 * Whether sides in step gain: the input delay covers the way of an input. On a longer way both have to guess, and sharing the
 * host's lead would only give the guest the host's jumps, so such a link stays as it was.
 */
const covered = (rttMs: number, { delay, tickMs }: TickTiming): boolean => rttMs / 2 + SPARE_MS <= delay * tickMs;

/** How long the host waits after `start`, for the round trip of the handshake: the message needs half of it. */
export const startDelayMs = (rttMs: number, timing: TickTiming): number => (covered(rttMs, timing) ? rttMs / 2 : 0);

export interface ClockAlign {
  /** This side ran a tick. */
  ticked(): void;
  /** The input the other side sampled at `remoteTick` arrived for the first time, while this side has run `ticks` ticks. */
  heard(remoteTick: number, ticks: number): void;
  /** The other side answered the ping sent at `sentAt`. */
  answered(sentAt: number): void;
  /** A pause: what was heard and measured before says nothing about the clocks and the way after it. */
  reset(): void;
  /** Another link after a lost one: the same, and what follows is the time after a dropout. */
  relinked(): void;
  /** Speed for the tick clock: 1, or `1 - SLOWDOWN` while this side leads; `1 - CATCH_UP` while it leads by much after a dropout. */
  pace(): number;
}

export function createClockAlign({ now, ...timing }: TickTiming & { now: () => number }): ClockAlign {
  const { tickMs } = timing;
  /** How far this side was past each input's tick when it arrived, in ticks; still holds the way of the input. */
  let past: number[] = [];
  /**
   * Only the latest, though one slow answer can hide a lead for a second: an old, shorter one would show both sides a lead when the
   * way gets longer, and both would run slower for nothing.
   */
  let rttMs: number | null = null;
  let tickedAt = 0, resetAt = -Infinity, slow = false;
  /** The last new input; null at the start and while the match is held, whose silence is no dropout. */
  let heardAt: number | null = null;
  let catchUpUntil = -Infinity, catchingUp = false;
  /**
   * How much of `CATCH_UP_MS` begins with the next input. A match that is held (a pause, or a new link whose other side has not answered
   * yet) resets on every tick while inputs still arrive, so the part not used yet waits here until play goes on.
   */
  let catchUpLeftMs = 0;
  const silent = (at: number): boolean => heardAt !== null && at - heardAt >= DROPOUT_MS;
  const reset = (): void => {
    const at = now();
    catchUpLeftMs = silent(at) ? CATCH_UP_MS : Math.max(catchUpLeftMs, catchUpUntil - at);
    past = []; rttMs = null; resetAt = at; heardAt = null; slow = catchingUp = false; catchUpUntil = -Infinity;
  };
  return {
    ticked() { tickedAt = now(); },
    heard(remoteTick, ticks) {
      const at = now();
      // The way is the one of before, so its round trip stays; a ping that lay in the dropout measured the dropout.
      if (silent(at)) { past = []; resetAt = at; catchUpLeftMs = CATCH_UP_MS; }
      if (catchUpLeftMs > 0) { catchUpUntil = at + catchUpLeftMs; catchUpLeftMs = 0; }
      heardAt = at;
      past.push(ticks + Math.min(1, (at - tickedAt) / tickMs) - (remoteTick + 1));
      if (past.length > HEARD) past.shift();
    },
    answered(sentAt) {
      if (sentAt >= resetAt) rttMs = now() - sentAt;   // an earlier one went over the old link, or lay in the pause
    },
    reset,
    relinked() { reset(); catchUpLeftMs = CATCH_UP_MS; },
    pace() {
      if (rttMs === null || past.length < HEARD || !covered(rttMs, timing)) { slow = catchingUp = false; return 1; }
      const lead = Math.min(...past) - rttMs / 2 / tickMs;
      slow = lead > (slow ? LEAD_STOP : LEAD_START);
      catchingUp = now() < catchUpUntil && lead > (catchingUp ? CATCH_UP_STOP : CATCH_UP_START);
      return catchingUp ? 1 - CATCH_UP : slow ? 1 - SLOWDOWN : 1;
    },
  };
}
