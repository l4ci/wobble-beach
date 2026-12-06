import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#a8743f', EDGE = '#4f3010', BAND = '#4a2c14', BAND_EDGE = '#20120a';

/**
 * Cowboy hat in three-quarter view: crown with a dented middle, hat band, wide brim with upturned sides.
 * The crown pinches sit at the front (+x on side 0, −x on side 1 via `PartFrame.facing`), the rear brim is
 * turned up more, the front one flatter. The crown sits on the head; the eyes stay clear.
 */
export const cowboyhat: SkinPart = {
  id: 'cowboyhat',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 2);
    // crown with a dent on top, pinched toward the front
    ctx.beginPath(); ctx.moveTo(-18, 7); ctx.bezierCurveTo(-21, -9, -18, -21, -9, -22); ctx.quadraticCurveTo(-2, -22, 3, -17);
    ctx.quadraticCurveTo(7, -22, 10, -21); ctx.bezierCurveTo(16, -20, 18, -9, 15, 5); ctx.quadraticCurveTo(-1, 9, -18, 7); ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(3, -16); ctx.quadraticCurveTo(4, -9, 3, -3); ctx.moveTo(-9, -21); ctx.quadraticCurveTo(-6, -17, -4, -13); ctx.stroke();
    // hat band
    ctx.beginPath(); ctx.moveTo(-18.7, 0); ctx.quadraticCurveTo(-1, 3, 15.8, -1); ctx.lineTo(15, 5); ctx.quadraticCurveTo(-1, 9, -18, 7); ctx.closePath();
    fillStroke(ctx, BAND, BAND_EDGE);
    // brim: strongly turned up at the back, flatter and shorter at the front
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-38, -7); ctx.quadraticCurveTo(-35, 9, -18, 12); ctx.quadraticCurveTo(0, 14, 17, 9); ctx.quadraticCurveTo(30, 5, 35, -4);
    ctx.quadraticCurveTo(28, 2, 15, 4); ctx.quadraticCurveTo(-1, 9, -18, 6); ctx.quadraticCurveTo(-31, 3, -38, -7); ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.restore();
  },
};
