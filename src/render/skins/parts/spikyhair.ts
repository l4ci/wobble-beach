import { HAIR_BASE } from '../../../data/colors';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

/** Stachelellipse am Scheitelanker: Mitte, Radien der Büschelspitzen, Anteil der Büschelwurzeln, Winkelbereich vorne oben → hinten unten. */
const CX = -4, CY = 14, RX = 29.5, RY = 23.5, ROOT = 0.8, A0 = -0.3, A1 = -1.5 * Math.PI + 0.35, TUFTS = 9;

const pt = (a: number, k: number): [number, number] => [CX + RX * k * Math.cos(a), CY + RY * k * Math.sin(a)];

/**
 * Strubbelkopf in Dreiviertelansicht: spitze, zottige Büschel stehen von der Stirn über den Scheitel bis tief in den
 * Nacken ab; die Spitzen zeigen nach hinten (−x), vorne (+x, Blickseite über `facing`) enden sie als Haaransatz über
 * der Stirn. Die Augen bleiben frei.
 */
export const spikyhair: SkinPart = {
  id: 'spikyhair',
  anchor: 'hair', swatch: HAIR_BASE.fill,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? HAIR_BASE.fill, edge = f.tint?.edge ?? HAIR_BASE.edge;
    beginHat(ctx, f, true, 1.6);
    const step = (A1 - A0) / TUFTS;
    ctx.beginPath(); ctx.moveTo(...pt(A0, ROOT));
    for (let i = 0; i < TUFTS; i++) {
      const a = A0 + step * i;
      const [tx, ty] = pt(a + step * 0.75, 1), [cx, cy] = pt(a + step * 0.2, 1.02), [nx, ny] = pt(a + step, ROOT);
      ctx.quadraticCurveTo(cx, cy, tx, ty);     // Büschel wölbt sich nach außen, Spitze nach hinten
      ctx.quadraticCurveTo(...pt(a + step * 0.85, 0.88), nx, ny);
    }
    ctx.quadraticCurveTo(-11, 26, -8, 17);     // Innenkante hinter dem hinteren Auge
    ctx.quadraticCurveTo(-6, 7, 6, 5); ctx.quadraticCurveTo(14, 4, pt(A0, ROOT)[0], pt(A0, ROOT)[1]);
    ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.lineWidth = 1.2;                       // Zotteln: Striche von innen nach außen
    ctx.beginPath();
    for (let i = 0; i < TUFTS; i++) {
      const a = A0 + step * (i + 0.5);
      ctx.moveTo(...pt(a, 0.55)); ctx.lineTo(...pt(a + step * 0.15, 0.78));
    }
    ctx.stroke();
    ctx.restore();
  },
};
