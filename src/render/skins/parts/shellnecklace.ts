import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const SHELL = '#f4ead2', SHELL_EDGE = '#9c8660', CORD = '#6b4423', SCALLOP = '#f2a47e', SCALLOP_EDGE = '#a4553a';

/** Puka-Muscheln entlang der Kordel: x, y, Drehung. */
const PUKAS: ReadonlyArray<readonly [number, number, number]> = [
  [-18, 1.3, -0.5], [-13, 3.5, -0.35], [-8, 5, -0.2], [8, 5, 0.2], [13, 3.5, 0.35], [18, 1.3, 0.5],
];

/**
 * Muschelkette (#1728): dünne braune Kordel auf flachem Bogen am Hals, aufgefädelte helle Puka-Muscheln und in der Mitte
 * eine größere Jakobsmuschel. Symmetrisch, kein `facing`.
 */
export const shellnecklace: SkinPart = {
  id: 'shellnecklace',
  anchor: 'neck', swatch: SHELL,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // Kordel
    ctx.strokeStyle = CORD; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-22, -1); ctx.quadraticCurveTo(0, 13, 22, -1); ctx.stroke();
    // Puka-Muscheln
    ctx.fillStyle = SHELL; ctx.strokeStyle = SHELL_EDGE; ctx.lineWidth = 0.9;
    for (const [x, y, r] of PUKAS) {
      ctx.beginPath(); ctx.ellipse(x, y, 2.6, 2, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    // Jakobsmuschel in der Mitte: Fächer mit Rippen und kleinem Schloss
    ctx.fillStyle = SCALLOP; ctx.strokeStyle = SCALLOP_EDGE; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-2, 5.5); ctx.lineTo(2, 5.5); ctx.lineTo(1.5, 7); ctx.lineTo(-1.5, 7); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, 6.5);
    ctx.lineTo(-5, 9.5); ctx.quadraticCurveTo(-5.5, 12.5, -3, 13); ctx.quadraticCurveTo(0, 14, 3, 13);
    ctx.quadraticCurveTo(5.5, 12.5, 5, 9.5); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.lineWidth = 0.7;
    ctx.beginPath(); ctx.moveTo(0, 7); ctx.lineTo(-2.6, 12.7); ctx.moveTo(0, 7); ctx.lineTo(0, 13.3); ctx.moveTo(0, 7); ctx.lineTo(2.6, 12.7); ctx.stroke();
    ctx.restore();
  },
};
