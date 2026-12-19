import { KITE_BOAT_Y, kiteBoatX, kiteGeometry, splitCurve, type Curve } from '../../fx/gimmick-geometry';
import type { Gimmick, GimmickOf } from '../../fx/gimmicks/types';
import type { SkyEnv } from './types';

/** Draw the anchored or severed string and position the canvas at the moving kite. */
export function drawKiteString(ctx: CanvasRenderingContext2D, g: GimmickOf<'kite'>, sea: boolean): void {
  // Stunt kite: sways in the wind; with sea the string runs to the distant boat (drawKiteBoats), else diagonally down out of the frame
  const geometry = kiteGeometry(g, sea), cut = g.cut;
  const elapsed = cut?.elapsed ?? 0, dx = cut ? (g.v + .9) * g.dir * elapsed : 0, dy = cut ? -1.7 * elapsed : 0;
  const body = cut?.body ?? geometry.body;
  const kx = body.x + dx, ky = body.y + dy;
  ctx.strokeStyle = 'rgba(60,60,80,.45)'; ctx.lineWidth = 1;
  if (!cut) {
    const c = geometry.string;
    ctx.beginPath(); ctx.moveTo(c.p0.x, c.p0.y); ctx.quadraticCurveTo(c.p1.x, c.p1.y, c.p2.x, c.p2.y); ctx.stroke();
  } else {
    const { upper, lower } = splitCurve(cut.curve, cut.u);
    const tangent = { x: lower.p1.x - upper.p1.x, y: lower.p1.y - upper.p1.y };
    const length = Math.hypot(tangent.x, tangent.y) || 1;
    const gapX = tangent.x / length * cut.gap / 2, gapY = tangent.y / length * cut.gap / 2;
    const paint = (c: Curve) => { ctx.beginPath(); ctx.moveTo(c.p0.x, c.p0.y); ctx.quadraticCurveTo(c.p1.x, c.p1.y, c.p2.x, c.p2.y); ctx.stroke(); };
    const slack = Math.min(40, elapsed) * .4;
    paint({ p0: { x: upper.p0.x + dx, y: upper.p0.y + dy }, p1: { x: upper.p1.x + dx, y: upper.p1.y + dy + slack }, p2: { x: upper.p2.x + dx - gapX, y: upper.p2.y + dy - gapY + slack } });
    if (elapsed < 40) {
      const travel = g.v * g.dir * elapsed;
      ctx.save(); ctx.globalAlpha = 1 - elapsed / 40;
      paint({ p0: { x: lower.p0.x + travel + gapX, y: lower.p0.y + gapY + slack }, p1: { x: lower.p1.x + travel, y: lower.p1.y + elapsed * .9 }, p2: { x: lower.p2.x + travel, y: lower.p2.y } });
      ctx.restore();
    }
  }
  ctx.translate(kx, ky); ctx.rotate((cut?.angle ?? geometry.angle) + (cut ? g.dir * elapsed * .006 : 0));
}

export function drawKite(ctx: CanvasRenderingContext2D, g: GimmickOf<'kite'>, { sea }: SkyEnv): void {
  drawKiteString(ctx, g, sea);
  // tail with bows
  ctx.strokeStyle = g.col[1]; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(0, 18);
  for (let i = 1; i <= 6; i++) ctx.lineTo(Math.sin(g.t * 0.2 + i) * 6, 18 + i * 9); ctx.stroke();
  ctx.fillStyle = g.col[1]; for (let i = 1; i <= 6; i += 2) { const bx = Math.sin(g.t * 0.2 + i) * 6, by = 18 + i * 9; ctx.beginPath(); ctx.moveTo(bx - 5, by - 3); ctx.lineTo(bx + 5, by + 3); ctx.lineTo(bx + 5, by - 3); ctx.lineTo(bx - 5, by + 3); ctx.closePath(); ctx.fill(); }
  ctx.fillStyle = g.col[0]; ctx.beginPath(); ctx.moveTo(0, -20); ctx.lineTo(14, 0); ctx.lineTo(0, 18); ctx.lineTo(-14, 0); ctx.closePath(); ctx.fill();
  ctx.fillStyle = g.col[1]; ctx.beginPath(); ctx.moveTo(0, -20); ctx.lineTo(14, 0); ctx.lineTo(0, 0); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, -20); ctx.lineTo(0, 18); ctx.moveTo(-14, 0); ctx.lineTo(14, 0); ctx.stroke();
  return;
}

/** Distant boat holding the kite string, drawn in the far-sea pass (the sky pass is painted over by the sea). Only with sea. */
export function drawKiteBoats(ctx: CanvasRenderingContext2D, gimmicks: Gimmick[], sea: boolean): void {
  if (!sea) return;
  for (const g of gimmicks) {
    if (g.type !== 'kite') continue;
    ctx.save();
    ctx.translate(g.cut ? g.cut.boat.x + g.v * g.dir * g.cut.elapsed : kiteBoatX(g), (g.cut?.boat.y ?? KITE_BOAT_Y) + Math.sin(g.t * 0.05) * 0.6); ctx.scale(g.dir, 1);
    ctx.fillStyle = '#f4f4f4'; ctx.beginPath(); ctx.moveTo(-9, -1); ctx.lineTo(9, -1); ctx.lineTo(6, 3); ctx.lineTo(-7, 3); ctx.closePath(); ctx.fill();   // hull
    ctx.fillStyle = g.col[0]; ctx.fillRect(-9, -1, 18, 1);                                                                                              // stripe
    ctx.fillStyle = '#4a2a12'; ctx.fillRect(-0.5, -8, 1, 7);                                                                                           // mast (holds the string)
    ctx.restore();
  }
}
