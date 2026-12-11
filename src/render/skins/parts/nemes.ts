import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

/** Linen: the back panel sways; the crown, headband and the narrow front panel stay on the head. */
const STRENGTH = 0.9;
const FILL = '#2c4fa8', EDGE = '#13275e', GOLD = '#e8b730', GOLD_EDGE = '#7a5a10';

/**
 * Nemes: striped pharaoh headcloth with a gold headband and uraeus snake, in three-quarter view: headband and uraeus
 * sit at the front above the face (+x on side 0, −x on side 1 via `PartFrame.facing`); the wide side panel falls
 * at the back, with only a narrow one in front of the face. The face stays clear.
 */
export const nemes: SkinPart = {
  id: 'nemes',
  anchor: 'head-top', swatch: FILL, swing: STRENGTH,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.6);
    // The back panel swings on a diagonal hinge behind the headband's end (-6,10); its bottom edge rides rigid
    // with the inner corner and the outer edge pivots on the fixed corner (-24,-10). Everything in front stays fixed.
    const p = swingPath(ctx, f, [-16, 4], [-26, 14], STRENGTH, f.facing as 1 | -1);
    const cloth = (): void => {
      ctx.beginPath(); ctx.moveTo(2, -22); ctx.quadraticCurveTo(18, -22, 22, -11); ctx.lineTo(32, 17); ctx.lineTo(26, 17);
      ctx.quadraticCurveTo(25, 12, 23, 10); ctx.quadraticCurveTo(9, 6, -6, 10); p.quadraticCurveTo(-11, 12, -14, 17);
      p.rigid(-14, 17, () => ctx.lineTo(-36, 17)); ctx.lineTo(-24, -10); ctx.quadraticCurveTo(-19, -22, 2, -22); ctx.closePath();
    };
    // Cloth with gold stripes
    cloth(); ctx.fillStyle = fill; ctx.fill();
    ctx.save(); ctx.clip();
    ctx.fillStyle = GOLD;
    for (let y = -21; y < 19; y += 6) ctx.fillRect(-40, y, 80, 3);
    ctx.restore();
    cloth(); ctx.strokeStyle = edge; ctx.stroke();
    // Gold headband at the front
    ctx.beginPath(); ctx.moveTo(-7, 6.5); ctx.quadraticCurveTo(9, 2, 24, 6.5); ctx.lineTo(23, 10); ctx.quadraticCurveTo(9, 6, -6, 10); ctx.closePath();
    fillStroke(ctx, GOLD, GOLD_EDGE);
    // Uraeus above the face centre
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(8.5, 4.5); ctx.quadraticCurveTo(7.5, -3, 11, -6); ctx.quadraticCurveTo(14.5, -3, 13.5, 4.5); ctx.closePath();
    fillStroke(ctx, GOLD, GOLD_EDGE);
    ctx.restore();
  },
};
