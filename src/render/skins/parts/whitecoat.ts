import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#f7f8fa', EDGE = '#8d97a3', SHIRT = '#a9d0ec', PEN = '#2c4fa8';

/** White doctor's coat: open over a light blue shirt, lapels, hip pockets and a breast pocket with a pen on the facing side (via `facing`). */
export const whitecoat: SkinPart = {
  id: 'whitecoat', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.strokeStyle = EDGE; ctx.lineWidth = 1.3;
    // Coat
    ctx.fillStyle = FILL; ctx.fillRect(-42, -2, 84, 46);
    // Shirt between the open coat halves
    ctx.fillStyle = SHIRT;
    ctx.beginPath(); ctx.moveTo(-9, -2); ctx.lineTo(9, -2); ctx.lineTo(4, 44); ctx.lineTo(-4, 44); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-9, -2); ctx.lineTo(-4, 44); ctx.moveTo(9, -2); ctx.lineTo(4, 44); ctx.stroke();
    // Lapels
    ctx.fillStyle = FILL;
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(s * 9, -2); ctx.lineTo(s * 19, -2); ctx.lineTo(s * 15, 6); ctx.lineTo(s * 18, 9); ctx.lineTo(s * 7, 16); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    // Hip pockets
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(s * 13, 28); ctx.lineTo(s * 29, 28); ctx.stroke(); }
    // Breast pocket with a pen on the facing side
    ctx.scale(f.facing, 1);
    ctx.fillStyle = PEN; ctx.fillRect(22, 7, 2.2, 7);
    ctx.fillStyle = FILL; ctx.beginPath(); ctx.rect(19, 11, 11, 8); ctx.fill(); ctx.stroke();
    ctx.restore();
  },
};
