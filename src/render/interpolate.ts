import type { BlobCosmetic, MatchState, PerPlace } from '../sim/types';

type Pt = { x: number; y: number };
type BlobSnapshot = Pt & { cos: BlobCosmetic; drawnCos: BlobCosmetic };
const COSMETIC_FIELDS = ['wob', 'wobT', 'sway', 'shrinkT'] as const;
/** Structural presentation input supplied by app; render does not depend on the network layer. */
type PreviousPositions = { readonly frame: number; readonly ball: Readonly<Pt>; readonly blobs: readonly [Readonly<Pt>, Readonly<Pt>, ...Readonly<Pt>[]] };
/** Positions of the shown match at the start of the newest tick (render-side copy; the sim never sees it). */
export interface PositionSnapshot { src: MatchState; frame: number; phase: MatchState['phase']; ball: Pt & { ang: number }; blobs: PerPlace<BlobSnapshot>; trail: Pt[] }

/** Largest per-tick move that still counts as motion; anything above is a teleport and is drawn unblended (ball smash < 40, blob dash < 20). */
const MAX_BALL_STEP = 60, MAX_BLOB_STEP = 30;
/** Phases entered by a position reset (serve reset, set start, new match): the entering tick teleports. */
const RESET_PHASES: readonly MatchState['phase'][] = ['menu', 'countdown', 'serve'];

const snapshotBlob = (b: MatchState['blobs'][number]): BlobSnapshot => ({ x: b.x, y: b.y, cos: { ...b.cos }, drawnCos: { ...b.cos } });

