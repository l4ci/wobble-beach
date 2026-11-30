import { tintFill } from '../../gold';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#7f909f', EDGE = '#34404b', JAW = '#f2f5f7', TOOTH = '#ffffff', TOOTH_EDGE = '#9aa6b0', EYE = '#1d1a20';

/** Zähne entlang des Oberkiefers: Spitzen-x von vorne nach hinten; sie zeigen kurz nach unten, über die Stirn. */
const TEETH = [21, 16, 11, 6, 1] as const;

/**
 * Haikapuze in Dreiviertelansicht: graue Kuppel mit Schnauze, die vorne über die Stirn ragt (+x auf Seite 0, −x auf
 * Seite 1 über `PartFrame.facing`). Unter der Schnauze ein heller Oberkiefer mit kurzen weißen Zähnen, darüber ein
 * kleines Haiauge. Das Gesicht schaut aus dem Maul; Zähne und Kiefer enden über den Augen.
 */
export const sharkhood: SkinPart = {
  id: 'sharkhood',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.8);
    const fill = tintFill(ctx, f.tint, FILL, [-27, -20, 32, 19]);
    // Kuppel: hinten tief am Kopf, vorne die Schnauze über der Stirn
    ctx.beginPath(); ctx.moveTo(-24, 18);
    ctx.bezierCurveTo(-29, -4, -12, -12, 6, -11);
    ctx.bezierCurveTo(22, -10, 31, -2, 31, 5);
    ctx.quadraticCurveTo(30, 9, 25, 9);
    ctx.quadraticCurveTo(10, 6, -6, 11);
    ctx.quadraticCurveTo(-14, 18, -24, 18); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Heller Oberkiefer unter der Schnauze
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(29, 6.5); ctx.quadraticCurveTo(12, 2, -5, 8.5); ctx.lineTo(-4, 10.5);
    ctx.quadraticCurveTo(10, 6, 26, 9.5); ctx.closePath();
    fillStroke(ctx, JAW, edge);
    // Zähne: kurze Dreiecke am Kieferrand
    ctx.lineWidth = 0.8;
    for (const x of TEETH) {
      const y = 6.6 + (24 - x) * 0.1;
      ctx.beginPath(); ctx.moveTo(x - 2.2, y); ctx.lineTo(x, y + 3.4); ctx.lineTo(x + 2.2, y); ctx.closePath();
      fillStroke(ctx, TOOTH, TOOTH_EDGE);
    }
    // Haiauge und Kiemen
    ctx.fillStyle = EYE;
    ctx.beginPath(); ctx.ellipse(17, -1, 2.4, 2.1, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = TOOTH; ctx.beginPath(); ctx.arc(17.8, -1.8, 0.7, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = edge; ctx.lineWidth = 1.1;
    for (const x of [-9, -14, -19]) { ctx.beginPath(); ctx.moveTo(x + 2, 0); ctx.quadraticCurveTo(x - 1, 5, x + 1, 10); ctx.stroke(); }
    ctx.restore();
  },
};
