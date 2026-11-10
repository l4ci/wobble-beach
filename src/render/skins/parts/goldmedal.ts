import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

/** Goldmedaille am roten Band: V-Band reicht bis zu den Halsrändern, Scheibe sitzt 5 Einheiten zur Blickseite versetzt (y 4…14). Nur Gold, keine Varianten. */
export const goldmedal: SkinPart = {
  id: 'goldmedal',
  anchor: 'neck',
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const edges = f.bodyEdgesAt?.(-3) ?? { left: -16, right: 16 }, cx = f.facing * 5;
    ctx.beginPath(); ctx.moveTo(edges.left - 1, -3); ctx.lineTo(cx, 5); ctx.lineTo(edges.right + 1, -3);
    ctx.strokeStyle = '#8f1f2e'; ctx.lineWidth = 3.4; ctx.stroke();
    ctx.strokeStyle = '#d6293f'; ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, 9, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#f4c64e'; ctx.strokeStyle = '#8a6015'; ctx.lineWidth = 1.2; ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, 9, 3, 0, Math.PI * 2); ctx.lineWidth = 0.8; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx - 0.9, 7.6); ctx.lineTo(cx + 0.5, 6.8); ctx.lineTo(cx + 0.5, 11.2); ctx.lineWidth = 1; ctx.stroke();
    ctx.restore();
  },
};
