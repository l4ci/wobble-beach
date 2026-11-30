import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

/** Sonnengebleichtes Sandblond statt `HAIR_BASE` (#1728); es unterscheidet sich von jeder Haarfarbe der Varianten (auch `blond`). */
export const SURFERHAIR_BASE = { fill: '#c9a46e', edge: '#6e5128' } as const;
const SUN = '#fff4d6';

/** Mischt `hex` zum Anteil `t` mit `to`; die hellen Spitzen folgen so jeder Haarfarbe der Varianten. */
function mix(hex: string, to: string, t: number): string {
  const ch = (h: string, i: number): number => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2].map(i => Math.round(ch(hex, i) + (ch(to, i) - ch(hex, i)) * t).toString(16).padStart(2, '0')).join('')}`;
}

/** Füllt den aktuellen Pfad, hellt ihn unterhalb von `fromY` zur Spitzenfarbe auf und zieht dann die Kante. */
function bleached(ctx: CanvasRenderingContext2D, fill: string, edge: string, tip: string, fromY: number): void {
  ctx.fillStyle = fill; ctx.fill();
  ctx.save(); ctx.clip(); ctx.fillStyle = tip; ctx.fillRect(-40, fromY, 80, 50); ctx.restore();
  ctx.strokeStyle = edge; ctx.stroke();
}

/**
 * Surferhaar in Dreiviertelansicht: zottig und wellig, mittellang. Hinten (−x) fällt eine wellige Strähnenmasse bis in den
 * Nacken, vorne (+x) eine kurze Strähne an der Schläfe; der Pony fegt in Wellen nach vorne und endet über den Brauen.
 * Spitzen und Strähnen auf dem Scheitel sind sonnengebleicht heller als der Ansatz. Die Augen bleiben frei.
 */
export const surferhair: SkinPart = {
  id: 'surferhair',
  anchor: 'hair', swatch: SURFERHAIR_BASE.fill,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? SURFERHAIR_BASE.fill, edge = f.tint?.edge ?? SURFERHAIR_BASE.edge;
    const tip = mix(fill, SUN, 0.55);
    beginHat(ctx, f, true, 1.6);
    // Hinten: wellige Strähnen bis in den Nacken, Spitzen hell
    ctx.beginPath(); ctx.moveTo(-13, 2);
    ctx.bezierCurveTo(-27, -1, -34, 9, -33, 19);
    ctx.quadraticCurveTo(-35, 26, -31, 30); ctx.quadraticCurveTo(-33, 34, -29, 36);
    ctx.quadraticCurveTo(-27, 31, -24, 33); ctx.quadraticCurveTo(-22, 37, -18, 34);
    ctx.quadraticCurveTo(-18, 29, -16, 27); ctx.quadraticCurveTo(-19, 21, -17, 15);
    ctx.quadraticCurveTo(-16, 7, -13, 2); ctx.closePath();
    bleached(ctx, fill, edge, tip, 26);
    ctx.beginPath(); ctx.moveTo(-27, 10); ctx.quadraticCurveTo(-31, 20, -28, 30); ctx.moveTo(-22, 12); ctx.quadraticCurveTo(-25, 21, -22, 29); ctx.stroke();
    // Vorne: kurze, wellige Strähne außen an der Schläfe
    ctx.beginPath(); ctx.moveTo(20, 4);
    ctx.quadraticCurveTo(29, 7, 29, 14); ctx.quadraticCurveTo(31, 20, 27, 26);
    ctx.quadraticCurveTo(26, 21, 25, 19); ctx.quadraticCurveTo(25, 11, 20, 4); ctx.closePath();
    bleached(ctx, fill, edge, tip, 18);
    // Zottige, gewellte Kappe; der Pony fegt in Wellen nach vorne und endet über den Brauen
    ctx.beginPath(); ctx.moveTo(-24, 14);
    ctx.quadraticCurveTo(-29, 3, -22, -3); ctx.quadraticCurveTo(-19, -10, -10, -9); ctx.quadraticCurveTo(-4, -13, 3, -10);
    ctx.quadraticCurveTo(12, -12, 17, -6); ctx.quadraticCurveTo(26, -3, 26, 7);
    ctx.quadraticCurveTo(23, 2, 20, 5); ctx.quadraticCurveTo(18, 0, 14, 3); ctx.quadraticCurveTo(11, -1, 7, 2);
    ctx.quadraticCurveTo(3, -1, -1, 3); ctx.quadraticCurveTo(-13, 3, -24, 14); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Sonnengebleichte Strähnen auf dem Scheitel
    ctx.strokeStyle = tip; ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-14, -2); ctx.quadraticCurveTo(-4, -8, 8, -6);
    ctx.moveTo(-6, 1); ctx.quadraticCurveTo(6, -4, 18, 1);
    ctx.stroke();
    ctx.restore();
  },
};
