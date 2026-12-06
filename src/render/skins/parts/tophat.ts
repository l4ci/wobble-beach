import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#26262e', EDGE = '#0b0b10', BAND = '#b8323f', BAND_EDGE = '#5e1219';

/**
 * Top hat: tall hat with a narrow brim and red band, in three-quarter view: the band bow sits at the front
 * (+x on side 0, −x on side 1 via `PartFrame.facing`); at the back the brim shows more underside and reaches lower.
 * The brim rests on the head; the eyes stay clear.
 */
export const tophat: SkinPart = {
  id: 'tophat',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true);
    // Crown, flaring slightly upward
    ctx.beginPath(); ctx.moveTo(-16, 7); ctx.lineTo(-18, -27); ctx.quadraticCurveTo(-1, -32, 16, -27); ctx.lineTo(14, 6);
    ctx.quadraticCurveTo(-1, 9, -16, 7); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Top
    ctx.lineWidth = 1.6; ctx.beginPath(); ctx.ellipse(-1, -27.5, 17, 3, 0, 0, Math.PI * 2); fillStroke(ctx, fill, edge);
    // Band with a bow at the front
    ctx.beginPath(); ctx.moveTo(-16.5, 0); ctx.quadraticCurveTo(-1, 3, 14.5, -1); ctx.lineTo(14, 6); ctx.quadraticCurveTo(-1, 9, -16, 7); ctx.closePath();
    fillStroke(ctx, BAND, BAND_EDGE);
    ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(9, 3); ctx.lineTo(4, -1); ctx.lineTo(4, 7); ctx.closePath(); fillStroke(ctx, BAND, BAND_EDGE);
    ctx.beginPath(); ctx.moveTo(9, 3); ctx.lineTo(14, -1.5); ctx.lineTo(14, 6.5); ctx.closePath(); fillStroke(ctx, BAND, BAND_EDGE);
    ctx.beginPath(); ctx.arc(9, 3, 1.8, 0, Math.PI * 2); fillStroke(ctx, BAND, BAND_EDGE);
    // Brim: lower and wider at the back, curved up slightly just above the eyes at the front
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-28, 8); ctx.quadraticCurveTo(-25, 15, -13, 14); ctx.quadraticCurveTo(3, 13, 14, 10); ctx.quadraticCurveTo(23, 8, 26, 4);
    ctx.quadraticCurveTo(21, 7, 14, 6); ctx.quadraticCurveTo(-1, 10, -16, 7); ctx.quadraticCurveTo(-23, 8, -28, 8); ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.restore();
  },
};
