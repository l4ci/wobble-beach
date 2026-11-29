import type { SkinPart } from '../types';
import { beginHat } from './hat';

const FILL = '#e0302c', EDGE = '#7a1412', SHINE = '#ff7466';

/** Lappen in einer Reihe längs über den Scheitel: [x, y, Halbbreite, Halblänge, Neigung]; der höchste sitzt vorne-mittig. */
const LOBES: readonly (readonly [number, number, number, number, number])[] = [
  [-10.5, -2, 3, 5, -0.5], [-4, -7, 3.2, 7, -0.2], [3.5, -10, 3.4, 8.5, 0.05], [10.5, -6, 3.1, 6.5, 0.38],
];

/**
 * Hahnenkamm in Dreiviertelansicht: roter Kamm aus runden Lappen, die in einer Reihe längs über den Scheitel stehen;
 * der Fuß liegt flach auf dem Kopf, der höchste Lappen sitzt nach vorne versetzt (+x auf Seite 0, −x auf Seite 1 über
 * `PartFrame.facing`).
 */
export const chickencomb: SkinPart = {
  id: 'chickencomb',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 3.2);
    const shapes = (): void => {
      ctx.beginPath(); ctx.ellipse(1, 4, 13.5, 3.4, 0, 0, Math.PI * 2);
      for (const [x, y, w, l, a] of LOBES) { ctx.moveTo(x + w * Math.cos(a), y + w * Math.sin(a)); ctx.ellipse(x, y, w, l, a, 0, Math.PI * 2); }
    };
    // Erst die Kante aller Formen, dann die Füllung darüber: eine durchgehende Außenkontur ohne innere Linien
    shapes(); ctx.strokeStyle = edge; ctx.stroke();
    shapes(); ctx.fillStyle = fill; ctx.fill();
    // Glanzstriche
    ctx.strokeStyle = SHINE; ctx.lineWidth = 1.4;
    for (const [x, y, , , a] of LOBES) {
      ctx.beginPath(); ctx.ellipse(x, y, 1.6, 3.4, a, Math.PI * 1.05, Math.PI * 1.45); ctx.stroke();
    }
    ctx.restore();
  },
};
