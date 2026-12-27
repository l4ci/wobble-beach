/**
 * Playtest moves (#2982), touch layout "stick only" (jump = stick up): the lower half of the stick.
 * Down = crouch while held. A quick way down that ends in a lower corner = one dive to that side. The way there may be a straight
 * diagonal, or a drop of a thumb that already runs. A slow way down is a crouch, in the corner a slow run.
 * All lengths are CSS px from where the finger came down, or from where it has slowly sunk to since.
 */
export const DOWN_ON = 28, DOWN_OFF = 17, DIVE_DOWN = 34, CORNER = 26;
/** Slowest dive: from `LEVEL` to `DOWN_ON` in this time; the corner may be reached this much after the crouch began. */
export const DIVE_MS = 160, CORNER_MS = 120;
/** For a moment after a jump the way down starts high and fast, so it must go further. */
const LEVEL = 8, AFTER_UP_MS = 250, AFTER_UP_DOWN = 38, UP = -15;
/** A resting thumb sinks: the zero line follows it slowly, but never far. FAR: the zero line follows a finger far below. */
const SINK_MS = 3000, SINK_MAX = 12, FAR = 48;

export interface StickDown { on: boolean; zero: number; y: number; t: number; levelT: number; upT: number; onT: number; quick: boolean; dived: boolean }
export const newStickDown = (t: number): StickDown => ({ on: false, zero: 0, y: 0, t, levelT: t, upT: -Infinity, onT: 0, quick: false, dived: false });

/** One finger move: `x`, `y` px from the stick's middle, y down. Returns true in the one move that starts a dive. */
export function stickDownStep(s: StickDown, x: number, y: number, t: number): boolean {
  if (!s.on) {
    if (s.y > s.zero && s.y - s.zero < DOWN_OFF) s.zero = Math.min(SINK_MAX, s.zero + (s.y - s.zero) * (1 - Math.exp(-Math.max(0, t - s.t) / SINK_MS)));
    // The last moment at level: interpolated between two moves, because a fast thumb jumps many px per move.
    const was = s.y - s.zero, now = y - s.zero;
    if (now <= LEVEL) s.levelT = t; else if (was <= LEVEL) { const from = Math.max(s.t, t - 40); s.levelT = from + (t - from) * (LEVEL - was) / (now - was); }   // a resting finger sends no moves
  }
  if (y < UP) s.upT = t;
  if (y - s.zero > FAR) s.zero = y - FAR;
  else if (y < s.zero) s.zero = Math.max(0, y);
  const down = y - s.zero;
  if (s.on) { if (down < DOWN_OFF) { s.on = false; s.dived = false; } }
  else if (down >= (t - s.upT < AFTER_UP_MS ? AFTER_UP_DOWN : DOWN_ON)) { s.on = true; s.onT = t; s.quick = t - s.levelT <= DIVE_MS; }
  s.y = y; s.t = t;
  if (!s.on || s.dived || !s.quick || t - s.onT > CORNER_MS || y < DIVE_DOWN || Math.abs(x) < CORNER) return false;
  s.dived = true;
  return true;
}
