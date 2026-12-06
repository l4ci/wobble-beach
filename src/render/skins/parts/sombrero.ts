import { tintFill } from '../../gold';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#e6c27a', EDGE = '#8a6528', TRIM = '#d6423a', TRIM_EDGE = '#7a1d18', ACCENT = '#2e9e5a';

/**
 * Sombrero in three-quarter view: tall round crown with a zigzag band, very wide brim with a zigzag trim. The rear brim
 * curves up more and reaches lower, the front one is flatter and shorter (+x on side 0, −x on side 1 via
 * `PartFrame.facing`). The crown sits on the head; the eyes stay clear.
 */
export const sombrero: SkinPart = {
  id: 'sombrero',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 2);
    const fill = tintFill(ctx, f.tint, FILL, [-47, -33, 44, 14]);
    // Crown, offset slightly to the back
    ctx.beginPath(); ctx.moveTo(-18, 8); ctx.bezierCurveTo(-20, -15, -14, -32, -2, -32); ctx.bezierCurveTo(10, -32, 16, -15, 14, 5); ctx.quadraticCurveTo(-1, 10, -18, 8); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Zigzag band on the crown; zigzags tighter towards the facing side
    ctx.fillStyle = TRIM; ctx.strokeStyle = TRIM_EDGE; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-19, -4); ctx.quadraticCurveTo(-2, -1, 15, -4); ctx.lineTo(14.6, 2); ctx.quadraticCurveTo(-2, 5.5, -18.6, 3); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = ACCENT;
    ctx.beginPath();
    for (const [x, w] of [[-13, 2.2], [-5.5, 2.6], [2, 2.6], [9, 2.2]] as const) { ctx.moveTo(x - w, 3); ctx.lineTo(x, -1.5); ctx.lineTo(x + w, 3); ctx.closePath(); }
    ctx.fill();
    // Brim: curved up strongly and lower at the back, flatter and shorter at the front
    ctx.strokeStyle = edge; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-47, -7); ctx.quadraticCurveTo(-44, 10, -20, 13); ctx.quadraticCurveTo(-2, 13, 18, 8); ctx.quadraticCurveTo(36, 4, 43, -4);
    ctx.quadraticCurveTo(34, 2, 15, 4); ctx.quadraticCurveTo(-1, 9, -19, 7); ctx.quadraticCurveTo(-38, 4, -47, -7); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Trim on the brim
    ctx.strokeStyle = TRIM; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(-43, -2); ctx.quadraticCurveTo(-38, 9, -20, 10.5); ctx.quadraticCurveTo(-1, 10.5, 18, 6); ctx.quadraticCurveTo(33, 2.5, 39, -2); ctx.stroke();
    ctx.restore();
  },
};
