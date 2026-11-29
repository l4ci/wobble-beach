import { HAIR_BASE } from '../../../data/colors';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

/** Wolkenkontur: Bögen entlang der Ellipse (cx, cy, rx, ry) von Winkel a0 bis a1 (Bogenmaß, y nach unten), jeder Bogen wölbt sich um `bump` nach außen. */
function puff(ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, n: number, bump: number): void {
  const at = (a: number, d: number): [number, number] => [cx + (rx + d) * Math.cos(a), cy + (ry + d) * Math.sin(a)];
  for (let i = 1; i <= n; i++) {
    const [qx, qy] = at(a0 + (a1 - a0) * (i - 0.5) / n, 2 * bump), [x, y] = at(a0 + (a1 - a0) * i / n, 0);
    ctx.quadraticCurveTo(qx, qy, x, y);
  }
}

/**
 * Afro in Dreiviertelansicht: eine runde, wolkige Haarkrone steht seitlich und hinten (−x) weit ab und reicht hinten
 * tief über den Hinterkopf; vorne (+x, Blickseite über `facing`) endet sie als Haaransatz über der Stirn, die Augen
 * bleiben frei. Höhe bleibt im Haarrahmen, damit Hüte das Haar weiter decken.
 */
export const afro: SkinPart = {
  id: 'afro',
  anchor: 'hair', swatch: HAIR_BASE.fill,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? HAIR_BASE.fill, edge = f.tint?.edge ?? HAIR_BASE.edge;
    beginHat(ctx, f, true, 1.6);
    ctx.beginPath(); ctx.moveTo(24, 11);
    puff(ctx, -3, 9, 27.5, 18, 0.1, -Math.PI - 0.55, 11, 1.6);
    ctx.quadraticCurveTo(-30, 26, -20, 30);                                // Hinterkopf
    ctx.quadraticCurveTo(-10, 26, -8, 18);                                 // Koteletten hinter dem hinteren Auge
    ctx.quadraticCurveTo(-6, 5, 6, 4); ctx.quadraticCurveTo(17, 3, 24, 11); // Haaransatz über der Stirn
    ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.lineWidth = 1.2;                                                   // Locken
    for (const [x, y] of [[-18, -1], [-6, -5], [6, -3], [-24, 12], [-12, 8], [15, -1], [-20, 22]] as const) {
      ctx.beginPath(); ctx.arc(x, y, 2.6, 0.4, Math.PI * 1.6); ctx.stroke();
    }
    ctx.restore();
  },
};
