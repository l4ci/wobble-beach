import type { AfkEvidence } from '../net/protocol';
import type { InputFrame } from '../sim/types';

/** Inactivity before the warning, and the whole span until the (T2) expiry: 15 s warning + 15 s countdown. */
export const AFK_WARN_MS = 15_000;
export const AFK_EXPIRE_MS = 30_000;
/** The host sends its state at least this often so the guest's own clock cannot drift. */
const SNAPSHOT_EVERY_MS = 500;
/**
 * Sources already zero their own dead zones (stick 0.15, tilt degrees), so a non-zero axis is past one. What is left is
 * noise hovering at the edge: a stick must reach AXIS_ON to count, then stays active until it falls below AXIS_OFF.
 */
const AXIS_ON = 0.1, AXIS_OFF = 0.02;
/** A held finger jitters by a pixel or two; a drag counts when its target moved this far from the last counted one. */
const DRAG_MOVE = 4;
/** Confirmation that stands still this long (not held) means the other side's input does not arrive: freshness is unknown. */
export const AFK_STALL_MS = 1_000;

/** One open settlement: the agreed cutoff tick, the deadlines it was proposed with, and the score each side read there. */
export interface AfkRun {
  epoch: number; cutoff: number; deadlines: [number | null, number | null];
  /** `now()` of the proposal and of the last (re)send. */
  at: number; sentAt: number;
  mine: AfkEvidence | null; theirs: AfkEvidence | null;
}
/** A proposal not committed after this long is dropped; the expiry stays latched and a new one follows. */
export const AFK_SETTLE_MS = 4_000;
/** The cutoff lies this many ticks beyond the host's next tick: past the delay, the 8 predicted ticks and the one-way trip. */
export const AFK_CUTOFF_MARGIN = 12;
/**
 * The latest cutoff an honest host can propose, on the guest's tick count `ticks` when the proposal arrives. The host's
 * next tick runs at most `maxPrediction` past its confirmed tick, which needs the guest's frame sampled `delay` ticks
 * earlier: so it lies at most `delay + maxPrediction + 1` ticks past the guest's own. A later cutoff would let the
 * accepted claim stand while the named side plays on for seconds (the claim is checked only on arrival).
 */
export const afkCutoffLimit = (ticks: number, delay: number, maxPrediction: number): number =>
  ticks + 2 * delay + maxPrediction + 1 + AFK_CUTOFF_MARGIN;
/** A frame-to-frame gap longer than this proves nothing about the player and is not counted. */
export const AFK_MAX_STEP_MS = 1_000;
const RESEND_MS = 250;
export const afkResendDue = (r: AfkRun, now: number): boolean => now - r.sentAt >= RESEND_MS;

type Pair<T> = [T, T];
export interface AfkSideView { warning: boolean; left: number }
export interface AfkSnapshot { serial: number; elapsed: [number, number] }
/** Pure state: every time is passed in, nothing reads a clock. `elapsed` is eligible inactivity per side in ms. */
export interface AfkState {
  elapsed: Pair<number>;
  /** Last tick whose frame was observed per side: replayed or older frames are ignored. */
  watermark: Pair<number>;
  /** The last drag target that counted as activity. */
  drag: Pair<number | null>;
  axisOn: Pair<boolean>;
  /** Confirmed ticks and when they last advanced, to tell a stalled input stream from a quiet player. */
  confirmed: number; progressAt: number | null;
  lastNow: number | null;
  serial: number;
  sentAt: number | null;
  sentWarn: Pair<boolean>;
  /** Eligible ms since the start; the deadlines below are on this axis, so they compare across sides in one epoch. */
  eligible: number;
  /** Eligible ms at which a side's inactivity reached the limit; null while it has not. */
  deadline: Pair<number | null>;
  /** The tick at which the idle side's own clock ran out: activity at or after it is too late, activity before it still counts. */
  cross: Pair<number | null>;
  /** Earliest activity seen while expired but before the crossing tick is known; it may still turn out to be pre-deadline. */
  late: Pair<number | null>;
  /** Last tick with intentional confirmed activity per side; a claim that a side ran out holds only while it stays before the crossing. */
  lastActive: Pair<number | null>;
}

export const createAfk = (): AfkState => ({ elapsed: [0, 0], watermark: [-1, -1], drag: [null, null], axisOn: [false, false], confirmed: -1, progressAt: null, lastNow: null, serial: 0, sentAt: null, sentWarn: [false, false], eligible: 0, deadline: [null, null], cross: [null, null], late: [null, null], lastActive: [null, null] });

/** Held movement or jump counts, also against a wall; neutral frames, analog noise and a drag target that stays put do not. */
function intentional(s: AfkState, side: 0 | 1, f: InputFrame): boolean {
  const a = Math.abs(f.axis);
  s.axisOn[side] = a >= AXIS_ON || (s.axisOn[side] && a >= AXIS_OFF);
  let drag = false;
  if (f.dragX === null) s.drag[side] = null;
  else if (s.drag[side] === null || Math.abs(f.dragX - s.drag[side]!) >= DRAG_MOVE) { drag = true; s.drag[side] = f.dragX; }
  return f.left || f.right || f.jump || f.jumpPressed || s.axisOn[side] || drag;
}

