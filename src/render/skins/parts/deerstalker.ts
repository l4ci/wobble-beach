import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#c9a46a', EDGE = '#5e4020', ACCENT = '#9a3f2c';

/** Draw the checked cap pattern on the fabric; the current path clips the pattern. */
function checks(ctx: CanvasRenderingContext2D, edge: string, x0: number, y0: number, x1: number, y1: number): void {
  ctx.save(); ctx.clip();
  ctx.lineWidth = 0.9; ctx.strokeStyle = edge;
  ctx.beginPath();
  for (let x = x0; x <= x1; x += 6) { ctx.moveTo(x, y0); ctx.lineTo(x, y1); }
  for (let y = y0; y <= y1; y += 6) { ctx.moveTo(x0, y); ctx.lineTo(x1, y); }
  ctx.stroke();
  ctx.lineWidth = 1.2; ctx.strokeStyle = ACCENT;
  ctx.beginPath();
  for (let x = x0 + 3; x <= x1; x += 12) { ctx.moveTo(x, y0); ctx.lineTo(x, y1); }
  for (let y = y0 + 3; y <= y1; y += 12) { ctx.moveTo(x0, y); ctx.lineTo(x1, y); }
  ctx.stroke();
  ctx.restore();
}

/**
 * Deerstalker in three-quarter view: checked hunting cap with a peak at the front and back, ear flaps tied into a bow
 * on top. The front peak points toward the facing side (+x on side 0, −x on side 1 via `PartFrame.facing`), the rear one
 * hangs over the nape; the bow sits behind the crown. The cap lies on the head; the eyes stay clear.
 */
export const deerstalker: SkinPart = {
  id: 'deerstalker',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.8);
    // peaks: flat over the forehead at the front, lower over the nape at the back
    const visors = [
      (): void => { ctx.beginPath(); ctx.moveTo(14, 5); ctx.quadraticCurveTo(28, 2, 37, 7); ctx.quadraticCurveTo(28, 11, 16, 10); ctx.closePath(); },
      (): void => { ctx.beginPath(); ctx.moveTo(-19, 8); ctx.quadraticCurveTo(-29, 9, -35, 16); ctx.quadraticCurveTo(-26, 17, -18, 14); ctx.closePath(); },
    ];
    for (const visor of visors) {
      visor(); fillStroke(ctx, fill, edge);
      visor(); checks(ctx, edge, -40, 0, 40, 22);
      visor(); ctx.stroke();
    }
    // crown, lower at the back than at the front
    const crown = (): void => {
      ctx.beginPath(); ctx.moveTo(-24, 13); ctx.bezierCurveTo(-26, -9, -12, -19, 1, -19); ctx.bezierCurveTo(13, -19, 25, -10, 24, 7);
      ctx.quadraticCurveTo(9, 4, -5, 8); ctx.quadraticCurveTo(-15, 12, -24, 13); ctx.closePath();
    };
    crown(); ctx.fillStyle = fill; ctx.fill();
    checks(ctx, edge, -26, -22, 26, 14);
    crown(); ctx.strokeStyle = edge; ctx.stroke();
    // side seam of the ear flap
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-14, -10); ctx.quadraticCurveTo(-8, -2, -9, 9); ctx.stroke();
    // ear flap bow and button on top, behind the crown
    ctx.lineWidth = 1.4;
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(-3, -20); ctx.quadraticCurveTo(-3 + s * 8, -29, -3 + s * 10, -22); ctx.quadraticCurveTo(-3 + s * 6, -18, -3, -20); ctx.closePath();
      fillStroke(ctx, fill, edge);
    }
    ctx.beginPath(); ctx.arc(-3, -20, 2.4, 0, Math.PI * 2); fillStroke(ctx, ACCENT, edge);
    ctx.restore();
  },
};
