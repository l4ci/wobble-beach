import { REACTIONS, type ReactionId } from '../config/reactions';

export { REACTIONS, type ReactionId };

/** Bubble lifetime and the last part of it that fades out. */
export const BUBBLE_MS = 3000, BUBBLE_FADE_MS = 500;
/** Sends 1 and 2 in a row are free; every later send starts the next lockout of this list (the last entry is the cap). */
export const FREE_SENDS = 2;
export const LOCKOUTS_MS = [2000, 4000, 8000, 15000] as const;
/** The streak counter resets after this much quiet, counted from the later of the last send and the end of its lockout. */
export const QUIET_RESET_MS = 10_000;
/** Aim vectors shorter than this (stick and key aim are 0..1) select nothing. */
export const AIM_DEAD = 0.5;

/** Slot of an aim vector (screen coordinates, y down) on the pointy-top hexagon; null inside the dead zone. Boundary angles go clockwise. */
export function aimToSlot(x: number, y: number, dead = AIM_DEAD): number | null {
  if (Math.hypot(x, y) < dead) return null;
  const deg = Math.atan2(-y, x) * 180 / Math.PI;   // 0 = right, 90 = up
  return ((Math.round((90 - deg) / 60 + 1e-9) % 6) + 6) % 6;
}

export interface Bubble { id: ReactionId; emoji: string; /** 0 fresh .. 1 gone. */ age: number; /** Opacity 0..1. */ alpha: number }

interface SideState { sends: number; quietFrom: number; lockUntil: number; shown: { id: ReactionId; at: number } | null }
const fresh = (): SideState => ({ sends: 0, quietFrom: 0, lockUntil: 0, shown: null });

/**
 * Presentation-only reaction state per match side: the spam gate and the bubble. Never part of the simulation,
 * `InputFrame`, checksums or replays. The clock is always passed in (ms, any monotonic source).
 */
export interface Reactions {
  /** Applies the gate; on success the bubble is set and true is returned. */
  send(side: 0 | 1, id: ReactionId, now: number): boolean;
  /** Remaining lockout in ms, 0 when free. */
  lockedFor(side: 0 | 1, now: number): number;
  bubble(side: 0 | 1, now: number): Bubble | null;
  clear(): void;
}

export function createReactions(): Reactions {
  const sides: [SideState, SideState] = [fresh(), fresh()];
  const settle = (s: SideState, now: number): void => { if (s.sends > 0 && now - s.quietFrom >= QUIET_RESET_MS) { s.sends = 0; s.lockUntil = 0; } };
  return {
    send(side, id, now) {
      const s = sides[side]; settle(s, now);
      if (now < s.lockUntil) return false;
      s.sends++;
      const lock = s.sends <= FREE_SENDS ? 0 : LOCKOUTS_MS[Math.min(s.sends - FREE_SENDS, LOCKOUTS_MS.length) - 1];
      s.lockUntil = lock ? now + lock : 0;
      s.quietFrom = Math.max(now, s.lockUntil);
      s.shown = { id, at: now };
      return true;
    },
    lockedFor(side, now) { const s = sides[side]; settle(s, now); return Math.max(0, s.lockUntil - now); },
    bubble(side, now) {
      const s = sides[side].shown; if (!s) return null;
      const age = now - s.at;
      if (age < 0 || age >= BUBBLE_MS) return null;
      return { id: s.id, emoji: REACTIONS.find(r => r.id === s.id)!.emoji, age: age / BUBBLE_MS, alpha: Math.min(1, (BUBBLE_MS - age) / BUBBLE_FADE_MS) };
    },
    clear() { sides[0] = fresh(); sides[1] = fresh(); },
  };
}
