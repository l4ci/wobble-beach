import { applyBodyTransform } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';

/** Swing strength of the loose end: short linen strip, medium-low. */
const STRENGTH = 0.8;
const FILL = '#efe6cf', EDGE = '#8f8266', SHADE = '#d8ccb0';

/** Mummy bandages around the body: diagonally wrapped linen layers with a shadow edge and a loose end hanging at the front (via `PartFrame.facing`, +x = front); a low neck edge leaves the face clear. */
export const mummybody: SkinPart = {
  id: 'mummybody', anchor: 'body', swatch: FILL, clipToBody: true, swing: STRENGTH,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = fill; ctx.fillRect(-42, -2, 84, 46);
    // Bandage layers, alternately tilted
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 6; i++) {
      const y = 4 + i * 7, d = i % 2 ? 3 : -3;
      ctx.fillStyle = SHADE; ctx.strokeStyle = edge;
      ctx.beginPath(); ctx.moveTo(-42, y - d); ctx.lineTo(42, y + d); ctx.lineTo(42, y + d + 2); ctx.lineTo(-42, y - d + 2); ctx.closePath();
      ctx.fill();
      ctx.beginPath(); ctx.moveTo(-42, y - d); ctx.lineTo(42, y + d); ctx.stroke();
    }
    // Neck edge
    ctx.strokeStyle = edge; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-22, -1); ctx.quadraticCurveTo(0, 6, 22, -1); ctx.stroke();
    // Loose end at the front; it hangs from its top edge and swings with the movement (#2302)
    ctx.fillStyle = fill; ctx.lineWidth = 1.2;
    const p = swingPath(ctx, f, [13.5, 15.5], [15, 24], STRENGTH, f.facing as 1 | -1);
    ctx.beginPath(); p.moveTo(10, 16); p.lineTo(17, 15); p.lineTo(19, 31); p.lineTo(16, 29); p.lineTo(13, 32); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
  },
};
