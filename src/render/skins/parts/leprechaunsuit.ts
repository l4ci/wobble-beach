import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#2e9e48', EDGE = '#14522a', SHIRT = '#fbfaf6';
const GOLD = '#f2c53d', GOLD_EDGE = '#8a6512', BELT = '#24211f';

/**
 * St. Patrick's Day leprechaun suit: green jacket with lapels, shirt front and gold buttons, black belt with a
 * gold buckle; the shamrock sits on the lapel toward the view direction (`facing`). The low neckline keeps the face clear.
 */
export const leprechaunsuit: SkinPart = {
  id: 'leprechaunsuit', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // jacket
    ctx.fillStyle = fill; ctx.fillRect(-42, -2, 84, 46);
    // shirt front
    ctx.fillStyle = SHIRT; ctx.beginPath(); ctx.moveTo(-11, -2); ctx.lineTo(11, -2); ctx.lineTo(0, 20); ctx.closePath(); ctx.fill();
    // lapels
    ctx.fillStyle = edge; ctx.strokeStyle = edge; ctx.lineWidth = 1.2;
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(s * 11, -2); ctx.lineTo(0, 20); ctx.lineTo(s * 8, 11); ctx.lineTo(s * 13, 7);
      ctx.lineTo(s * 17, 5); ctx.lineTo(s * 18, -2); ctx.closePath(); ctx.fill();
    }
    // front edge and gold buttons
    ctx.beginPath(); ctx.moveTo(0, 20); ctx.lineTo(0, 44); ctx.stroke();
    ctx.fillStyle = GOLD; ctx.strokeStyle = GOLD_EDGE; ctx.lineWidth = 1;
    for (const y of [16, 22]) for (const x of [-5, 5]) { ctx.beginPath(); ctx.arc(x, y, 1.7, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
    // belt with buckle
    ctx.fillStyle = BELT; ctx.fillRect(-42, 27, 84, 6);
    ctx.fillStyle = GOLD; ctx.strokeStyle = GOLD_EDGE; ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.roundRect(-6, 25.5, 12, 9, 1); ctx.fill(); ctx.stroke();
    ctx.fillStyle = BELT; ctx.fillRect(-3, 28, 6, 4);
    // shamrock on the lapel toward the view direction
    ctx.scale(f.facing, 1);
    ctx.strokeStyle = '#2b6b1c'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(22, 10); ctx.quadraticCurveTo(22, 13, 20, 15); ctx.stroke();
    ctx.fillStyle = '#7ed957'; ctx.lineWidth = 1;
    for (const [x, y] of [[22, 5.6], [19.4, 9], [24.6, 9]] as const) { ctx.beginPath(); ctx.arc(x, y, 2.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
    ctx.restore();
  },
};
