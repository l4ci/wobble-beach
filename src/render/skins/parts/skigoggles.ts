import type { SkinPart } from '../types';

const STRAP = '#e8452c', LENS = '#ffb54a', GLINT = '#ffffff';

/** Ski goggles at the eye-line anchor; wide tinted lens, frame and strap in the variant colour, the strap runs to the back via `facing`. */
export const skigoggles: SkinPart = {
  id: 'skigoggles',
  anchor: 'eye-line', swatch: STRAP,
  draw(ctx, f) {
    const frame = f.tint?.fill ?? STRAP, edge = f.tint?.edge ?? f.palette.line;
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale * f.facing, f.scale);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(-19, -4); ctx.lineTo(-22, -4.6);
    ctx.strokeStyle = frame; ctx.lineWidth = 3.4; ctx.stroke();
    ctx.beginPath(); ctx.roundRect(-19, -10, 38, 15, 7);
    ctx.fillStyle = frame; ctx.fill();
    ctx.strokeStyle = edge; ctx.lineWidth = 1.4; ctx.stroke();
    ctx.beginPath(); ctx.roundRect(-16, -7.5, 32, 10, 5);
    ctx.fillStyle = LENS; ctx.fill();
    ctx.strokeStyle = edge; ctx.lineWidth = 1; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-11, -5); ctx.lineTo(-6, -5);
    ctx.strokeStyle = GLINT; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.restore();
  },
};
