import { tintFill } from '../../gold';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#f7a8c8', EDGE = '#a8446e', DOT = '#ffffff';

/** Saumlinie vorne → hinten (quadratische Kurve): Start, Kontrollpunkt, Ende. */
const HEM = [[23, 4], [0, 1], [-24, 8]] as const;
const SCALLOPS = 8;

/** Punkt auf der Saumlinie bei t ∈ [0, 1]. */
function hem(t: number): [number, number] {
  const [a, b, c] = HEM, u = 1 - t;
  return [u * u * a[0] + 2 * u * t * b[0] + t * t * c[0], u * u * a[1] + 2 * u * t * b[1] + t * t * c[1]];
}

/**
 * Duschhaube in Dreiviertelansicht: eine bauschige Plastikhaube mit Punkten liegt auf dem Scheitel, die Wölbung
 * reicht hinten weiter aus; der gekräuselte Gummisaum liegt vorne über der Stirn und an den Seiten tief am Kopf
 * (+x vorne auf Seite 0, −x auf Seite 1 über `PartFrame.facing`). Die Augen bleiben frei.
 */
export const showercap: SkinPart = {
  id: 'showercap',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.6);
    const fill = tintFill(ctx, f.tint, FILL, [-29, -21, 26, 14]);
    // Haube: bauschige Kuppel, hinten weiter
    ctx.beginPath(); ctx.moveTo(HEM[2][0], HEM[2][1]);
    ctx.bezierCurveTo(-31, -8, -16, -21, 0, -21);
    ctx.bezierCurveTo(15, -21, 27, -11, HEM[0][0], HEM[0][1]);
    ctx.quadraticCurveTo(HEM[1][0], HEM[1][1], HEM[2][0], HEM[2][1]); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Punkte
    ctx.fillStyle = DOT;
    for (const [x, y, r] of [[-16, -6, 2], [-5, -14, 2], [7, -9, 2], [16, -2, 1.6], [-10, 1, 1.6], [-21, 2, 1.4], [3, -3, 1.6]] as const) {
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    // Glanz hinten oben
    ctx.strokeStyle = DOT; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-22, -6); ctx.quadraticCurveTo(-18, -15, -9, -18); ctx.stroke();
    // Gekräuselter Saum: Band entlang der Saumlinie, unten gewellt
    ctx.beginPath();
    let [px, py] = hem(0);
    ctx.moveTo(px, py - 1.5);
    ctx.lineTo(px, py + 2.5);
    for (let i = 1; i <= SCALLOPS; i++) {
      const [mx, my] = hem((i - 0.5) / SCALLOPS), [nx, ny] = hem(i / SCALLOPS);
      ctx.quadraticCurveTo(mx, my + 6, nx, ny + 2.5);
      [px, py] = [nx, ny];
    }
    ctx.lineTo(px, py - 1.5);
    ctx.quadraticCurveTo(HEM[1][0], HEM[1][1] - 1.5, HEM[0][0], HEM[0][1] - 1.5); ctx.closePath();
    ctx.lineWidth = 1.4;
    fillStroke(ctx, fill, edge);
    ctx.restore();
  },
};
