import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

/** A stiff topper on a short fir tip: the star only nods. */
const STRENGTH = 0.7;
const FILL = '#ffd23b', EDGE = '#a2730d', SHINE = '#fff4b0', PINE = '#2f8a46', PINE_EDGE = '#17532a';
const BAND = '#c8102e', BAND_EDGE = '#7a0a1c';

/**
 * Christmas tree topper: red band over the crown down to the head sides, topped by a small fir tip
 * with a large gold star. The star's shine faces lie on the facing side (+x on side 0, −x on side 1 via
 * `PartFrame.facing`), plus two sparkles. The eyes stay clear.
 */
export const treestar: SkinPart = {
  id: 'treestar',
  anchor: 'head-top', swatch: FILL, swing: STRENGTH,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.4);
    // Fir tip: three branch layers
    for (const [w, top, bottom] of [[9, -8, 4], [7, -12, -1], [5, -16, -6]] as const) {
      ctx.beginPath(); ctx.moveTo(-w, bottom); ctx.lineTo(0, top); ctx.lineTo(w, bottom); ctx.quadraticCurveTo(0, bottom - 2, -w, bottom); ctx.closePath();
      fillStroke(ctx, PINE, PINE_EDGE);
    }
    // Band over the crown
    ctx.lineWidth = 4.4; ctx.strokeStyle = BAND_EDGE;
    ctx.beginPath(); ctx.moveTo(-19, 11); ctx.bezierCurveTo(-18, -3, 16, -4, 20, 9); ctx.stroke();
    ctx.lineWidth = 2.6; ctx.strokeStyle = BAND;
    ctx.beginPath(); ctx.moveTo(-19, 11); ctx.bezierCurveTo(-18, -3, 16, -4, 20, 9); ctx.stroke();
    // Star
    const cx = 0, cy = -26, R = 13, r = 5.6, pts: [number, number][] = [];
    for (let k = 0; k < 10; k++) {
      const a = -Math.PI / 2 + (k * Math.PI) / 5, d = k % 2 ? r : R;
      pts.push([cx + Math.cos(a) * d, cy + Math.sin(a) * d]);
    }
    // the star with its shine rides on the fir tip and nods around its root
    swingPath(ctx, f, [0, -14], [cx, cy], STRENGTH, f.facing as 1 | -1).rigid(cx, cy, () => {
      ctx.lineWidth = 1.5;
      ctx.beginPath(); pts.forEach(([x, y], k) => (k === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y))); ctx.closePath();
      fillStroke(ctx, fill, edge);
      // Shine facets on the facing side: per point the triangle centre–tip–next notch
      ctx.fillStyle = SHINE;
      ctx.beginPath();
      for (const k of [0, 2]) {
        ctx.moveTo(cx, cy); ctx.lineTo(pts[k]![0], pts[k]![1]); ctx.lineTo(pts[k + 1]![0], pts[k + 1]![1]); ctx.closePath();
      }
      ctx.fill();
    });
    // Sparkles
    ctx.strokeStyle = SHINE; ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (const [x, y, s] of [[17, -34, 3], [-15, -16, 2.4]] as const) { ctx.moveTo(x - s, y); ctx.lineTo(x + s, y); ctx.moveTo(x, y - s); ctx.lineTo(x, y + s); }
    ctx.stroke();
    ctx.restore();
  },
};
