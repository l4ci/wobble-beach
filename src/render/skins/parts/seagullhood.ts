import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#f7f7f4', EDGE = '#6a6e76', BEAK = '#f5c21b', BEAK_EDGE = '#a37a06', SPOT = '#e0412f', EYE = '#1f1d22', SHINE = '#ffffff';

/**
 * Seagull hood in three-quarter view (#1733): white hood tight on the crown and head sides, lower at the back; above the forehead the yellow beak with a red spot sticks forward like a visor, with the
 * black seagull eye above it (+x on side 0, −x on side 1 via `PartFrame.facing`). The face stays clear.
 */
export const seagullhood: SkinPart = {
  id: 'seagullhood',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    beginHat(ctx, f, true, 1.8);
    // Hood: dome tight on the head, low at the back, face opening above the forehead at the front
    ctx.beginPath(); ctx.moveTo(-24, 18);
    ctx.bezierCurveTo(-28, -2, -12, -9, 3, -9);
    ctx.bezierCurveTo(18, -9, 27, 0, 26, 12);
    ctx.quadraticCurveTo(10, 7, -6, 12);
    ctx.quadraticCurveTo(-14, 18, -24, 18); ctx.closePath();
    fillStroke(ctx, FILL, EDGE);
    // Hem of the face opening
    ctx.strokeStyle = EDGE; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(24.5, 8.5); ctx.quadraticCurveTo(10, 4, -4, 9); ctx.stroke();
    // Beak: strong upper beak with a hooked tip, shorter lower beak with a red spot
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(16, -5);
    ctx.quadraticCurveTo(30, -6, 40, 1);
    ctx.quadraticCurveTo(43, 4, 40, 6.5);
    ctx.quadraticCurveTo(39, 4, 36, 4);
    ctx.lineTo(18, 4.5); ctx.closePath();
    fillStroke(ctx, BEAK, BEAK_EDGE);
    ctx.beginPath(); ctx.moveTo(18, 4.5);
    ctx.lineTo(35, 4.5);
    ctx.quadraticCurveTo(31, 10, 20, 9); ctx.closePath();
    fillStroke(ctx, BEAK, BEAK_EDGE);
    ctx.fillStyle = SPOT;
    ctx.beginPath(); ctx.ellipse(30, 6.4, 2.4, 1.6, 0, 0, Math.PI * 2); ctx.fill();
    // Seagull eye above the beak base, with a white ring
    ctx.beginPath(); ctx.arc(11, -4, 4, 0, Math.PI * 2);
    fillStroke(ctx, SHINE, EDGE);
    ctx.fillStyle = EYE;
    ctx.beginPath(); ctx.arc(12, -4, 2.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = SHINE;
    ctx.beginPath(); ctx.arc(12.8, -4.8, 0.8, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  },
};
