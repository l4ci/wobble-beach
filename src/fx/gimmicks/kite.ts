import { SEA_TOP } from '../../config/constants';
import { kiteGeometry, nearestCurvePoint } from '../gimmick-geometry';
import { rnd } from '../state';
import type { GimmickDef } from './types';

export type { KiteFields } from '../../config/gimmick-state';

export const KITE_COLORS = [['#ff5a5a', '#ffd21f'], ['#2f8cff', '#ffffff'], ['#2ecc71', '#ffd21f'], ['#b36bff', '#ff8cc8']];

export const kite = {
  weight: 1, moving: true, layer: 'sky',
  spawn: (base, rng) => ({ ...base, y: rnd(rng, 70, 170), v: rnd(rng, 0.5, 0.8), col: KITE_COLORS[Math.floor(rng.next() * KITE_COLORS.length)] }),
  /** Cut loose: drifts on for 120 ticks. */
  preempt: g => {
    if (!g.cut) return false;
    g.x += g.v * g.dir;
    if (++g.cut.elapsed >= 120) g.done = true;
    return true;
  },
  /** The painted string: thin, so gimmick bodies keep priority. */
  clickAfterBodies: true,
  onClick: (g, c) => {
    const geometry = kiteGeometry(g, c.fx.sea);
    const nearest = nearestCurvePoint(g.cut?.curve ?? geometry.string, { x: c.x, y: c.y }, c.scale);
    const bounds = c.visibleBounds;
    // Sky strings are painted over by the sea/dune starting at SEA_TOP, even inside the viewport.
    const visible = (p: { x: number; y: number }) => p.y < SEA_TOP && (!bounds || (p.x >= bounds.x0 && p.x <= bounds.x1 && p.y >= bounds.y0 && p.y <= bounds.y1));
    if (!(visible({ x: c.x, y: c.y }) && visible(nearest.point) && nearest.distance <= (c.touch ? 12 : 6) / c.scale)) return false;
    if (!g.cut) g.cut = { elapsed: 0, curve: geometry.string, u: nearest.u, point: nearest.point, body: geometry.body, angle: geometry.angle, boat: geometry.boat, gap: 6 / c.scale };
    return true;
  },
} satisfies GimmickDef<'kite'>;
