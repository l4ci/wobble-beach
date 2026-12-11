import { BLOB_LOW_Y, BLOB_R_LOW, BLOB_R_UP } from '../../config/constants';
import type { BlobGeom } from './geometry';

interface Point { x: number; y: number }
export type BodyEdges = { readonly left: number; readonly right: number };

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

/** One solver per used body frame; repeated sides/bands share each height's result. */
class BodyEdgeSolver {
  private readonly c: number;
  private readonly s: number;
  private readonly flanks: Point[][];
  private readonly center: Point;
  private readonly cache = new Map<number, BodyEdges>();
  private left = Infinity;
  private right = -Infinity;
  private intersections = 0;

  constructor(private readonly g: BlobGeom, rot: number) {
    const c = this.c = Math.cos(rot), s = this.s = Math.sin(rot);
    const local = (p: Point): Point => ({ x: c * (p.x - g.mx) + s * (p.y + 42), y: -s * (p.x - g.mx) + c * (p.y + 42) });
    this.flanks = bodyFlanks(g).map(curve => curve.map(local));
    this.center = local({ x: 0, y: -BLOB_LOW_Y });
  }

  at(y: number): BodyEdges {
    const cached = this.cache.get(y);
    if (cached) return cached;
    this.left = Infinity; this.right = -Infinity; this.intersections = 0;
    // Scalar roots and extrema avoid temporary arrays at every sampled height.
    for (let i = 0; i < this.flanks.length; i++) {
      const curve = this.flanks[i], p0 = curve[0], p1 = curve[1], p2 = curve[2];
      const a = p0.y - 2 * p1.y + p2.y, b = 2 * (p1.y - p0.y), k = p0.y - y;
      if (Math.abs(a) < 1e-10) {
        if (Math.abs(b) >= 1e-10) this.includeRoot(-k / b, p0, p1, p2);
      } else {
        const d = b * b - 4 * a * k;
        if (d >= 0) {
          const r = Math.sqrt(d);
          this.includeRoot((-b - r) / (2 * a), p0, p1, p2);
          this.includeRoot((-b + r) / (2 * a), p0, p1, p2);
        }
      }
    }
    const d = BLOB_R_LOW ** 2 - (y - this.center.y) ** 2;
    if (d >= 0) {
      const r = Math.sqrt(d);
      for (let side = -1; side <= 1; side += 2) {
        const x = side < 0 ? this.center.x - r : this.center.x + r;
        const bx = this.g.mx + this.c*x - this.s*y, by = -42 + this.s*x + this.c*y;
        let angle = Math.atan2(by + BLOB_LOW_Y, bx);
        if (angle < -0.3) angle += 2 * Math.PI;
        if (angle <= Math.PI + 0.3) this.include(x);
      }
    }
    if (this.intersections < 2) throw new RangeError(`Body edge height outside waist/belly: ${y}`);
    const edges = { left: this.left, right: this.right };
    this.cache.set(y, edges);
    return edges;
  }

  private includeRoot(t: number, p0: Point, p1: Point, p2: Point): void {
    if (t >= 0 && t <= 1) this.include((1-t)**2*p0.x + 2*(1-t)*t*p1.x + t*t*p2.x);
  }

  private include(x: number): void {
    this.left = Math.min(this.left, x); this.right = Math.max(this.right, x); this.intersections++;
  }
}

/** Two silhouette anchors at a garment-local height, before body-axis stretch/shrink.
 * Lazy: naked bodies allocate no solver state. Heights share cached results within a frame.
 * Current bands sample -2..14; head decorations are excluded. Throws RangeError if
 * left/right bounds cannot be found (including nonfinite heights).
 */
export function bodyEdgeAnchors(g: BlobGeom, rot: number): (localY: number) => BodyEdges {
  let solver: BodyEdgeSolver | undefined;
  return y => (solver ??= new BodyEdgeSolver(g, rot)).at(y);
}

/** The same silhouette read from a frame whose origin sits `rise` rest px above the body frame's origin on the
 * unrotated vertical (the neck frame: 10). Both frames share `rot` and the body axes, so a horizontal line in one
 * is a horizontal line in the other: shift the height by rise·cos and the edges by rise·sin.
 */
export function raisedEdgeAnchors(at: (localY: number) => BodyEdges, rot: number, rise: number): (localY: number) => BodyEdges {
  const dx = rise * Math.sin(rot), dy = rise * Math.cos(rot);
  return y => { const e = at(y - dy); return { left: e.left + dx, right: e.right + dx }; };
}