export function snapshotPositions(m: MatchState): PositionSnapshot {
  return { src: m, frame: m.frame, phase: m.phase, ball: { x: m.ball.x, y: m.ball.y, ang: m.ball.ang },
    blobs: m.blobs.map(snapshotBlob) as PerPlace<BlobSnapshot>, trail: m.trail.map(p => ({ x: p.x, y: p.y })) };
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const dist = (a: Pt, b: Pt): number => Math.hypot(b.x - a.x, b.y - a.y);
const len = (p: Pt): number => Math.hypot(p.x, p.y);

/** True when `prev` -> `m` is exactly one ordinary tick of the same match, i.e. safe to blend. */
function continuous(m: MatchState, prev: PositionSnapshot): boolean {
  if (prev.src !== m || m.frame !== prev.frame + 1) return false;   // other match, replay seek, prediction correction
  if (m.trail.length < prev.trail.length) return false;             // resetPositions clears the trail
  if (m.phase !== prev.phase && RESET_PHASES.includes(m.phase)) return false;
  return dist(prev.ball, m.ball) <= MAX_BALL_STEP && m.blobs.length === prev.blobs.length && m.blobs.every((b, p) => dist(prev.blobs[p]!, b) <= MAX_BLOB_STEP);
}

/**
 * Draw-only view at `prev + (current - previous) * alpha`, including rotation, deformation and animation time.
 * Cosmetic drawing buffers belong to the snapshot and are borrowed until the next sample.
 * Returns `m` itself when there is nothing to blend (no snapshot, teleport). Never mutates `m`.
 * The newest trail point is the drawn ball, so the trail does not lag behind it.
 */
export function interpolateMatch(m: MatchState, prev: PositionSnapshot | null, alpha: number): MatchState {
  if (!prev || alpha >= 1 || !continuous(m, prev)) return m;
  const a = Math.max(0, alpha);
  const ball = { ...m.ball, x: lerp(prev.ball.x, m.ball.x, a), y: lerp(prev.ball.y, m.ball.y, a), ang: lerp(prev.ball.ang, m.ball.ang, a) };
  const blob = (current: MatchState['blobs'][number], i: number) => {
    const before = prev.blobs[i]!, cos = before.drawnCos;
    Object.assign(cos, current.cos);
    for (const key of COSMETIC_FIELDS) cos[key] = lerp(before.cos[key], current.cos[key], a);
    for (const key of ['low', 'long'] as const) { const now = current.cos[key]; if (now === undefined) delete cos[key]; else cos[key] = lerp(before.cos[key] ?? now, now, a); }   // playtest moves (#2982)
    return { ...current, x: lerp(before.x, current.x, a), y: lerp(before.y, current.y, a), cos };
  };
  const n = m.trail.length, k = prev.trail.length;
  // Trail points slide one tick per tick: blend each with the point of the same age one tick earlier.
  // Only a live rally extends the trail buffer; after it the trail fades where it ended while the ball rolls on.
  const trail = m.phase !== 'play' ? m.trail : m.trail.map((p, i) => {
    const j = k - (n - i);   // same age in the previous snapshot (when it grew, the oldest has no predecessor)
    const q = j >= 0 && j < k ? prev.trail[j] : null;
    return q ? { x: lerp(q.x, p.x, a), y: lerp(q.y, p.y, a) } : p;
  });
  if (n > 0 && m.phase === 'play') trail[n - 1] = { x: ball.x, y: ball.y };
  return { ...m, frame: lerp(prev.frame, m.frame, a), ball, blobs: m.blobs.map(blob) as MatchState['blobs'], trail };
}

/** Ticks over which a prediction correction is blended into the drawing, the correction tick included. */
const CORRECTION_TICKS = 3;
/** Draw-only error laid over the live ball and blob positions while a correction blends out. */
type Offsets = { ball: Pt; blobs: [Pt, Pt] };
const ZERO: Offsets = { ball: { x: 0, y: 0 }, blobs: [{ x: 0, y: 0 }, { x: 0, y: 0 }] };
const scaled = (o: Offsets, k: number): Offsets =>
  ({ ball: { x: o.ball.x * k, y: o.ball.y * k }, blobs: [{ x: o.blobs[0].x * k, y: o.blobs[0].y * k }, { x: o.blobs[1].x * k, y: o.blobs[1].y * k }] });
/** Drawn minus the exact corrected position one tick back, including any still-decaying drawing offset. */
const errorOf = (drawn: Pt, at: Pt, corrected: Pt): Pt =>
  ({ x: drawn.x + at.x - corrected.x, y: drawn.y + at.y - corrected.y });
const shift = (p: Pt, a: Pt, b: Pt, t: number): Pt => ({ x: p.x + lerp(a.x, b.x, t), y: p.y + lerp(a.y, b.y, t) });

/**
 * Render-side holder of the previous-tick snapshot. `corrections` is the online prediction's correction counter
 * (0 offline): a correction rebuilds the preview in place with the frame counter still +1. A rise across a tick
 * keeps the drawing where it was and blends the error out over `CORRECTION_TICKS` ticks; an error above the
 * teleport limits drops the snapshot and the corrected position is drawn at once.
 */
export function createInterpolator() {
  let snap: PositionSnapshot | null = null, mark = 0;
  /** Correction error at the start (`from`) and end (`to`) of the newest tick; `err`/`left` drive the decay. */
  let from: Offsets | null = null, to: Offsets | null = null, err: Offsets | null = null, left = 0;
  return {
    beginTick(m: MatchState, corrections = 0): void { snap = snapshotPositions(m); mark = corrections; from = to; },
    endTick(m: MatchState, corrections = 0, previousPositions?: PreviousPositions | null): void {
      if (!snap || !continuous(m, snap)) { from = to = err = null; return; }
      if (corrections !== mark) {
        if (!previousPositions || previousPositions.frame !== snap.frame) {
          snap = null; from = to = err = null; return;
        }
        const at = from ?? ZERO;
        const e: Offsets = { ball: errorOf(snap.ball, at.ball, previousPositions.ball),
          blobs: [errorOf(snap.blobs[0], at.blobs[0], previousPositions.blobs[0]), errorOf(snap.blobs[1], at.blobs[1], previousPositions.blobs[1])] };
        if (len(e.ball) > MAX_BALL_STEP || len(e.blobs[0]) > MAX_BLOB_STEP || len(e.blobs[1]) > MAX_BLOB_STEP) {
          snap = null; from = to = err = null; return;
        }
        // Interpolate the corrected motion, then fade only the actual prediction error over it.
        // Prediction supplies coordinates only; retain the captured rotation and cosmetic buffers.
        snap = { ...snap,
          ball: { ...snap.ball, x: previousPositions.ball.x, y: previousPositions.ball.y },
          blobs: [{ ...snap.blobs[0], x: previousPositions.blobs[0].x, y: previousPositions.blobs[0].y },
            { ...snap.blobs[1], x: previousPositions.blobs[1].x, y: previousPositions.blobs[1].y }],
        };
        from = err = e; left = CORRECTION_TICKS;
      }
      if (err && --left > 0) to = scaled(err, left / CORRECTION_TICKS);
      else { to = null; err = null; }
    },
    /** Blob movement over the newest tick (after `endTick`), from the corrected start; null when it was no ordinary tick (seek, new match, teleport, dropped correction, pause). */
    blobSteps(m: MatchState): readonly [Pt, Pt] | null {
      const start = snap;
      if (!start || !continuous(m, start)) return null;
      const step = (i: 0 | 1): Pt => ({ x: m.blobs[i].x - start.blobs[i].x, y: m.blobs[i].y - start.blobs[i].y });
      return [step(0), step(1)];
    },
    view(m: MatchState, alpha: number): MatchState {
      const v = interpolateMatch(m, snap, alpha);
      if (v === m || (!from && !to)) return v;
      const a = from ?? ZERO, b = to ?? ZERO, t = Math.max(0, alpha);
      const ball = { ...v.ball, ...shift(v.ball, a.ball, b.ball, t) };
      const blobs: MatchState['blobs'] = [{ ...v.blobs[0], ...shift(v.blobs[0], a.blobs[0], b.blobs[0], t) }, { ...v.blobs[1], ...shift(v.blobs[1], a.blobs[1], b.blobs[1], t) }];
      const n = v.trail.length;
      const trail = n > 0 && v.phase === 'play' ? [...v.trail.slice(0, n - 1), { x: ball.x, y: ball.y }] : v.trail;
      return { ...v, ball, blobs, trail };
    },
  };
}
