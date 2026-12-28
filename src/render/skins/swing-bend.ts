import type { PartFrame } from './types';

// Loose piece with two hinges and straight segments (#2302); `swing.ts` bends smoothly. Apart, so a part loads only what it draws with.

/** Maps a local point of a loose piece: `seg` 0 = fixed, 1 = below the base joint, 2 = below the tip joint. */
export type Bend = (x: number, y: number, seg: 0 | 1 | 2) => [number, number];

const IDENTITY: Bend = (x, y) => [x, y];
/** Below this angle a piece counts as at rest and draws exactly its rest path. */
const REST = 1e-4;

/**
 * Point mapper for a loose piece hinged at `j1` (base) and `j2` (tip joint), both in the part's local frame.
 * `strength` scales the swing (1 = medium). `mirror` is the x sign of the frame the piece is drawn in
 * (`ctx.scale(mirror, 1)` inside the body transform), so world angles turn the right way on both court sides.
 * Without `f.swing` (thumbnails, catalog images, menus) or at rest every point maps to itself.
 */
export function bend(f: PartFrame, j1: readonly [number, number], j2: readonly [number, number], strength: number, mirror: 1 | -1): Bend {
  if (!f.swing) return IDENTITY;
  const a = mirror * f.swing.a * strength, b = mirror * f.swing.b * strength;
  if (Math.abs(a) < REST && Math.abs(b) < REST) return IDENTITY;
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
  const turn = (x: number, y: number, ox: number, oy: number, c: number, s: number): [number, number] =>
    [ox + c * (x - ox) - s * (y - oy), oy + s * (x - ox) + c * (y - oy)];
  const [kx, ky] = turn(j2[0], j2[1], j1[0], j1[1], ca, sa);   // tip joint after the base turn
  return (x, y, seg) => {
    if (seg === 0) return [x, y];
    if (seg === 1) return turn(x, y, j1[0], j1[1], ca, sa);
    const [tx, ty] = turn(x, y, j2[0], j2[1], cb, sb);
    return [tx - j2[0] + kx, ty - j2[1] + ky];
  };
}

/** Vertex of a loose piece's outline: local point, segment, and `true` for a vertex that exists only to hinge (it lies on a straight edge at rest). */
export type PieceVertex = readonly [x: number, y: number, seg: 0 | 1 | 2, hinge?: boolean];

/** Traces a loose piece as one closed path (no seams between segments). At rest the hinge vertices are left out, so the part draws exactly its old path. */
export function tracePiece(ctx: CanvasRenderingContext2D, at: Bend, outline: readonly PieceVertex[]): void {
  const rest = at === IDENTITY;
  ctx.beginPath();
  let first = true;
  for (const [x, y, seg, hinge] of outline) {
    if (rest && hinge) continue;
    const [px, py] = at(x, y, seg);
    if (first) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    first = false;
  }
  ctx.closePath();
}
