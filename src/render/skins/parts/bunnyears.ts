import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#f4f1f4', EDGE = '#8f8792', INNER = '#f7a8c4', INNER_EDGE = '#c46b8c';
/** Long, fairly stiff ears: a bit below medium so the front one does not flop over the face. */
const STRENGTH = 0.8;
const BAND = '#f27aa6', BAND_EDGE = '#a83c66';

/**
 * Easter bunny ears: pink headband over the crown down to the sides of the head, with two long white ears with pink
 * insides. The front ear faces the view direction (+x on side 0, −x on side 1 via `PartFrame.facing`) and bends
 * slightly forward at the top; the rear one is a bit smaller. The eyes stay clear.
 */
export const bunnyears: SkinPart = {
  id: 'bunnyears',
  anchor: 'head-top', swatch: FILL, swing: STRENGTH,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.6);
    // ears on the band: [x, tilt, scale, bend]; rear one first, then the front one
    for (const [x, tilt, k, bend] of [[-7, -0.2, 0.86, 0], [8, 0.12, 1, 1]] as const) {
      ctx.save(); ctx.translate(x, 2); ctx.rotate(tilt); ctx.scale(k, k);
      ctx.lineWidth = 1.6 / k;
      // the ear bends from its base on the band (ear-local frame: rotation and scale keep the side)
      const p = swingPath(ctx, f, [0, -3], [0, -20], STRENGTH, f.facing as 1 | -1);
      // ear: narrow at the band, bulging in the middle, tip on top (front ear bends forward)
      ctx.beginPath(); p.moveTo(-5, 0);
      p.bezierCurveTo(-10, -14, -9, -30, -3 + bend * 2, -37 + bend * 2);
      p.quadraticCurveTo(2 + bend * 6, -40 + bend * 3, 5 + bend * 3, -31);
      p.bezierCurveTo(9, -20, 7, -8, 5, 0);
      p.quadraticCurveTo(0, 2, -5, 0); ctx.closePath();
      fillStroke(ctx, fill, edge);
      // inside
      ctx.lineWidth = 1 / k;
      ctx.beginPath(); p.moveTo(-2, -3);
      p.bezierCurveTo(-5, -14, -5, -26, -1 + bend, -32 + bend);
      p.quadraticCurveTo(2 + bend * 3, -32 + bend * 2, 3 + bend, -26);
      p.bezierCurveTo(5, -16, 4, -8, 2, -3);
      p.quadraticCurveTo(0, -2, -2, -3); ctx.closePath();
      fillStroke(ctx, INNER, INNER_EDGE);
      ctx.restore();
    }
    // headband over the crown, low on the head at the sides
    ctx.lineWidth = 4.4; ctx.strokeStyle = BAND_EDGE;
    ctx.beginPath(); ctx.moveTo(-19, 11); ctx.bezierCurveTo(-18, -3, 16, -4, 20, 9); ctx.stroke();
    ctx.lineWidth = 2.6; ctx.strokeStyle = BAND;
    ctx.beginPath(); ctx.moveTo(-19, 11); ctx.bezierCurveTo(-18, -3, 16, -4, 20, 9); ctx.stroke();
    ctx.restore();
  },
};
