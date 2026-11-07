import type { InputFrame } from '../sim/types';

/** Inactivity before the warning, and the whole span until the (T2) expiry: 15 s warning + 15 s countdown. */
export const AFK_WARN_MS = 15_000;
export const AFK_EXPIRE_MS = 30_000;
/** The host sends its state at least this often so the guest's own clock cannot drift. */
const SNAPSHOT_EVERY_MS = 500;
/** Analog axis below this is drift, not intent. */
const AXIS_ACTIVE = 0.25;

type Pair<T> = [T, T];
export interface AfkSideView { warning: boolean; left: number }
export interface AfkSnapshot { serial: number; elapsed: [number, number] }
/** Pure state: every time is passed in, nothing reads a clock. `elapsed` is eligible inactivity per side in ms. */
export interface AfkState {
  elapsed: Pair<number>;
  /** Last tick whose frame was observed per side: replayed or older frames are ignored. */
  watermark: Pair<number>;
  drag: Pair<number | null>;
  lastNow: number | null;
  serial: number;
  sentAt: number | null;
  sentWarn: Pair<boolean>;
}

export const createAfk = (): AfkState => ({ elapsed: [0, 0], watermark: [-1, -1], drag: [null, null], lastNow: null, serial: 0, sentAt: null, sentWarn: [false, false] });

/** Held movement or jump counts, also against a wall; neutral frames and a drag target that did not change do not. */
function intentional(f: InputFrame, lastDrag: number | null): boolean {
  return f.left || f.right || f.jump || f.jumpPressed || Math.abs(f.axis) >= AXIS_ACTIVE || (f.dragX !== null && f.dragX !== lastDrag);
}

/** Feeds one actual (confirmed) frame. Preview or predicted frames must never come here. */
export function observeActivity(s: AfkState, side: 0 | 1, tick: number, frame: InputFrame): void {
  if (tick <= s.watermark[side]) return;
  s.watermark[side] = tick;
  const active = intentional(frame, s.drag[side]);
  s.drag[side] = frame.dragX;
  if (active) s.elapsed[side] = 0;
}

/** Moves the clock to `now`; only eligible time (match running, not paused, link up) counts. */
export function advanceAfk(s: AfkState, now: number, eligible: boolean): void {
  if (eligible && s.lastNow !== null && now > s.lastNow) {
    const dt = now - s.lastNow;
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
  return true;
}
