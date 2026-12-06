import type { SkinPart } from '../types';

/** Scarf at the neck: wrapped band across the neck, with a tail at the back hanging down on the far side. */
export const scarf: SkinPart = {
  id: 'scarf',
  anchor: 'neck', swatch: '#d9475f',
  draw(ctx, f) {
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale, f.scale);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 1.2;
    ctx.strokeStyle = f.tint?.edge ?? '#8f2a3a';
    const fill = f.tint?.fill ?? '#d9475f';
    ctx.fillStyle = fill;
    // Wrapped band
    ctx.beginPath(); ctx.moveTo(-24, -2); ctx.quadraticCurveTo(0, 5, 24, -2); ctx.lineTo(24, 4);
    ctx.quadraticCurveTo(0, 11, -24, 4); ctx.closePath(); ctx.fill(); ctx.stroke();
    // Hanging tail at the back (−facing)
    ctx.save(); ctx.scale(-f.facing, 1);
    ctx.beginPath(); ctx.moveTo(14, 5); ctx.lineTo(23, 4); ctx.lineTo(25, 13); ctx.lineTo(16, 14); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
    // Stripes on the band
    ctx.strokeStyle = f.tint?.edge ?? '#8f2a3a'; ctx.lineWidth = 1;
    for (const x of [-14, -6, 2, 10]) { ctx.beginPath(); ctx.moveTo(x, 1.4 + (x * x) / 130); ctx.lineTo(x, 7.6 + (x * x) / 130); ctx.stroke(); }
    ctx.restore();
  },
};
