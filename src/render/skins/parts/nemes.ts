import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#2c4fa8', EDGE = '#13275e', GOLD = '#e8b730', GOLD_EDGE = '#7a5a10';

/**
 * Nemes: gestreiftes Pharaonen-Kopftuch mit Goldstirnband und Uräus-Schlange, in Dreiviertelansicht: Stirnband und Uräus
 * sitzen vorne über dem Gesicht (+x auf Seite 0, −x auf Seite 1 über `PartFrame.facing`), die breite Seitenbahn fällt
 * hinten, vorne nur eine schmale vor dem Gesicht. Das Gesicht bleibt frei.
 */
export const nemes: SkinPart = {
  id: 'nemes',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.6);
    const cloth = (): void => {
      ctx.beginPath(); ctx.moveTo(2, -22); ctx.quadraticCurveTo(18, -22, 22, -11); ctx.lineTo(32, 17); ctx.lineTo(26, 17);
      ctx.quadraticCurveTo(25, 12, 23, 10); ctx.quadraticCurveTo(9, 6, -6, 10); ctx.quadraticCurveTo(-11, 12, -14, 17);
      ctx.lineTo(-36, 17); ctx.lineTo(-24, -10); ctx.quadraticCurveTo(-19, -22, 2, -22); ctx.closePath();
    };
    // Tuch mit Goldstreifen
    cloth(); ctx.fillStyle = fill; ctx.fill();
    ctx.save(); ctx.clip();
    ctx.fillStyle = GOLD;
    for (let y = -21; y < 19; y += 6) ctx.fillRect(-40, y, 80, 3);
    ctx.restore();
    cloth(); ctx.strokeStyle = edge; ctx.stroke();
    // Goldstirnband vorne
    ctx.beginPath(); ctx.moveTo(-7, 6.5); ctx.quadraticCurveTo(9, 2, 24, 6.5); ctx.lineTo(23, 10); ctx.quadraticCurveTo(9, 6, -6, 10); ctx.closePath();
    fillStroke(ctx, GOLD, GOLD_EDGE);
    // Uräus über der Gesichtsmitte
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(8.5, 4.5); ctx.quadraticCurveTo(7.5, -3, 11, -6); ctx.quadraticCurveTo(14.5, -3, 13.5, 4.5); ctx.closePath();
    fillStroke(ctx, GOLD, GOLD_EDGE);
    ctx.restore();
  },
};
