import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#3b3050', EDGE = '#15111d', BONE = '#6a5a85', STRAP = '#2a2236', STRAP_EDGE = '#0d0a12';

/** Fingerspitzen eines Flügels (rechte Seite); die Unterkante schwingt zwischen ihnen nach innen. */
const TIPS: readonly (readonly [number, number])[] = [[40, -14], [42, 10], [34, 26], [22, 32]];

/**
 * Fledermausflügel zu Halloween: zwei dunkle Hautflügel mit Fingerknochen und gebogtem Unterrand hinter der Silhouette,
 * innerhalb des Körperrahmens (x ±42); vorne zwei schmale Gurte über der Brust. Symmetrisch.
 */
export const batwings: SkinPart = {
  id: 'batwings', anchor: 'body', swatch: FILL,
  drawBehind(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    for (const s of [-1, 1]) {
      ctx.save(); ctx.scale(s, 1);
      ctx.beginPath(); ctx.moveTo(12, -6); ctx.quadraticCurveTo(26, -17, TIPS[0]![0], TIPS[0]![1]);
      for (let k = 1; k < TIPS.length; k++) {
        const [px, py] = TIPS[k - 1]!, [x, y] = TIPS[k]!;
        ctx.quadraticCurveTo((px + x) / 2 - 7, (py + y) / 2 - 3, x, y);
      }
      ctx.quadraticCurveTo(16, 24, 12, 26); ctx.closePath();
      ctx.fillStyle = fill; ctx.strokeStyle = edge; ctx.lineWidth = 1.4; ctx.fill(); ctx.stroke();
      ctx.strokeStyle = BONE; ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (const [x, y] of TIPS) { ctx.moveTo(15, -4); ctx.lineTo(x - (x - 15) * 0.08, y - (y + 4) * 0.08); }
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  },
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineJoin = 'round'; ctx.lineWidth = 1;
    ctx.fillStyle = STRAP; ctx.strokeStyle = STRAP_EDGE;
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(s * 17, -3); ctx.lineTo(s * 21, -1); ctx.lineTo(s * 4, 16); ctx.lineTo(s * 1, 13); ctx.closePath();
      ctx.fill(); ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(0, 14, 3, 0, Math.PI * 2); ctx.fillStyle = BONE; ctx.fill(); ctx.stroke();
    ctx.restore();
  },
};
