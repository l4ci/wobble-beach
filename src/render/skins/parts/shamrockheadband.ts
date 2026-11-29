import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#5cc94a', EDGE = '#1f6b22', BAND = '#2e9e48', BAND_EDGE = '#14522a';

/** Kleeblatt um (x, y) mit Blattlänge s, leicht um `tilt` gedreht; drei herzförmige Blätter zeigen nach außen. */
function shamrock(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, tilt: number, fill: string, edge: string): void {
  ctx.save(); ctx.translate(x, y); ctx.rotate(tilt);
  for (const a of [0, 2 * Math.PI / 3, -2 * Math.PI / 3]) {
    ctx.save(); ctx.rotate(a);
    // Herzblatt: Spitze zur Mitte, Bögen außen
    ctx.beginPath(); ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-s * 0.95, -s * 0.35, -s * 0.95, -s * 1.25, 0, -s * 0.85);
    ctx.bezierCurveTo(s * 0.95, -s * 1.25, s * 0.95, -s * 0.35, 0, 0);
    ctx.closePath(); fillStroke(ctx, fill, edge);
    ctx.restore();
  }
  ctx.restore();
}

/**
 * Kleeblatt-Haarreif zum St. Patrick's Day: grüner Reif, vorne ein großes aufrechtes Kleeblatt, dahinter ein kleines
 * (+x vorne auf Seite 0, −x auf Seite 1 über `PartFrame.facing`). Der Reif liegt auf dem Scheitel; die Augen bleiben frei.
 */
export const shamrockheadband: SkinPart = {
  id: 'shamrockheadband',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 2);
    // Stiele
    ctx.strokeStyle = EDGE; ctx.lineWidth = 2.2; ctx.beginPath();
    ctx.moveTo(-10, 3); ctx.quadraticCurveTo(-12, -4, -11, -11);
    ctx.moveTo(9, 3); ctx.quadraticCurveTo(10, -9, 14, -19);
    ctx.stroke();
    // Kleeblätter: hinten klein, vorne groß und nach vorne geneigt
    ctx.lineWidth = 1.3;
    shamrock(ctx, -11, -14, 7, -0.15, fill, edge);
    shamrock(ctx, 14.5, -22, 10, 0.25, fill, edge);
    // Reif
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.roundRect(-23, 2, 46, 7, 3); fillStroke(ctx, BAND, BAND_EDGE);
    ctx.restore();
  },
};
