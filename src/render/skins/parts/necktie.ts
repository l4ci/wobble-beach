import { applyBodyTransform } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { fillStroke } from './hat';

const TILT = 0.14;
/** Swing strength of the blade: stiff silk, so low. */
const STRENGTH = 0.6;
const FILL = '#2f4a8a', EDGE = '#16264f', STRIPE = '#e8e2d2', COLLAR = '#ffffff', COLLAR_EDGE = '#9aa3ad';

/** Necktie at the neck: white collar points, knot and a long blade down to the belly (#2806) with diagonal stripes, offset 5 units to the facing side; knot and blade tilt by TILT about the knot top so the tip swings back toward the middle (#2320), the collar stays level and below the mouth. */
export const necktie: SkinPart = {
  id: 'necktie',
  anchor: 'neck', swatch: FILL, swing: STRENGTH,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f); ctx.translate(f.facing * 5, 1.6);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 1.2;
    // Collar points
    for (const s of [1, -1]) {
      ctx.beginPath(); ctx.moveTo(0, -0.4); ctx.lineTo(s * 10, 0.2); ctx.lineTo(s * 6, 6.4); ctx.closePath();
      fillStroke(ctx, COLLAR, COLLAR_EDGE);
    }
    ctx.rotate(f.facing * TILT);
    // Blade, bent below the knot with the movement (#2302); the stripes ride on it
    const p = swingPath(ctx, f, [0, 4], [0, 22], STRENGTH, 1);
    ctx.beginPath(); p.moveTo(-2.2, 4); p.lineTo(2.2, 4); p.lineTo(5.6, 23); p.lineTo(0, 29.5); p.lineTo(-5.6, 23); ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.save(); ctx.clip();
    ctx.beginPath();
    for (const y of [11, 17.5, 24]) { p.moveTo(-7, y + 2.4); p.lineTo(7, y - 2.4); }
    ctx.strokeStyle = STRIPE; ctx.lineWidth = 1.8; ctx.stroke();
    ctx.restore();
    // Knot
    ctx.beginPath(); ctx.moveTo(-3.8, -0.4); ctx.lineTo(3.8, -0.4); ctx.lineTo(2.4, 5); ctx.lineTo(-2.4, 5); ctx.closePath();
    ctx.lineWidth = 1.2; fillStroke(ctx, fill, edge);
    ctx.restore();
  },
};
