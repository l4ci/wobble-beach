import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#2f3340', EDGE = '#111318', METAL = '#dce3ec', METAL_EDGE = '#667587';

/** Stethoscope around the neck: tube (variant colour), ear tubes at the back, chest piece on the facing side (via `facing`). */
export const stethoscope: SkinPart = {
  id: 'stethoscope',
  anchor: 'neck', swatch: FILL,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.scale(f.facing, 1);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // Tube: around the neck, to the chest piece at the front
    ctx.beginPath();
    ctx.moveTo(-9, 7); ctx.quadraticCurveTo(-19, 5, -22, -5);
    ctx.moveTo(22, -5); ctx.quadraticCurveTo(19, 5, 12, 7);
    ctx.strokeStyle = f.tint?.edge ?? EDGE; ctx.lineWidth = 3.6; ctx.stroke();
    ctx.strokeStyle = f.tint?.fill ?? FILL; ctx.lineWidth = 2.2; ctx.stroke();
    // Ear tubes with earpieces
    ctx.strokeStyle = METAL_EDGE; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-9, 7); ctx.lineTo(-13, 10); ctx.moveTo(-9, 7); ctx.lineTo(-5, 10); ctx.stroke();
    ctx.fillStyle = EDGE;
    for (const x of [-13, -5]) { ctx.beginPath(); ctx.arc(x, 10, 1.5, 0, Math.PI * 2); ctx.fill(); }
    // Chest piece
    ctx.fillStyle = METAL; ctx.strokeStyle = METAL_EDGE; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(11, 9.5, 3.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = METAL_EDGE; ctx.beginPath(); ctx.arc(11, 9.5, 1.4, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  },
};
