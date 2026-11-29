import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#f28a1e', EDGE = '#9c4a0c', RIB = '#c9650f', STEM = '#6f8a2a', STEM_EDGE = '#3e5216';
const GLOW = '#ffd23b', CARVE_EDGE = '#7a3606';

/**
 * Kürbishut zu Halloween: ein runder, gerippter Kürbis sitzt wie eine Mütze auf dem Kopf, die Unterkante folgt an den
 * Seiten der Kopfform. Vorne (+x auf Seite 0, −x auf Seite 1 über `PartFrame.facing`) ein kleines geschnitztes
 * Kürbisgesicht, oben Stiel und Ranke. Das Gesicht des Wobbels bleibt frei.
 */
export const pumpkinhead: SkinPart = {
  id: 'pumpkinhead',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    beginHat(ctx, f, true, 1.6);
    // Kürbis
    ctx.beginPath(); ctx.moveTo(-24, 9);
    ctx.bezierCurveTo(-31, -6, -21, -23, 0, -23); ctx.bezierCurveTo(21, -23, 31, -6, 24, 9);
    ctx.quadraticCurveTo(0, 4, -24, 9); ctx.closePath();
    fillStroke(ctx, FILL, EDGE);
    // Rippen, zur Blickseite verdichtet
    ctx.strokeStyle = RIB; ctx.lineWidth = 1.3;
    ctx.beginPath();
    for (const [top, bottom, bulge] of [[-14, -16, -5], [-3, -2, -2], [9, 12, 3], [17, 20, 3]] as const) {
      ctx.moveTo(top, -21); ctx.quadraticCurveTo(top + bulge, -8, bottom, 6);
    }
    ctx.stroke();
    // Geschnitztes Gesicht vorne
    ctx.lineWidth = 0.9;
    for (const x of [6, 15]) {
      ctx.beginPath(); ctx.moveTo(x - 3, -9); ctx.lineTo(x + 3, -9); ctx.lineTo(x, -14); ctx.closePath();
      fillStroke(ctx, GLOW, CARVE_EDGE);
    }
    ctx.beginPath(); ctx.moveTo(3, -4);
    for (const [x, y] of [[6, -3], [8, -5], [10.5, -3], [13, -5], [15, -3], [19, -4]] as const) ctx.lineTo(x, y);
    ctx.quadraticCurveTo(12, 3, 3, -4); ctx.closePath();
    fillStroke(ctx, GLOW, CARVE_EDGE);
    // Stiel und Ranke
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-3, -21); ctx.quadraticCurveTo(-4, -27, -1, -31); ctx.lineTo(3, -30);
    ctx.quadraticCurveTo(1, -26, 3, -21); ctx.closePath();
    fillStroke(ctx, STEM, STEM_EDGE);
    ctx.strokeStyle = STEM_EDGE; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(1, -25); ctx.bezierCurveTo(-6, -29, -11, -24, -8, -21); ctx.bezierCurveTo(-6, -19, -4, -22, -6, -23); ctx.stroke();
    ctx.restore();
  },
};
