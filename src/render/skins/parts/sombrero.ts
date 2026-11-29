import { tintFill } from '../../gold';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#e6c27a', EDGE = '#8a6528', TRIM = '#d6423a', TRIM_EDGE = '#7a1d18', ACCENT = '#2e9e5a';

/**
 * Sombrero in Dreiviertelansicht: hohe runde Krone mit Zackenband, sehr breite Krempe mit Zackenborte. Die hintere Krempe
 * ist stärker aufgebogen und reicht tiefer, die vordere ist flacher und kürzer (+x auf Seite 0, −x auf Seite 1 über
 * `PartFrame.facing`). Die Krone sitzt auf dem Kopf; die Augen bleiben frei.
 */
export const sombrero: SkinPart = {
  id: 'sombrero',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 2);
    const fill = tintFill(ctx, f.tint, FILL, [-47, -33, 44, 14]);
    // Krone, leicht nach hinten versetzt
    ctx.beginPath(); ctx.moveTo(-18, 8); ctx.bezierCurveTo(-20, -15, -14, -32, -2, -32); ctx.bezierCurveTo(10, -32, 16, -15, 14, 5); ctx.quadraticCurveTo(-1, 10, -18, 8); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Zackenband an der Krone; Zacken zur Blickseite hin enger
    ctx.fillStyle = TRIM; ctx.strokeStyle = TRIM_EDGE; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-19, -4); ctx.quadraticCurveTo(-2, -1, 15, -4); ctx.lineTo(14.6, 2); ctx.quadraticCurveTo(-2, 5.5, -18.6, 3); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = ACCENT;
    ctx.beginPath();
    for (const [x, w] of [[-13, 2.2], [-5.5, 2.6], [2, 2.6], [9, 2.2]] as const) { ctx.moveTo(x - w, 3); ctx.lineTo(x, -1.5); ctx.lineTo(x + w, 3); ctx.closePath(); }
    ctx.fill();
    // Krempe: hinten stark aufgebogen und tiefer, vorne flacher und kürzer
    ctx.strokeStyle = edge; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-47, -7); ctx.quadraticCurveTo(-44, 10, -20, 13); ctx.quadraticCurveTo(-2, 13, 18, 8); ctx.quadraticCurveTo(36, 4, 43, -4);
    ctx.quadraticCurveTo(34, 2, 15, 4); ctx.quadraticCurveTo(-1, 9, -19, 7); ctx.quadraticCurveTo(-38, 4, -47, -7); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Borte auf der Krempe
    ctx.strokeStyle = TRIM; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(-43, -2); ctx.quadraticCurveTo(-38, 9, -20, 10.5); ctx.quadraticCurveTo(-1, 10.5, 18, 6); ctx.quadraticCurveTo(33, 2.5, 39, -2); ctx.stroke();
    ctx.restore();
  },
};
