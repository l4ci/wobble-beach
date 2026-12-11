import { applyBodyTransform } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';

/** Swing strength of the shoulder cape: short wool cape, so low. */
const STRENGTH = 0.5;
const FILL = '#c9a46a', EDGE = '#5e4020', ACCENT = '#9a3f2c', SHIRT = '#fbfaf6';

/** Draw the check pattern on the fabric; the current path clips the pattern. */
function checks(ctx: CanvasRenderingContext2D, edge: string, y0: number, y1: number): void {
  ctx.save(); ctx.clip();
  ctx.lineWidth = 0.9; ctx.strokeStyle = edge;
  ctx.beginPath();
  for (let x = -42; x <= 42; x += 6) { ctx.moveTo(x, y0); ctx.lineTo(x, y1); }
  for (let y = y0; y <= y1; y += 6) { ctx.moveTo(-42, y); ctx.lineTo(42, y); }
  ctx.stroke();
  ctx.lineWidth = 1.2; ctx.strokeStyle = ACCENT;
  ctx.beginPath();
  for (let x = -39; x <= 42; x += 12) { ctx.moveTo(x, y0); ctx.lineTo(x, y1); }
  for (let y = y0 + 3; y <= y1; y += 12) { ctx.moveTo(-42, y); ctx.lineTo(42, y); }
  ctx.stroke();
  ctx.restore();
}

/** Checked detective coat with short shoulder cape, collar and double row of buttons; symmetric, the neckline keeps the face clear. */
export const checkedcoat: SkinPart = {
  id: 'checkedcoat', anchor: 'body', swatch: FILL, clipToBody: true, swing: STRENGTH,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // coat
    ctx.beginPath(); ctx.rect(-42, -2, 84, 46); ctx.fillStyle = fill; ctx.fill();
    checks(ctx, edge, -2, 44);
    // shirt in the neckline
    ctx.fillStyle = SHIRT; ctx.beginPath(); ctx.moveTo(-10, -2); ctx.lineTo(10, -2); ctx.lineTo(0, 12); ctx.closePath(); ctx.fill();
    // double row of buttons
    ctx.fillStyle = edge;
    for (const y of [26, 34]) for (const x of [-5, 5]) { ctx.beginPath(); ctx.arc(x, y, 1.6, 0, Math.PI * 2); ctx.fill(); }
    ctx.strokeStyle = edge; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(0, 12); ctx.lineTo(0, 44); ctx.stroke();
    // shoulder cape with collar; its lower edge swings with the movement (#2302), the shoulder line stays
    // each half hangs from its own shoulder, so the hem trails instead of tilting about the middle
    const p = swingPath(ctx, f, [-24, 4], [-24, 16], STRENGTH, 1), q = swingPath(ctx, f, [24, 4], [24, 16], STRENGTH, 1);
    const cape = (): void => {
      ctx.beginPath(); p.moveTo(-42, -2); p.lineTo(-10, -2); p.lineTo(-2, 12); p.lineTo(-3, 18); p.quadraticCurveTo(-24, 22, -42, 18); ctx.closePath();
      q.moveTo(42, -2); q.lineTo(10, -2); q.lineTo(2, 12); q.lineTo(3, 18); q.quadraticCurveTo(24, 22, 42, 18); ctx.closePath();
    };
    cape(); ctx.fillStyle = fill; ctx.fill();
    checks(ctx, edge, -2, 24);
    cape(); ctx.strokeStyle = edge; ctx.lineWidth = 1.8; ctx.stroke(); ctx.lineWidth = 1.3;
    ctx.fillStyle = fill;
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(s * 10, -2); ctx.lineTo(s * 19, -2); ctx.lineTo(s * 13, 7); ctx.lineTo(s * 4, 5); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  },
};
