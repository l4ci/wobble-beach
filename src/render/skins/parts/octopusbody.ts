import { beginBody } from '../body-transform';
import { plainPath, swingPath } from '../swing';
import type { SkinPart } from '../types';
import { tentacle, type TentacleLine, tentaclePoint } from './limbs';

const FILL = '#e8628a', EDGE = '#7a1f3d', SUCKER = '#f8c6d4';

/** Tentacles from back to front of the picture: the upper pair, the lower pair, then the two in the middle. */
const TENTACLES: readonly TentacleLine[] = [
  [[-20, 15], [-29, 13], [-29, 27], [-36, 22.5], [-40.5, 19], [-40, 11], [-35, 9.5]],
  [[22, 14], [30, 12], [30, 26], [36.5, 21.5], [40.5, 18], [40, 10], [35, 8.5]],
  [[-15, 27], [-19, 40], [-32, 41], [-36, 36], [-38, 31], [-32, 29], [-31, 33]],
  [[18, 27], [22, 40], [33, 41], [36.5, 35], [38, 30], [32.5, 28], [31.5, 32]],
  [[-5, 28], [-5, 37.5], [-9, 40.2], [-14, 39], [-18, 37.5], [-16, 33.5], [-13, 34.5]],
  [[8, 28], [8, 37.5], [12, 40.2], [17, 39], [21, 37.5], [19, 33.5], [16, 34.5]],
];
/** The first two tentacles are raised and swing softly; the other four lie on the ground and stay still. */
const RAISED = 2, STRENGTH = 0.6;
/** Sucker positions along a tentacle (0 root … 2 tip) with their radius. */
const SUCKERS = [[0.3, 1.9], [0.62, 1.6], [0.95, 1.3]] as const;

/**
 * Octopus costume: pink suit with six tentacles that grow out of it, curl up beside the body and lie on the ground
 * (`facing`, +x = front); light suckers run along each one. The neck edge stays below the face.
 */
export const octopusbody: SkinPart = {
  id: 'octopusbody', anchor: 'body', swatch: FILL, clipToBody: true, swing: STRENGTH,
  draw(ctx, f) {
    beginBody(ctx, f);
    ctx.fillStyle = f.tint?.fill ?? FILL; ctx.strokeStyle = f.tint?.edge ?? EDGE; ctx.fillRect(-42, -2, 84, 46);
    // Neck edge
    ctx.beginPath(); ctx.moveTo(-32, -2); ctx.lineTo(32, -2); ctx.moveTo(-22, -1); ctx.quadraticCurveTo(0, 5, 22, -1); ctx.stroke();
    // Spots like on the hat
    ctx.fillStyle = f.tint?.edge ?? EDGE;
    for (const [x, y, r] of [[-10, 11, 2.2], [-3, 17, 1.6], [-13, 19, 1.5]] as const) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  },
  drawOver(ctx, f) {
    beginBody(ctx, f);
    for (const [i, line] of TENTACLES.entries()) {
      const p = i < RAISED ? swingPath(ctx, f, line[0], line[3], STRENGTH, f.facing) : plainPath(ctx);
      tentacle(ctx, line, 5, 2, f.tint?.fill ?? FILL, f.tint?.edge ?? EDGE, p);
      ctx.fillStyle = SUCKER;
      for (const [t, r] of SUCKERS) { const [x, y] = tentaclePoint(line, t); ctx.beginPath(); p.rigid(x, y, () => ctx.arc(x, y, r, 0, Math.PI * 2)); ctx.fill(); }
    }
    ctx.restore();
  },
};
