import { GROUND, NET_TOP, NET_X } from '../config/constants';
import type { Shadow } from './daytime';

/** Light-to-dark gradient across a round post (light side left of centre, same for every post); colours: edge, highlight, body, shade. */
export function roundPostGradient(ctx: CanvasRenderingContext2D, cx: number, halfW: number, c: readonly [string, string, string, string]): CanvasGradient {
  const g = ctx.createLinearGradient(cx - halfW, 0, cx + halfW, 0);
  g.addColorStop(0, c[0]); g.addColorStop(0.35, c[1]); g.addColorStop(0.6, c[2]); g.addColorStop(1, c[3]);
  return g;
}

export function drawNet(ctx: CanvasRenderingContext2D, shadow: Shadow | null, onlyPost: boolean, netTop = NET_TOP): void {
  // Net: shadow of the whole net area (slanted to the left, with mesh), then post + net strip
  if (shadow && !onlyPost) {
    const h = GROUND - netTop, sx = -0.95 * shadow.sx, sy = 0.16 * shadow.sy;   // Shadow direction and length per sun position (noon: sun at the top right)
    const side = sx < 0 ? 1 : -1;                                // Offset of the net edges towards the post side
    const NET_H = Math.round(h * 0.4);                             // The net hangs only in the upper part (1 m of 2.55 m)
    const kLo = (h - NET_H) / h;                                   // Fraction of the post shadow where the net area starts
    const tipX = NET_X + h * sx, tipY = GROUND + h * sy;           // Shadow of the net top edge
    const Y_FAR = 474;                                             // Foot of the rear post (at the waterline, hidden by the front one)
    const dz = Y_FAR - GROUND;                                     // The net runs from the front post to the back (negative = up in the image)
    const loX = NET_X + (tipX - NET_X) * kLo, loY = GROUND + (tipY - GROUND) * kLo;   // Shadow of the net bottom edge
    ctx.lineCap = 'butt';
    // Shadow of the rear post (same direction, slightly weaker)
    ctx.strokeStyle = 'rgba(0,0,0,.14)'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(NET_X, Y_FAR); ctx.lineTo(tipX, tipY + dz); ctx.stroke();
    // Net area between the two posts: only between the bottom and top edge of the net
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(loX - 3 * side, loY); ctx.lineTo(tipX - 3 * side, tipY);
    ctx.lineTo(tipX - 3 * side, tipY + dz); ctx.lineTo(loX - 3 * side, loY + dz); ctx.closePath();
    ctx.clip();
    ctx.fillStyle = 'rgba(0,0,0,.07)'; ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.13)'; ctx.lineWidth = 1;
    for (let d = 0; d >= dz; d -= 5) { ctx.beginPath(); ctx.moveTo(loX, loY + d); ctx.lineTo(tipX, tipY + d); ctx.stroke(); }
    for (let k = kLo; k <= 1.001; k += 0.045) {
      const x = NET_X + (tipX - NET_X) * k, y = GROUND + (tipY - GROUND) * k;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + dz); ctx.stroke();
    }
    // Tension bands top/bottom
    ctx.strokeStyle = 'rgba(0,0,0,.22)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(tipX - side, tipY); ctx.lineTo(tipX - side, tipY + dz); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(loX - side, loY); ctx.lineTo(loX - side, loY + dz); ctx.stroke();
    ctx.restore();
    // Shadow of the front post (full length)
    ctx.strokeStyle = 'rgba(0,0,0,.2)'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(NET_X, GROUND); ctx.lineTo(tipX, tipY); ctx.stroke();
  }
  const NET_BOTTOM = netTop + Math.round((GROUND - netTop) * 0.4);   // Net bottom edge (the net itself is hidden from this view)
  // Post: aluminium with a highlight edge, base plate, cap
  const postG = roundPostGradient(ctx, NET_X, 6, ['#5f6670', '#d7dbe0', '#aeb5bd', '#545a62']);
  ctx.fillStyle = postG; ctx.fillRect(NET_X - 6, netTop, 12, GROUND - netTop);
  ctx.fillStyle = '#3f444b'; ctx.beginPath(); ctx.ellipse(NET_X, GROUND, 16, 5, 0, 0, Math.PI * 2); ctx.fill();   // base plate
  ctx.fillStyle = '#2f3338'; ctx.fillRect(NET_X - 9, GROUND - 6, 18, 6);                                           // foot sleeve
  ctx.fillStyle = postG; ctx.fillRect(NET_X - 6, netTop - 6, 12, 8);                                            // the post ends silver at the top
  ctx.fillStyle = '#c9ced4'; ctx.fillRect(NET_X - 6, netTop - 7, 12, 2);                                          // front edge
  ctx.fillStyle = '#ffffff'; ctx.fillRect(NET_X - 6, netTop + 6, 12, 3);                                          // top tension band (narrow, post width only)
  ctx.fillStyle = '#e63946'; ctx.fillRect(NET_X - 6, netTop + 9, 12, 1);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(NET_X - 6, NET_BOTTOM - 3, 12, 2.5);                                    // tension band at the net bottom edge
  ctx.fillStyle = '#2f3338'; ctx.fillRect(NET_X - 7, NET_BOTTOM + 1, 14, 3);                                       // clamp
  ctx.fillStyle = '#2f3338'; ctx.fillRect(NET_X - 7, GROUND - 60, 14, 3);                                          // lower clamp
}
