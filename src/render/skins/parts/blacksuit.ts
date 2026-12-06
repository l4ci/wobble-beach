import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#26262e', EDGE = '#5c6070', SHIRT = '#fbfaf6', SHIRT_EDGE = '#b9bcc4';

/** Suit jacket with lapels and white shirt front; pocket square oriented via `facing`; the neckline leaves room for the bow tie at the neck. */
export const blacksuit: SkinPart = {
  id: 'blacksuit', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // jacket; a low neckline keeps the face clear on every silhouette.
    ctx.fillStyle = fill; ctx.fillRect(-42, -2, 84, 46);
    // shirt front with button placket
    ctx.fillStyle = SHIRT; ctx.strokeStyle = SHIRT_EDGE; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-12, -2); ctx.lineTo(12, -2); ctx.lineTo(0, 24); ctx.closePath(); ctx.fill();
    ctx.fillStyle = SHIRT_EDGE;
    for (const y of [6, 13]) { ctx.beginPath(); ctx.arc(0, y, 1, 0, Math.PI * 2); ctx.fill(); }
    // notched lapels
    ctx.fillStyle = fill; ctx.strokeStyle = edge; ctx.lineWidth = 1.3;
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(s * 12, -2); ctx.lineTo(0, 24); ctx.lineTo(s * 9, 13); ctx.lineTo(s * 13, 8);
      ctx.lineTo(s * 18, 6); ctx.lineTo(s * 19, -2); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    // front edge and buttons
    ctx.beginPath(); ctx.moveTo(0, 24); ctx.lineTo(0, 44); ctx.stroke();
    ctx.fillStyle = edge;
    for (const y of [29, 36]) { ctx.beginPath(); ctx.arc(0, y, 1.6, 0, Math.PI * 2); ctx.fill(); }
    // pocket square on the chest side toward the facing direction
    ctx.scale(f.facing, 1);
    ctx.fillStyle = SHIRT; ctx.beginPath(); ctx.moveTo(20, 14); ctx.lineTo(28, 14); ctx.lineTo(26, 10); ctx.lineTo(24, 12); ctx.lineTo(22, 10); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(19, 14); ctx.lineTo(29, 14); ctx.stroke();
    ctx.restore();
  },
};
