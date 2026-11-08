import { HAIR_BASE } from '../../../data/colors';
import type { PartFrame, SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

// Haar liegt unter Hüten (PART_ORDER) und über dem Gesicht: Haaransatz bleibt über den Brauen (y ≤ 8 im Mittel).
// Koordinaten am Kopfscheitel-Anker: Ursprung oben auf dem Kopf, +y nach unten, +x nach vorne (Blickrichtung).
// Höchste Punkte bei y ≈ −9, damit eine Kappe (Krone bis y ≈ −11) das Haar ganz deckt.

type Draw = (ctx: CanvasRenderingContext2D, fill: string, edge: string) => void;

function hair(id: string, directed: boolean, shape: Draw): SkinPart {
  return {
    id,
    anchor: 'hair',
    draw(ctx: CanvasRenderingContext2D, f: PartFrame) {
      beginHat(ctx, f, directed, 1.6);
      shape(ctx, f.tint?.fill ?? HAIR_BASE.fill, f.tint?.edge ?? HAIR_BASE.edge);
      ctx.restore();
    },
  };
}

/** Haarkappe über dem Scheitel; `front` bestimmt, wie weit der Pony in die Stirn reicht. */
function cap(ctx: CanvasRenderingContext2D, front: number): void {
  ctx.beginPath(); ctx.moveTo(-22, 14);
  ctx.bezierCurveTo(-25, -4, -10, -9, 0, -8); ctx.bezierCurveTo(10, -9, 25, -4, 22, 14);
  ctx.quadraticCurveTo(14, front, 0, front); ctx.quadraticCurveTo(-14, 2, -22, 14); ctx.closePath();
}

export const shorthair = hair('shorthair', true, (ctx, fill, edge) => { cap(ctx, 5); fillStroke(ctx, fill, edge); });

/** Seitenscheitel: der Pony fällt nach vorne (+x) in die Stirn, hinten liegt das Haar tiefer an. */
export const sidepart = hair('sidepart', true, (ctx, fill, edge) => {
  ctx.beginPath(); ctx.moveTo(-22, 15);
  ctx.bezierCurveTo(-25, -4, -8, -10, 2, -9); ctx.bezierCurveTo(14, -10, 25, -3, 23, 5);
  ctx.quadraticCurveTo(14, 1, 5, 2); ctx.quadraticCurveTo(-8, 1, -22, 15); ctx.closePath();
  fillStroke(ctx, fill, edge);
  ctx.beginPath(); ctx.moveTo(3, -8); ctx.quadraticCurveTo(7, -3, 5, 2); ctx.stroke();   // Scheitellinie
});

export const curls = hair('curls', true, (ctx, fill, edge) => {
  for (const [x, y, r] of [[-19, 7, 5.5], [-13, 0, 6], [-5, -3.5, 6], [4, -3.5, 6], [12, 0, 6], [18, 7, 5.5]]) {
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); fillStroke(ctx, fill, edge);
  }
});

/** Irokese: Kamm plus rasierte Seiten mit kurzen Koteletten außen am Kopf, die neben Hüten sichtbar bleiben. */
export const mohawk = hair('mohawk', true, (ctx, fill, edge) => {
  for (const s of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(s * 19, 3); ctx.bezierCurveTo(s * 24, 5, s * 26, 10, s * 23, 13);
    ctx.quadraticCurveTo(s * 20, 12, s * 19, 10); ctx.quadraticCurveTo(s * 18, 7, s * 19, 3); ctx.closePath();
    fillStroke(ctx, fill, edge);
  }
  ctx.beginPath(); ctx.moveTo(-11, 6); ctx.lineTo(-9, -4); ctx.lineTo(-5, -1); ctx.lineTo(-3, -8); ctx.lineTo(1, -2);
  ctx.lineTo(4, -8); ctx.lineTo(6, -1); ctx.lineTo(10, -5); ctx.lineTo(11, 6); ctx.quadraticCurveTo(0, 1, -11, 6); ctx.closePath();
  fillStroke(ctx, fill, edge);
});

/** Langhaar: Haarkappe plus zwei Strähnen, die außen am Kopf bis zur Schulter fallen. */
export const longhair = hair('longhair', true, (ctx, fill, edge) => {
  for (const s of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(s * 22, 6); ctx.bezierCurveTo(s * 31, 12, s * 32, 26, s * 28, 34);
    ctx.quadraticCurveTo(s * 25, 36, s * 24, 31); ctx.bezierCurveTo(s * 26, 22, s * 24, 14, s * 21, 10); ctx.closePath();
    fillStroke(ctx, fill, edge);
  }
  cap(ctx, 5); fillStroke(ctx, fill, edge);
});

/** Dutt hinten am Kopf (−x), seitlich genug, um neben einer Kappe sichtbar zu bleiben. */
export const bun = hair('bun', true, (ctx, fill, edge) => {
  ctx.beginPath(); ctx.arc(-25, 3, 6.5, 0, Math.PI * 2); fillStroke(ctx, fill, edge);
  cap(ctx, 5); fillStroke(ctx, fill, edge);
});

/** Pompadour: Seiten mit Koteletten und Hinterkopf liegen an, vorne rollt eine hohe Tolle über die Stirn (+x). */
export const pompadour = hair('pompadour', true, (ctx, fill, edge) => {
  for (const s of [-1, 1]) { // Koteletten: schmale Streifen an beiden Schläfen; `directed` dreht sie mit der Blickrichtung
    ctx.beginPath(); ctx.moveTo(s * 25.0, 10); ctx.lineTo(s * 22.5, 10); ctx.lineTo(s * 22.0, 15.0);
    ctx.quadraticCurveTo(s * 23.5, 18.0, s * 25.0, 14.0); ctx.closePath();
    fillStroke(ctx, fill, edge);
  }
  cap(ctx, 1); fillStroke(ctx, fill, edge);
  ctx.beginPath(); ctx.moveTo(-9, 2);
  ctx.bezierCurveTo(-13, -8, 2, -11, 12, -11); ctx.bezierCurveTo(24, -11, 31, -5, 29, 3);
  ctx.quadraticCurveTo(28, 7, 24, 6); ctx.quadraticCurveTo(21, 0, 14, -1); ctx.quadraticCurveTo(0, -2, -9, 2); ctx.closePath();
  fillStroke(ctx, fill, edge);
  ctx.beginPath(); ctx.moveTo(-3, -5); ctx.quadraticCurveTo(10, -9, 22, -3); ctx.moveTo(2, 0); ctx.quadraticCurveTo(12, -4, 24, 1); ctx.stroke(); // Strähnen
});
