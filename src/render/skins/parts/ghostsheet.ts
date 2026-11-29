import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#f7f6fb', EDGE = '#8e8aa3', FOLD = '#d3d0e0';

/**
 * Gespensterlaken zu Halloween: ein weißes Bettlaken hängt über den Körper, an den Schultern hochgezogen, mit weichen
 * Falten, gewelltem Saum, unter dem der Körper hervorschaut, und einem aufgemalten Gespenstergesicht vorne. Der
 * Halsausschnitt liegt unter dem Gesicht, die Augen bleiben frei. Muster folgen der Blickrichtung (`facing`), damit
 * beide Seiten Spiegelbilder sind.
 */
export const ghostsheet: SkinPart = {
  id: 'ghostsheet', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // Laken: Ausschnitt unter dem Gesicht, gewellter Saum
    const hem: readonly (readonly [number, number])[] = [[28, 28], [14, 30], [0, 28], [-14, 30], [-28, 28], [-42, 30]];
    ctx.beginPath(); ctx.moveTo(-42, -6); ctx.quadraticCurveTo(0, 8, 42, -6); ctx.lineTo(42, 30);
    for (let k = 0; k < hem.length; k++) {
      const [x, y] = hem[k]!, px = k === 0 ? 42 : hem[k - 1]![0];
      ctx.quadraticCurveTo((x + px) / 2, y + 9, x, y);
    }
    ctx.closePath();
    ctx.fillStyle = fill; ctx.strokeStyle = edge; ctx.lineWidth = 1.4; ctx.fill(); ctx.stroke();
    // Falten
    ctx.strokeStyle = FOLD; ctx.lineWidth = 2;
    ctx.beginPath();
    for (const [x0, x1] of [[-30, -28], [-14, -15], [30, 27]] as const) {
      ctx.moveTo(x0, 8); ctx.quadraticCurveTo((x0 + x1) / 2 + 3, 20, x1, 32);
    }
    ctx.stroke();
    // Aufgemaltes Gespenstergesicht vorne
    ctx.fillStyle = '#2b2733';
    for (const x of [7, 17]) { ctx.beginPath(); ctx.ellipse(x, 11, 2.4, 3.6, 0, 0, Math.PI * 2); ctx.fill(); }
    ctx.beginPath(); ctx.ellipse(12, 21, 3, 4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  },
};
