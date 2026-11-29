import { tintFill } from '../../gold';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#e8443a', EDGE = '#8a1c16', STRIPE = '#ffd21f', STRIPE_EDGE = '#a3830a';
const BLADE_A = '#2f8cff', BLADE_B = '#22b45a', BLADE_EDGE = '#143f85', HUB = '#dce3ec', HUB_EDGE = '#667587';

/**
 * Propellermütze in Dreiviertelansicht: runde Kappe aus Bahnen, die gelbe Mittelbahn läuft zur Blickseite hin über die
 * Stirn (+x auf Seite 0, −x auf Seite 1 über `PartFrame.facing`); hinten reicht die Kappe tiefer an der Kopfseite.
 * Propeller auf einem Stift obenauf. Die Augen bleiben frei.
 */
export const propellercap: SkinPart = {
  id: 'propellercap',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.8);
    const fill = tintFill(ctx, f.tint, FILL, [-23, -13, 23, 12]);
    // Kappe: hinten tiefer als vorne
    const dome = (): void => {
      ctx.beginPath(); ctx.moveTo(-22, 11); ctx.bezierCurveTo(-24, -8, -11, -13, 1, -13); ctx.bezierCurveTo(13, -13, 23, -8, 22, 7);
      ctx.quadraticCurveTo(0, 5, -22, 11); ctx.closePath();
    };
    dome(); fillStroke(ctx, fill, edge);
    // Mittelbahn: vom Scheitel nach vorne über die Stirn
    ctx.save(); dome(); ctx.clip();
    ctx.fillStyle = STRIPE;
    ctx.beginPath(); ctx.moveTo(-2.5, -14); ctx.quadraticCurveTo(1, -2, 1.5, 8); ctx.lineTo(10.5, 8); ctx.quadraticCurveTo(8, -2, 3.5, -14); ctx.closePath(); ctx.fill();
    ctx.restore();
    // Nähte
    ctx.strokeStyle = edge; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-2.5, -13); ctx.quadraticCurveTo(1, -2, 1.5, 6.5); ctx.moveTo(3.5, -13); ctx.quadraticCurveTo(8, -2, 10.5, 5.5); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-1, -13); ctx.quadraticCurveTo(-14, -8, -14, 8.5); ctx.moveTo(4, -13); ctx.quadraticCurveTo(17, -9, 18, 6); ctx.stroke();
    ctx.lineWidth = 1.8; dome(); ctx.stroke();
    // Stift
    ctx.fillStyle = STRIPE; ctx.strokeStyle = STRIPE_EDGE; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.rect(-0.3, -21, 2.6, 9); ctx.fill(); ctx.stroke();
    // Propellerblätter
    ctx.strokeStyle = BLADE_EDGE; ctx.lineWidth = 1.2;
    ctx.fillStyle = BLADE_A; ctx.beginPath(); ctx.ellipse(-8, -22, 9, 2.6, -0.08, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = BLADE_B; ctx.beginPath(); ctx.ellipse(10, -22, 9, 2.6, 0.08, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    // Nabe
    ctx.fillStyle = HUB; ctx.strokeStyle = HUB_EDGE;
    ctx.beginPath(); ctx.arc(1, -22, 2.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.restore();
  },
};
