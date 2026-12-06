import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#2e9e48', EDGE = '#14522a', BAND = '#24211f', BAND_EDGE = '#0b0a09', BUCKLE = '#f2c53d', BUCKLE_EDGE = '#8a6512';

/**
 * St. Patrick's Day leprechaun hat: green crown narrowing toward the top, black band with a golden
 * buckle at the front (+x on side 0, −x on side 1 via `PartFrame.facing`), wide brim. The brim lies
 * on the head; the eyes stay clear.
 */
export const leprechaunhat: SkinPart = {
  id: 'leprechaunhat',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true);
    // crown, narrower toward the top
    ctx.beginPath(); ctx.moveTo(-16, 7); ctx.lineTo(-12, -24); ctx.quadraticCurveTo(0, -28, 12, -24); ctx.lineTo(15, 6);
    ctx.quadraticCurveTo(-1, 9, -16, 7); ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.lineWidth = 1.6; ctx.beginPath(); ctx.ellipse(0, -24.5, 12, 2.6, 0, 0, Math.PI * 2); fillStroke(ctx, fill, edge);
    // black band
    ctx.beginPath(); ctx.moveTo(-15.2, -1); ctx.quadraticCurveTo(-1, 2, 14.2, -2); ctx.lineTo(15, 6); ctx.quadraticCurveTo(-1, 9, -16, 7); ctx.closePath();
    fillStroke(ctx, BAND, BAND_EDGE);
    // golden buckle at the front
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.roundRect(3, -2.5, 9.5, 9, 1.2); fillStroke(ctx, BUCKLE, BUCKLE_EDGE);
    ctx.beginPath(); ctx.roundRect(5.6, 0, 4.3, 4, 0.6); fillStroke(ctx, BAND, BUCKLE_EDGE);
    // shamrock on the band at the back
    ctx.fillStyle = '#7ed957'; ctx.strokeStyle = '#2b6b1c'; ctx.lineWidth = 1;
    for (const [x, y] of [[-10, -1.5], [-12.8, 1.8], [-7.2, 1.8]] as const) { ctx.beginPath(); ctx.arc(x, y, 2.3, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
    // brim: lower and wider at the back, curving up slightly just above the eyes at the front
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-29, 7); ctx.quadraticCurveTo(-26, 15, -13, 14); ctx.quadraticCurveTo(3, 13, 14, 10); ctx.quadraticCurveTo(24, 8, 27, 3);
    ctx.quadraticCurveTo(22, 7, 15, 6); ctx.quadraticCurveTo(-1, 10, -16, 7); ctx.quadraticCurveTo(-23, 8, -29, 7); ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.restore();
  },
};
