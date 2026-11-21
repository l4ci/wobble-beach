import type { BlobGeom } from '../skins/geometry';
import { BLOB_R_UP } from '../../config/constants';
import { FACE_WINDOW, type GradientStop, type PatternSpec, type Shape } from './types';

type Ctx = CanvasRenderingContext2D;

/**
 * One Path2D per layer, built on first draw: Path2D is a per-test stub in Node, so building at import would fail.
 * Shapes are fixed data, so a path never changes after it is built.
 */
const cache = new Map<PatternSpec, Path2D[]>();
export const resetPatternCache = (): void => cache.clear();

function addShape(p: Path2D, s: Shape): void {
  if (s.kind === 'ellipse') {
    p.moveTo(s.x + s.rx * Math.cos(s.rot), s.y + s.rx * Math.sin(s.rot));
    p.ellipse(s.x, s.y, s.rx, s.ry, s.rot, 0, Math.PI * 2);
  } else if (s.kind === 'poly') {
    p.moveTo(s.pts[0]!, s.pts[1]!);
    for (let i = 2; i < s.pts.length; i += 2) p.lineTo(s.pts[i]!, s.pts[i + 1]!);
    p.closePath();
  } else p.addPath(new Path2D(s.d));
}

export function patternPaths(spec: PatternSpec): Path2D[] {
  let paths = cache.get(spec);
  if (!paths) {
    paths = spec.layers.map(layer => { const p = new Path2D(); for (const s of layer.shapes) addShape(p, s); return p; });
    cache.set(spec, paths);
  }
  return paths;
}

/** Shapes follow the lean (shear by ux/uy: feet stay, the head moves by ux) and mirror for the left-facing side. */
function patternSpace(ctx: Ctx, g: BlobGeom, facing: 1 | -1): void {
  ctx.transform(1, 0, g.ux / g.uy, 1, 0, 0);
  ctx.scale(facing, 1);
}

/** Smooth body gradient along the body axis, from the head top to the feet; it tilts with the lean. */
export function patternGradient(ctx: Ctx, g: BlobGeom, stops: readonly GradientStop[]): CanvasGradient {
  const gradient = ctx.createLinearGradient(g.ux, g.uy - BLOB_R_UP, 0, 0);
  for (const [offset, color] of stops) gradient.addColorStop(offset, color);
  return gradient;
}

/**
 * Pattern layers inside the body clip (the caller has filled the shade band): lit colours everywhere, then the
 * shade colours inside the band, so the shade band also darkens the pattern. Body squash and shrink come from
 * the caller's scale; no allocation per frame.
 */
export function drawPattern(ctx: Ctx, spec: PatternSpec, g: BlobGeom, facing: 1 | -1, band: Path2D): void {
  if (!spec.layers.length) return;
  const paths = patternPaths(spec);
  ctx.save(); patternSpace(ctx, g, facing);
  spec.layers.forEach((layer, i) => { ctx.fillStyle = layer.fill; ctx.fill(paths[i]!); });
  ctx.restore();
  ctx.save(); ctx.clip(band); patternSpace(ctx, g, facing);
  spec.layers.forEach((layer, i) => { ctx.fillStyle = layer.shade; ctx.fill(paths[i]!); });
  ctx.restore();
}

/**
 * Pattern ink alone, for the contact-sheet checks: the caller sets the body transform and clip.
 * `faceOnly` limits the ink to the face window, which must stay (nearly) empty.
 */
export function drawPatternInk(ctx: Ctx, spec: PatternSpec, g: BlobGeom, facing: 1 | -1, faceOnly = false): void {
  const paths = patternPaths(spec);
  ctx.save(); patternSpace(ctx, g, facing);
  if (faceOnly) { const w = new Path2D(); w.ellipse(FACE_WINDOW.x, FACE_WINDOW.y, FACE_WINDOW.rx, FACE_WINDOW.ry, 0, 0, Math.PI * 2); ctx.clip(w); }
  spec.layers.forEach((layer, i) => { ctx.fillStyle = layer.fill; ctx.fill(paths[i]!); });
  ctx.restore();
}
