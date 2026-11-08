/** Ball speed (px per tick) over which the trail fades in; the old hard switch sat at 10.5, the middle of the band. */
export const TRAIL_BAND: readonly [number, number] = [9, 12];

/** Target trail opacity 0..1: smoothstep over the speed band, 0 when the rally is not live. */
export function trailTarget(speed: number, live: boolean): number {
  if (!live) return 0;
  const [lo, hi] = TRAIL_BAND;
  const t = Math.min(1, Math.max(0, (speed - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
}

/** Per-tick exponential smoothing: damps flicker near the band edges and gives a fade-out of ~15 ticks when the rally ends. */
export function smoothTrail(cur: number, target: number): number {
  const next = cur + (target - cur) * 0.2;
  return Math.abs(next - target) < 0.004 ? target : next;
}
