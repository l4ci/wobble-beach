import type { MatchState } from '../sim/types';

type Pt = { x: number; y: number };
/** Positions of the shown match at the start of the newest tick (render-side copy; the sim never sees it). */
export interface PositionSnapshot { src: MatchState; frame: number; phase: MatchState['phase']; ball: Pt; blobs: [Pt, Pt]; trail: Pt[] }

/** Largest per-tick move that still counts as motion; anything above is a teleport and is drawn unblended (ball smash < 40, blob dash < 20). */
const MAX_BALL_STEP = 60, MAX_BLOB_STEP = 30;
/** Phases entered by a position reset (serve reset, set start, new match): the entering tick teleports. */
const RESET_PHASES: readonly MatchState['phase'][] = ['menu', 'countdown', 'serve'];

export function snapshotPositions(m: MatchState): PositionSnapshot {
  return { src: m, frame: m.frame, phase: m.phase, ball: { x: m.ball.x, y: m.ball.y },
    blobs: [{ x: m.blobs[0].x, y: m.blobs[0].y }, { x: m.blobs[1].x, y: m.blobs[1].y }], trail: m.trail.map(p => ({ x: p.x, y: p.y })) };
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const dist = (a: Pt, b: Pt): number => Math.hypot(b.x - a.x, b.y - a.y);

/** True when `prev` -> `m` is exactly one ordinary tick of the same match, i.e. safe to blend. */
function continuous(m: MatchState, prev: PositionSnapshot): boolean {
  if (prev.src !== m || m.frame !== prev.frame + 1) return false;   // other match, replay seek, prediction correction
  if (m.trail.length < prev.trail.length) return false;             // resetPositions clears the trail
  if (m.phase !== prev.phase && RESET_PHASES.includes(m.phase)) return false;
  return dist(prev.ball, m.ball) <= MAX_BALL_STEP && dist(prev.blobs[0], m.blobs[0]) <= MAX_BLOB_STEP && dist(prev.blobs[1], m.blobs[1]) <= MAX_BLOB_STEP;
}

/**
 * Draw-only view of `m` at `prev + (current - previous) * alpha` for ball, blobs and trail.
 * Returns `m` itself when there is nothing to blend (no snapshot, teleport). Never mutates `m`.
 * The newest trail point is the drawn ball, so the trail does not lag behind it.
 */
export function interpolateMatch(m: MatchState, prev: PositionSnapshot | null, alpha: number): MatchState {
  if (!prev || alpha >= 1 || !continuous(m, prev)) return m;
  const a = Math.max(0, alpha);
  const ball = { ...m.ball, x: lerp(prev.ball.x, m.ball.x, a), y: lerp(prev.ball.y, m.ball.y, a) };
  const blob = (i: 0 | 1) => ({ ...m.blobs[i], x: lerp(prev.blobs[i].x, m.blobs[i].x, a), y: lerp(prev.blobs[i].y, m.blobs[i].y, a) });
  const n = m.trail.length, k = prev.trail.length;
  // Trail points slide one tick per tick: blend each with the point of the same age one tick earlier.
  // Only a live rally extends the trail buffer; after it the trail fades where it ended while the ball rolls on.
  const trail = m.phase !== 'play' ? m.trail : m.trail.map((p, i) => {
    const j = k - (n - i);   // same age in the previous snapshot (when it grew, the oldest has no predecessor)
    const q = j >= 0 && j < k ? prev.trail[j] : null;
    return q ? { x: lerp(q.x, p.x, a), y: lerp(q.y, p.y, a) } : p;
  });
  if (n > 0 && m.phase === 'play') trail[n - 1] = { x: ball.x, y: ball.y };
  return { ...m, ball, blobs: [blob(0), blob(1)], trail };
}

/**
 * Render-side holder of the previous-tick snapshot. `corrections` is the online prediction's correction counter
 * (0 offline): a correction rebuilds the preview in place with the frame counter still +1, so a rise across a tick
 * drops the snapshot and the corrected position is drawn unblended, however small the jump.
 */
export function createInterpolator() {
  let snap: PositionSnapshot | null = null, mark = 0;
  return {
    beginTick(m: MatchState, corrections = 0): void { snap = snapshotPositions(m); mark = corrections; },
    endTick(corrections = 0): void { if (corrections !== mark) snap = null; },
    view(m: MatchState, alpha: number): MatchState { return interpolateMatch(m, snap, alpha); },
  };
}
