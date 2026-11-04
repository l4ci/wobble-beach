import { BLOB_LOW_Y, BLOB_R_LOW, BLOB_R_UP } from '../../config/constants';
import type { BlobGeom } from './geometry';

interface Point { x: number; y: number }
export type BodyEdges = { left: number; right: number };

/** The drawn flank endpoints, including the legacy left/right head-join asymmetry. */
export function bodyFlanks(g: BlobGeom): [Point, Point, Point][] {
  return [
    [
      { x: BLOB_R_LOW * Math.cos(Math.PI + 0.3), y: -BLOB_LOW_Y + BLOB_R_LOW * Math.sin(Math.PI + 0.3) },
      { x: g.mx - 24, y: -52 },
      { x: g.ux - BLOB_R_UP * Math.cos(0.25), y: g.uy + BLOB_R_UP * Math.sin(0.25) },
    ],
    [
      { x: g.ux + BLOB_R_UP * Math.cos(0.25), y: g.uy - BLOB_R_UP * Math.sin(0.25) },
      { x: g.mx + 24, y: -52 },
      { x: BLOB_R_LOW * Math.cos(0.3), y: -BLOB_LOW_Y - BLOB_R_LOW * Math.sin(0.3) },
    ],
  ];
}

function roots(a: number, b: number, c: number): number[] {
  if (Math.abs(a) < 1e-10) return Math.abs(b) < 1e-10 ? [] : [-c / b];
  const d = b * b - 4 * a * c;
  if (d < 0) return [];
  const r = Math.sqrt(d);
  return [(-b - r) / (2 * a), (-b + r) / (2 * a)];
}

/** Two silhouette anchors at a garment-local height, before body-axis stretch/shrink.
 * Valid across the waist/belly used by wrap parts; head decorations are intentionally excluded.
 */
export function bodyEdgeAnchors(g: BlobGeom, rot: number): (localY: number) => BodyEdges {
  const c = Math.cos(rot), s = Math.sin(rot);
  const local = (p: Point): Point => ({ x: c * (p.x - g.mx) + s * (p.y + 42), y: -s * (p.x - g.mx) + c * (p.y + 42) });
  const flanks = bodyFlanks(g).map(curve => curve.map(local));
  const center = local({ x: 0, y: -BLOB_LOW_Y });
  return y => {
    const xs: number[] = [];
    for (const [p0, p1, p2] of flanks) {
      for (const t of roots(p0.y - 2 * p1.y + p2.y, 2 * (p1.y - p0.y), p0.y - y)) {
        if (t >= 0 && t <= 1) xs.push((1-t)**2*p0.x + 2*(1-t)*t*p1.x + t*t*p2.x);
      }
    }
    const d = BLOB_R_LOW ** 2 - (y - center.y) ** 2;
    if (d >= 0) for (const x of [center.x - Math.sqrt(d), center.x + Math.sqrt(d)]) {
      const bx = g.mx + c*x - s*y, by = -42 + s*x + c*y;
      let angle = Math.atan2(by + BLOB_LOW_Y, bx);
      if (angle < -0.3) angle += 2 * Math.PI;
      if (angle <= Math.PI + 0.3) xs.push(x);
    }
    if (xs.length < 2) throw new RangeError(`Body edge height outside waist/belly: ${y}`);
    return { left: Math.min(...xs), right: Math.max(...xs) };
  };
}
