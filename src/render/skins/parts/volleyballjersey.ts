import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#1d5fc4', EDGE = '#0d2f66', TRIM = '#fbfaf6', SHORTS = '#1c2540', NUMBER_EDGE = '#141a2c';

/** Volleyball-Trikot ohne Ärmel: V-Ausschnitt und Seitenpaspeln in Weiß, dunkle Hose, große Nummer 7 auf der Brust.
 * Die Ziffer wird bewusst nicht mit `facing` gespiegelt, damit sie in beiden Blickrichtungen lesbar bleibt; sie liegt in der
 * Füllfläche, die Teilmaske bleibt symmetrisch. */
export const volleyballjersey: SkinPart = {
  id: 'volleyballjersey', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // Trikot
    ctx.fillStyle = fill; ctx.fillRect(-42, -2, 84, 46);
    // Hose mit Saumkante
    ctx.fillStyle = SHORTS; ctx.fillRect(-42, 34, 84, 10);
    ctx.strokeStyle = TRIM; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-42, 34); ctx.lineTo(42, 34); ctx.stroke();
    // Seitenpaspeln
    ctx.lineWidth = 2;
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(s * 19, -2); ctx.quadraticCurveTo(s * 31, 14, s * 28, 33); ctx.stroke();
    }
    // V-Ausschnitt mit Blende
    ctx.fillStyle = TRIM;
    ctx.beginPath(); ctx.moveTo(-12, -2); ctx.lineTo(12, -2); ctx.lineTo(0, 9); ctx.closePath(); ctx.fill();
    ctx.fillStyle = edge;
    ctx.beginPath(); ctx.moveTo(-8, -2); ctx.lineTo(8, -2); ctx.lineTo(0, 5.5); ctx.closePath(); ctx.fill();
    // Nummer 7: dunkle Kontur, weiße Ziffer
    const seven = (): void => { ctx.beginPath(); ctx.moveTo(-6.5, 12); ctx.lineTo(6.5, 12); ctx.lineTo(-1.5, 30); ctx.stroke(); };
    ctx.strokeStyle = NUMBER_EDGE; ctx.lineWidth = 6.5; seven();
    ctx.strokeStyle = TRIM; ctx.lineWidth = 3.6; seven();
    ctx.restore();
  },
};