/** Feeds one actual (confirmed) frame. Preview or predicted frames must never come here. */
export function observeActivity(s: AfkState, side: 0 | 1, tick: number, frame: InputFrame): void {
  if (tick <= s.watermark[side]) return;
  s.watermark[side] = tick;
  const active = intentional(s, side, frame);
  if (!active) return;
  s.lastActive[side] = tick;
  if (s.elapsed[side] < AFK_EXPIRE_MS) { s.elapsed[side] = 0; return; }
  const c = s.cross[side];
  if (c === null) s.late[side] = Math.min(s.late[side] ?? tick, tick);   // too early to judge: the crossing tick decides
  else if (tick < c) resetSide(s, side);
}

function resetSide(s: AfkState, side: 0 | 1): void {
  s.elapsed[side] = 0; s.deadline[side] = null; s.cross[side] = null; s.late[side] = null;
}

/** True when `side` showed intentional activity at or after its latched crossing: it played on after running out. */
export const playedOn = (s: AfkState, side: 0 | 1): boolean => {
  const c = s.cross[side], last = s.lastActive[side];
  return c !== null && last !== null && last >= c;
};

/**
 * A crossing that was not settled lapses once its side played on: the clock starts over. The host calls it when a proposal
 * was dropped (the guest refused it, so nothing ends), the guest for its own clock, which then refuses the stale claim too.
 */
export function lapseIfPlayedOn(s: AfkState, side: 0 | 1): boolean {
  if (!playedOn(s, side)) return false;
  resetSide(s, side);
  return true;
}

/**
 * Latches the tick at which `side`'s own clock ran out (the side's own tick count: its inputs are numbered by it).
 * False = not expired here (yet): the report is no news. Activity seen before that tick is pre-deadline and cancels the expiry.
 */
export function noteCross(s: AfkState, side: 0 | 1, tick: number): boolean {
  if (s.elapsed[side] < AFK_EXPIRE_MS) return false;
  if (s.cross[side] !== null) return true;
  const early = s.late[side];
  if (early !== null && early < tick) { resetSide(s, side); return true; }
  s.cross[side] = tick; s.late[side] = null;
  return true;
}

/** Moves the clock to `now`; only eligible time (match running, not paused, link up) counts. */
export function advanceAfk(s: AfkState, now: number, eligible: boolean): void {
  if (eligible && s.lastNow !== null && now > s.lastNow) {
    const dt = now - s.lastNow;
    for (const i of [0, 1] as const) {
      if (s.deadline[i] === null && s.elapsed[i] + dt >= AFK_EXPIRE_MS) s.deadline[i] = s.eligible + (AFK_EXPIRE_MS - s.elapsed[i]);
    }
    s.eligible += dt;
    s.elapsed = [Math.min(AFK_EXPIRE_MS, s.elapsed[0] + dt), Math.min(AFK_EXPIRE_MS, s.elapsed[1] + dt)];
  }
  s.lastNow = now;
}

export function afkSide(s: AfkState, side: 0 | 1): AfkSideView {
  const e = s.elapsed[side];
  return e < AFK_WARN_MS ? { warning: false, left: (AFK_EXPIRE_MS - AFK_WARN_MS) / 1000 } : { warning: true, left: Math.ceil((AFK_EXPIRE_MS - e) / 1000) };
}

/** Host side: the state worth sending now (a warning flipped, or the send interval ran out), else null. */
export function takeSnapshot(s: AfkState, now: number): AfkSnapshot | null {
  const warn: Pair<boolean> = [afkSide(s, 0).warning, afkSide(s, 1).warning];
  const flipped = warn[0] !== s.sentWarn[0] || warn[1] !== s.sentWarn[1];
  if (s.sentAt !== null && !flipped && now - s.sentAt < SNAPSHOT_EVERY_MS) return null;
  s.sentAt = now; s.sentWarn = warn; s.serial++;
  return { serial: s.serial, elapsed: [s.elapsed[0], s.elapsed[1]] };
}

/** Guest side: takes the host's elapsed times when they are newer, then keeps counting on its own clock. */
export function adoptAfk(s: AfkState, snap: AfkSnapshot, now: number): boolean {
  if (snap.serial <= s.serial) return false;
  s.serial = snap.serial; s.elapsed = [snap.elapsed[0], snap.elapsed[1]]; s.lastNow = now;
  for (const i of [0, 1] as const) if (s.elapsed[i] < AFK_EXPIRE_MS) s.cross[i] = null;
  return true;
}

/**
 * True while confirmation has not advanced for AFK_STALL_MS although it was expected to (`expect`: the runner is not held
 * on purpose). Time before the stall was seen cannot be taken back, but the stall itself is then excluded from the clock.
 */
export function noteProgress(s: AfkState, confirmed: number, now: number, expect: boolean): boolean {
  if (confirmed !== s.confirmed || !expect || s.progressAt === null) { s.confirmed = confirmed; s.progressAt = now; return false; }
  return now - s.progressAt > AFK_STALL_MS;
}
