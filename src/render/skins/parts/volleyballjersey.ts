import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#1d5fc4', EDGE = '#0d2f66', TRIM = '#fbfaf6', SHORTS = '#1c2540', NUMBER_EDGE = '#141a2c';

/** Sleeveless volleyball jersey: white V-neck and side piping, dark shorts, large number 7 on the chest.
 * The digit is deliberately not mirrored with `facing`, so it stays readable in both facings; it lies inside the
 * fill area, so the part mask stays symmetric. */
export const volleyballjersey: SkinPart = {
  id: 'volleyballjersey', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // Jersey
    ctx.fillStyle = fill; ctx.fillRect(-42, -2, 84, 46);
    // Shorts with hem edge
    ctx.fillStyle = SHORTS; ctx.fillRect(-42, 34, 84, 10);
    ctx.strokeStyle = TRIM; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-42, 34); ctx.lineTo(42, 34); ctx.stroke();
    // Side piping
    ctx.lineWidth = 2;
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(s * 19, -2); ctx.quadraticCurveTo(s * 31, 14, s * 28, 33); ctx.stroke();
    }
    // V-neck with trim
    ctx.fillStyle = TRIM;
    ctx.beginPath(); ctx.moveTo(-12, -2); ctx.lineTo(12, -2); ctx.lineTo(0, 9); ctx.closePath(); ctx.fill();
    ctx.fillStyle = edge;
    ctx.beginPath(); ctx.moveTo(-8, -2); ctx.lineTo(8, -2); ctx.lineTo(0, 5.5); ctx.closePath(); ctx.fill();
    // Number 7: dark outline, white digit
    const seven = (): void => { ctx.beginPath(); ctx.moveTo(-6.5, 12); ctx.lineTo(6.5, 12); ctx.lineTo(-1.5, 30); ctx.stroke(); };
    ctx.strokeStyle = NUMBER_EDGE; ctx.lineWidth = 6.5; seven();
    ctx.strokeStyle = TRIM; ctx.lineWidth = 3.6; seven();
    ctx.restore();
  },
};
