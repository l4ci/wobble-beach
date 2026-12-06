import { tintFill } from '../../gold';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#f4f1e8', EDGE = '#7d8794', TRIM = '#2fa36b', TRIM_EDGE = '#17603d';

/**
 * Tennis visor in three-quarter view: headband without a crown that runs lower around the head at the back; at the front (+x on side 0,
 * −x on side 1 via `PartFrame.facing`) a wide, slightly curved peak with edge piping above the eyes.
 * The crown stays clear, and so do the eyes.
 */
export const visor: SkinPart = {
  id: 'visor',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.8);
    const fill = tintFill(ctx, f.tint, FILL, [-24, 1, 68, 15]);
    // Headband: lower at the back, above the forehead at the front
    ctx.beginPath(); ctx.moveTo(-23, 9); ctx.quadraticCurveTo(0, 0, 24, 4); ctx.lineTo(24, 9.5); ctx.quadraticCurveTo(0, 6, -23, 15); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Peak
    ctx.beginPath(); ctx.moveTo(13, 4.5); ctx.quadraticCurveTo(32, 2, 44, 8.5); ctx.quadraticCurveTo(28, 11.5, 13, 10); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Piping at the peak edge
    ctx.strokeStyle = TRIM_EDGE; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(44, 8.5); ctx.quadraticCurveTo(28, 11.5, 14, 10); ctx.stroke();
    ctx.strokeStyle = TRIM; ctx.lineWidth = 1.2; ctx.stroke();
    // Velcro strap at the back
    ctx.fillStyle = edge;
    ctx.beginPath(); ctx.rect(-23.5, 9.5, 2.5, 5); ctx.fill();
    ctx.restore();
  },
};
