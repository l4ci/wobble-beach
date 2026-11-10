import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

/** Goldmedaille am roten Band: V-Band, Scheibe unten bei y 4…14. Nur Gold, keine Varianten. */
export const goldmedal: SkinPart = {
  id: 'goldmedal',
  anchor: 'neck',
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(-14, -3); ctx.lineTo(0, 5); ctx.lineTo(14, -3);
    ctx.strokeStyle = '#8f1f2e'; ctx.lineWidth = 3.4; ctx.stroke();
    ctx.strokeStyle = '#d6293f'; ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 9, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#f4c64e'; ctx.strokeStyle = '#8a6015'; ctx.lineWidth = 1.2; ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 9, 3, 0, Math.PI * 2); ctx.lineWidth = 0.8; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-0.9, 7.6); ctx.lineTo(0.5, 6.8); ctx.lineTo(0.5, 11.2); ctx.lineWidth = 1; ctx.stroke();
    ctx.restore();
  },
};
