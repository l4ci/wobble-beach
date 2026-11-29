import { tintFill } from '../../gold';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#2a2630', EDGE = '#0d0b12', TASSEL = '#f4c64e', TASSEL_EDGE = '#8a6015';

/**
 * Doktorhut in Dreiviertelansicht: Kappe mit flachem, schräg gesehenem Brett, dessen vordere Ecke zur Blickseite zeigt
 * (+x auf Seite 0, −x auf Seite 1 über `PartFrame.facing`), Knopf in der Mitte und Quaste, die hinten herabhängt. Die
 * Kappe sitzt auf dem Kopf und reicht hinten tiefer an der Kopfseite; die Augen bleiben frei.
 */
export const gradcap: SkinPart = {
  id: 'gradcap',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.8);
    const fill = tintFill(ctx, f.tint, FILL, [-29, -20, 28, 12]);
    // Kappe
    ctx.beginPath(); ctx.moveTo(-21, 11); ctx.lineTo(-19, -8); ctx.quadraticCurveTo(1, -3, 19, -9); ctx.lineTo(20, 7);
    ctx.quadraticCurveTo(0, 5, -21, 11); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Brett (Raute in Aufsicht)
    const board = (): void => {
      ctx.beginPath(); ctx.moveTo(-29, -11); ctx.lineTo(-4, -19); ctx.lineTo(28, -13); ctx.lineTo(5, -5); ctx.closePath();
    };
    board(); fillStroke(ctx, fill, edge);
    // Brettkante
    ctx.beginPath(); ctx.moveTo(-29, -11); ctx.lineTo(-29, -9); ctx.lineTo(5, -3); ctx.lineTo(28, -11); ctx.lineTo(28, -13); ctx.lineTo(5, -5); ctx.closePath();
    fillStroke(ctx, edge, edge);
    // Quaste: Knopf → hintere Ecke → herab
    ctx.strokeStyle = TASSEL; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(0, -12); ctx.quadraticCurveTo(-15, -13, -27, -10); ctx.lineTo(-27, -1); ctx.stroke();
    ctx.fillStyle = TASSEL; ctx.strokeStyle = TASSEL_EDGE; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-28.5, -2); ctx.lineTo(-25.5, -2); ctx.lineTo(-24.5, 7); ctx.lineTo(-29.5, 7); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, -12, 2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.restore();
  },
};
