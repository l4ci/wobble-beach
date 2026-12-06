import { tintFill } from '../../gold';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#7f909f', EDGE = '#34404b', JAW = '#f2f5f7', TOOTH = '#ffffff', TOOTH_EDGE = '#9aa6b0', EYE = '#1d1a20';

/** Teeth along the upper jaw: tip x from front to back; they point down a short way, above the forehead. */
const TEETH = [21, 16, 11, 6, 1] as const;

/**
 * Shark hood in three-quarter view: grey dome with a snout sticking out over the forehead at the front (+x on side 0, −x on
 * side 1 via `PartFrame.facing`). Below the snout a light upper jaw with short white teeth, above it a
 * small shark eye. The face looks out of the mouth; teeth and jaw end above the eyes.
 */
export const sharkhood: SkinPart = {
  id: 'sharkhood',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.8);
    const fill = tintFill(ctx, f.tint, FILL, [-27, -20, 32, 19]);
    // Dome: low on the head at the back, snout above the forehead at the front
    ctx.beginPath(); ctx.moveTo(-24, 18);
    ctx.bezierCurveTo(-29, -4, -12, -12, 6, -11);
    ctx.bezierCurveTo(22, -10, 31, -2, 31, 5);
    ctx.quadraticCurveTo(30, 9, 25, 9);
    ctx.quadraticCurveTo(10, 6, -6, 11);
    ctx.quadraticCurveTo(-14, 18, -24, 18); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Light upper jaw below the snout
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(29, 6.5); ctx.quadraticCurveTo(12, 2, -5, 8.5); ctx.lineTo(-4, 10.5);
    ctx.quadraticCurveTo(10, 6, 26, 9.5); ctx.closePath();
    fillStroke(ctx, JAW, edge);
    // Teeth: short triangles at the jaw edge
    ctx.lineWidth = 0.8;
    for (const x of TEETH) {
      const y = 6.6 + (24 - x) * 0.1;
      ctx.beginPath(); ctx.moveTo(x - 2.2, y); ctx.lineTo(x, y + 3.4); ctx.lineTo(x + 2.2, y); ctx.closePath();
      fillStroke(ctx, TOOTH, TOOTH_EDGE);
    }
    // Shark eye and gills
    ctx.fillStyle = EYE;
    ctx.beginPath(); ctx.ellipse(17, -1, 2.4, 2.1, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = TOOTH; ctx.beginPath(); ctx.arc(17.8, -1.8, 0.7, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = edge; ctx.lineWidth = 1.1;
    for (const x of [-9, -14, -19]) { ctx.beginPath(); ctx.moveTo(x + 2, 0); ctx.quadraticCurveTo(x - 1, 5, x + 1, 10); ctx.stroke(); }
    ctx.restore();
  },
};
