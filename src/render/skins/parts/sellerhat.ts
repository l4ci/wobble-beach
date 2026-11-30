import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#fbfaf6', STRIPE = '#ff8fb8', EDGE = '#b04a78';

/** Umriss der Papiermütze: flaches Schiffchen mit Knick in der Mitte, vorne etwas tiefer als hinten. */
function crown(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath(); ctx.moveTo(-23, 8); ctx.lineTo(-20, -9);
  ctx.quadraticCurveTo(-11, -19, -2, -12); ctx.quadraticCurveTo(8, -20, 19, -10);
  ctx.lineTo(22, 6); ctx.quadraticCurveTo(0, 2, -23, 8); ctx.closePath();
}

/**
 * Papiermütze des Eisverkäufers: gefaltetes Schiffchen aus weißem Papier mit rosa Längsstreifen und rosa Umschlag
 * am Rand. Sie sitzt flach auf dem Kopf, die Blickseite (+x auf Seite 0, −x auf Seite 1 über `PartFrame.facing`)
 * etwas tiefer; die Augen bleiben frei.
 */
export const sellerhat: SkinPart = {
  id: 'sellerhat',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.6);
    crown(ctx); ctx.fillStyle = fill; ctx.fill();
    // Streifen innerhalb des Umrisses
    ctx.save(); crown(ctx); ctx.clip();
    ctx.fillStyle = STRIPE;
    for (let x = -21; x < 22; x += 7) ctx.fillRect(x, -22, 3, 32);
    ctx.restore();
    crown(ctx); ctx.strokeStyle = edge; ctx.stroke();
    // Umschlag am unteren Rand
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-23, 8); ctx.lineTo(-22.3, 2.5); ctx.quadraticCurveTo(0, -3.5, 21.3, 0.5);
    ctx.lineTo(22, 6); ctx.quadraticCurveTo(0, 2, -23, 8); ctx.closePath();
    fillStroke(ctx, STRIPE, edge);
    // Falzkante vom Knick nach unten
    ctx.lineWidth = 1.1; ctx.beginPath(); ctx.moveTo(-2, -12); ctx.lineTo(-1, -1.5); ctx.stroke();
    ctx.restore();
  },
};
