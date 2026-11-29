import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#26262e', EDGE = '#0b0b10', BAND = '#b8323f', BAND_EDGE = '#5e1219';

/**
 * Zylinder: hoher Hut mit schmaler Krempe und rotem Band, in Dreiviertelansicht: die Bandschleife sitzt vorne
 * (+x auf Seite 0, −x auf Seite 1 über `PartFrame.facing`), hinten zeigt die Krempe mehr Unterseite und reicht tiefer.
 * Die Krempe liegt auf dem Kopf; die Augen bleiben frei.
 */
export const tophat: SkinPart = {
  id: 'tophat',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true);
    // Krone, nach oben leicht ausgestellt
    ctx.beginPath(); ctx.moveTo(-16, 7); ctx.lineTo(-18, -27); ctx.quadraticCurveTo(-1, -32, 16, -27); ctx.lineTo(14, 6);
    ctx.quadraticCurveTo(-1, 9, -16, 7); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Deckel
    ctx.lineWidth = 1.6; ctx.beginPath(); ctx.ellipse(-1, -27.5, 17, 3, 0, 0, Math.PI * 2); fillStroke(ctx, fill, edge);
    // Band mit Schleife vorne
    ctx.beginPath(); ctx.moveTo(-16.5, 0); ctx.quadraticCurveTo(-1, 3, 14.5, -1); ctx.lineTo(14, 6); ctx.quadraticCurveTo(-1, 9, -16, 7); ctx.closePath();
    fillStroke(ctx, BAND, BAND_EDGE);
    ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(9, 3); ctx.lineTo(4, -1); ctx.lineTo(4, 7); ctx.closePath(); fillStroke(ctx, BAND, BAND_EDGE);
    ctx.beginPath(); ctx.moveTo(9, 3); ctx.lineTo(14, -1.5); ctx.lineTo(14, 6.5); ctx.closePath(); fillStroke(ctx, BAND, BAND_EDGE);
    ctx.beginPath(); ctx.arc(9, 3, 1.8, 0, Math.PI * 2); fillStroke(ctx, BAND, BAND_EDGE);
    // Krempe: hinten tiefer und breiter, vorne knapp über den Augen leicht hochgebogen
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-28, 8); ctx.quadraticCurveTo(-25, 15, -13, 14); ctx.quadraticCurveTo(3, 13, 14, 10); ctx.quadraticCurveTo(23, 8, 26, 4);
    ctx.quadraticCurveTo(21, 7, 14, 6); ctx.quadraticCurveTo(-1, 10, -16, 7); ctx.quadraticCurveTo(-23, 8, -28, 8); ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.restore();
  },
};
