import { tintFill } from '../../gold';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

/** A short stiff pin: the propeller only tilts a little. */
const STRENGTH = 0.5;
const FILL = '#e8443a', EDGE = '#8a1c16', STRIPE = '#ffd21f', STRIPE_EDGE = '#a3830a';
const BLADE_A = '#2f8cff', BLADE_B = '#22b45a', BLADE_EDGE = '#143f85', HUB = '#dce3ec', HUB_EDGE = '#667587';

/**
 * Propeller cap in three-quarter view: round cap of panels; the yellow centre panel runs over the forehead towards the
 * facing side (+x on side 0, −x on side 1 via `PartFrame.facing`); at the back the cap reaches lower on the head side.
 * Propeller on a pin on top. The eyes stay clear.
 */
export const propellercap: SkinPart = {
  id: 'propellercap',
  anchor: 'head-top', swatch: FILL, swing: STRENGTH,
  draw(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.8);
    const fill = tintFill(ctx, f.tint, FILL, [-23, -13, 23, 12]);
    // Cap: lower at the back than the front
    const dome = (): void => {
      ctx.beginPath(); ctx.moveTo(-22, 11); ctx.bezierCurveTo(-24, -8, -11, -13, 1, -13); ctx.bezierCurveTo(13, -13, 23, -8, 22, 7);
      ctx.quadraticCurveTo(0, 5, -22, 11); ctx.closePath();
    };
    dome(); fillStroke(ctx, fill, edge);
    // Centre panel: from the crown forward over the forehead
    ctx.save(); dome(); ctx.clip();
    ctx.fillStyle = STRIPE;
    ctx.beginPath(); ctx.moveTo(-2.5, -14); ctx.quadraticCurveTo(1, -2, 1.5, 8); ctx.lineTo(10.5, 8); ctx.quadraticCurveTo(8, -2, 3.5, -14); ctx.closePath(); ctx.fill();
    ctx.restore();
    // Seams
    ctx.strokeStyle = edge; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-2.5, -13); ctx.quadraticCurveTo(1, -2, 1.5, 6.5); ctx.moveTo(3.5, -13); ctx.quadraticCurveTo(8, -2, 10.5, 5.5); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-1, -13); ctx.quadraticCurveTo(-14, -8, -14, 8.5); ctx.moveTo(4, -13); ctx.quadraticCurveTo(17, -9, 18, 6); ctx.stroke();
    ctx.lineWidth = 1.8; dome(); ctx.stroke();
    // pin and propeller tilt together around the pin's foot on the crown
    swingPath(ctx, f, [1, -12], [1, -22], STRENGTH, f.facing as 1 | -1).rigid(1, -22, () => {
      // Pin
      ctx.fillStyle = STRIPE; ctx.strokeStyle = STRIPE_EDGE; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.rect(-0.3, -21, 2.6, 9); ctx.fill(); ctx.stroke();
      // Propeller blades
      ctx.strokeStyle = BLADE_EDGE; ctx.lineWidth = 1.2;
      ctx.fillStyle = BLADE_A; ctx.beginPath(); ctx.ellipse(-8, -22, 9, 2.6, -0.08, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = BLADE_B; ctx.beginPath(); ctx.ellipse(10, -22, 9, 2.6, 0.08, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      // Hub
      ctx.fillStyle = HUB; ctx.strokeStyle = HUB_EDGE;
      ctx.beginPath(); ctx.arc(1, -22, 2.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    });
    ctx.restore();
  },
};
