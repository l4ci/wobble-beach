import { HAIR_BASE } from '../../../data/colors';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

/**
 * Pferdeschwanz in Dreiviertelansicht: das Haar liegt glatt nach hinten gekämmt auf dem Kopf (Strähnen laufen von der
 * Stirn, +x, nach hinten), am Hinterkopf (−x) hält ein Haargummi den Schwanz, der in einem Bogen nach hinten und unten
 * schwingt (Blickseite über `facing`). Die Augen bleiben frei.
 */
export const ponytail: SkinPart = {
  id: 'ponytail',
  anchor: 'hair', swatch: HAIR_BASE.fill,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? HAIR_BASE.fill, edge = f.tint?.edge ?? HAIR_BASE.edge;
    beginHat(ctx, f, true, 1.6);
    // Schwanz: vom Gummi am Hinterkopf nach hinten ausschwingend, unten spitz
    ctx.beginPath(); ctx.moveTo(-21, -1);
    ctx.bezierCurveTo(-32, -5, -35, 8, -33, 18);
    ctx.quadraticCurveTo(-32, 29, -26, 36);
    ctx.quadraticCurveTo(-23, 26, -21, 17);
    ctx.bezierCurveTo(-20, 11, -21, 8, -19, 6); ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.beginPath(); ctx.moveTo(-25, 2); ctx.quadraticCurveTo(-30, 12, -28, 28); ctx.moveTo(-22, 6); ctx.quadraticCurveTo(-25, 14, -24, 24); ctx.stroke();
    // Glatt zurückgekämmte Haarkappe
    ctx.beginPath(); ctx.moveTo(-22, 12);
    ctx.bezierCurveTo(-25, -4, -10, -9, 0, -8); ctx.bezierCurveTo(10, -9, 25, -4, 22, 9);
    ctx.quadraticCurveTo(12, 3, 0, 4); ctx.quadraticCurveTo(-14, 4, -22, 12); ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.lineWidth = 1.1;                                                     // Kammspuren nach hinten
    ctx.beginPath();
    ctx.moveTo(17, 1); ctx.quadraticCurveTo(0, -6, -16, -1);
    ctx.moveTo(14, 5); ctx.quadraticCurveTo(-2, -1, -17, 4);
    ctx.stroke();
    // Haargummi
    ctx.lineWidth = 3.4; ctx.beginPath(); ctx.moveTo(-21, -2); ctx.lineTo(-20, 7); ctx.stroke();
    ctx.restore();
  },
};
