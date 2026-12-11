import { applyBodyTransform } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';

const FILL = '#f7f6fb', EDGE = '#8e8aa3', FOLD = '#d3d0e0';
/** Swing strength of the sheet below the shoulders: wide cloth over the body, so low. */
const STRENGTH = 0.6;

/**
 * Halloween ghost sheet: a white bed sheet hangs over the body, pulled up at the shoulders, with soft
 * folds, a wavy hem with the body peeking out below it, and a painted ghost face at the front. The
 * neck opening sits below the face, the eyes stay clear. Patterns follow the view direction (`facing`) so
 * both sides are mirror images.
 */
export const ghostsheet: SkinPart = {
  id: 'ghostsheet', anchor: 'body', swatch: FILL, clipToBody: true, swing: STRENGTH,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // sheet: opening below the face, wavy hem
    const hem: readonly (readonly [number, number])[] = [[28, 28], [14, 30], [0, 28], [-14, 30], [-28, 28], [-42, 30]];
    // Below the neck opening the sheet bends with the movement (#2302); folds and face ride on it.
    const p = swingPath(ctx, f, [0, 8], [0, 30], STRENGTH, f.facing as 1 | -1);
    ctx.beginPath(); p.moveTo(-42, -6); p.quadraticCurveTo(0, 8, 42, -6); p.lineTo(42, 30);
    for (let k = 0; k < hem.length; k++) {
      const [x, y] = hem[k]!, px = k === 0 ? 42 : hem[k - 1]![0];
      p.quadraticCurveTo((x + px) / 2, y + 9, x, y);
    }
    ctx.closePath();
    ctx.fillStyle = fill; ctx.strokeStyle = edge; ctx.lineWidth = 1.4; ctx.fill(); ctx.stroke();
    // folds
    ctx.strokeStyle = FOLD; ctx.lineWidth = 2;
    ctx.beginPath();
    for (const [x0, x1] of [[-30, -28], [-14, -15], [30, 27]] as const) {
      p.moveTo(x0, 8); p.quadraticCurveTo((x0 + x1) / 2 + 3, 20, x1, 32);
    }
    ctx.stroke();
    // painted ghost face at the front
    ctx.fillStyle = '#2b2733';
    for (const x of [7, 17]) p.rigid(x, 11, () => { ctx.beginPath(); ctx.ellipse(x, 11, 2.4, 3.6, 0, 0, Math.PI * 2); ctx.fill(); });
    p.rigid(12, 21, () => { ctx.beginPath(); ctx.ellipse(12, 21, 3, 4, 0, 0, Math.PI * 2); ctx.fill(); });
    ctx.restore();
  },
};
