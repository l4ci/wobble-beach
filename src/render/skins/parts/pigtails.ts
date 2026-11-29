import { HAIR_BASE } from '../../../data/colors';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

/** Zopf je Seite `s` (+1 vorne, −1 hinten): vom Haargummi an der Schläfe bauschig nach außen und unten; `k` skaliert die Länge, `dy` hebt den Zopf. */
function tail(ctx: CanvasRenderingContext2D, s: number, k: number, dy: number): void {
  ctx.beginPath(); ctx.moveTo(s * 22, 5 + dy);
  ctx.bezierCurveTo(s * 31, 4 + dy, s * 34, 12 * k + dy, s * 32, 22 * k + dy);
  ctx.quadraticCurveTo(s * 31, 30 * k + dy, s * 27, 33 * k + dy);
  ctx.quadraticCurveTo(s * 28, 24 * k + dy, s * 25, 17 * k + dy);
  ctx.quadraticCurveTo(s * 23, 12 + dy, s * 21, 11 + dy); ctx.closePath();
}

/** Nahe Seite, Länge, Hub; der kleinere ferne Zopf liegt im hinteren Zeichenpass. */
const SIDES = [[-1, 1, 0]] as const;

/**
 * Zöpfe in Dreiviertelansicht: Haarkappe mit Seitenscheitel und Pony, der nach vorne (+x) in die Stirn fällt; je ein
 * Zopf steht an der Schläfe ab und fällt außen am Kopf herunter, der vordere etwas kürzer (Blickseite über `facing`).
 * Die Augen bleiben frei.
 */
export const pigtails: SkinPart = {
  id: 'pigtails',
  anchor: 'hair', swatch: HAIR_BASE.fill,
  drawBehind(ctx, f) {
    const fill = f.tint?.fill ?? HAIR_BASE.fill, edge = f.tint?.edge ?? HAIR_BASE.edge;
    beginHat(ctx, f, true, 1.6);
    // Smaller far tail: its root lies inside the crown and the head hides its inner edge.
    // Size is expressed in head coordinates, preserving the shared head-axis transform.
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(18.9, 5);
    ctx.bezierCurveTo(27.45, 4.15, 30.3, 7.89, 28.4, 13.84);
    ctx.quadraticCurveTo(27.45, 18.6, 23.65, 20.39);
    ctx.quadraticCurveTo(24.6, 15.03, 21.75, 10.87);
    ctx.quadraticCurveTo(19.85, 10.95, 17.95, 10.1); ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.beginPath(); ctx.moveTo(23.65, 7.55); ctx.quadraticCurveTo(27.45, 10.27, 25.55, 16.22); ctx.stroke();
    ctx.lineWidth = 3.1; ctx.beginPath(); ctx.moveTo(19.85, 4.15); ctx.lineTo(19.38, 10.1); ctx.stroke();
    ctx.restore();
  },
  draw(ctx, f) {
    const fill = f.tint?.fill ?? HAIR_BASE.fill, edge = f.tint?.edge ?? HAIR_BASE.edge;
    beginHat(ctx, f, true, 1.6);
    for (const [s, k, dy] of SIDES) {
      tail(ctx, s, k, dy); fillStroke(ctx, fill, edge);
      ctx.beginPath(); ctx.moveTo(s * 27, 8 + dy); ctx.quadraticCurveTo(s * 31, 16 * k + dy, s * 29, 26 * k + dy); ctx.stroke(); // Strähne
    }
    // Haarkappe mit Pony nach vorne
    ctx.beginPath(); ctx.moveTo(-22, 14);
    ctx.bezierCurveTo(-25, -4, -8, -10, 2, -9); ctx.bezierCurveTo(12, -9, 22, -1, 19, 10);
    ctx.quadraticCurveTo(18, 1, 12, 3); ctx.quadraticCurveTo(6, 0, 0, 3); ctx.quadraticCurveTo(-12, 2, -22, 14); ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.beginPath(); ctx.moveTo(-1, -8); ctx.quadraticCurveTo(2, -3, 0, 2); ctx.stroke();   // Scheitel
    // Haargummis
    ctx.lineWidth = 3.4; ctx.strokeStyle = edge;
    for (const [s, , dy] of SIDES) { ctx.beginPath(); ctx.moveTo(s * 23, 4 + dy); ctx.lineTo(s * 22.5, 11 + dy); ctx.stroke(); }
    ctx.restore();
  },
};
