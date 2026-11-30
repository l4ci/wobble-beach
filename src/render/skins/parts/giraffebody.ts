import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#ecbf52', EDGE = '#7a5418', SPOT = '#b86e2a', INNER = '#f6d9a4';

/** Unregelmäßige Flecken (Punkte im Uhrzeigersinn), über Rücken und Seiten verteilt, frei vom Bauch. */
const PATCHES: readonly (readonly [number, number])[][] = [
  [[-34, 2], [-24, 0], [-21, 9], [-29, 14], [-37, 10]],
  [[-17, 4], [-8, 6], [-9, 14], [-17, 15]],
  [[-30, 20], [-20, 18], [-16, 27], [-24, 32], [-33, 28]],
  [[-12, 22], [-4, 24], [-6, 33], [-13, 32]],
  [[-27, 35], [-17, 34], [-15, 41], [-28, 42]],
  [[22, 3], [30, 4], [31, 9], [24, 10]],
  [[-8, 37], [0, 38], [-2, 42], [-10, 42]],
];

/**
 * Giraffenkostüm: gelber Anzug mit braunen, unregelmäßigen Flecken und cremefarbenem Bauch zur Blickseite
 * (`facing`, +x = vorne). Der Halsrand bleibt unter dem Gesicht.
 */
export const giraffebody: SkinPart = {
  id: 'giraffebody', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = fill; ctx.fillRect(-42, -2, 84, 46);
    // Bauch
    ctx.beginPath(); ctx.ellipse(12, 27, 18, 17, 0, 0, Math.PI * 2);
    ctx.fillStyle = INNER; ctx.fill();
    // Flecken: runde Ecken über eine Kontur in Fleckfarbe
    ctx.fillStyle = SPOT; ctx.strokeStyle = SPOT; ctx.lineWidth = 2.4;
    for (const p of PATCHES) {
      ctx.beginPath(); ctx.moveTo(p[0]![0], p[0]![1]);
      for (const [x, y] of p.slice(1)) ctx.lineTo(x, y);
      ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    // Halsrand
    ctx.strokeStyle = edge; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-22, -1); ctx.quadraticCurveTo(0, 5, 22, -1); ctx.stroke();
    ctx.restore();
  },
};
