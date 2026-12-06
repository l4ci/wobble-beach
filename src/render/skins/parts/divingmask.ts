import type { SkinPart } from '../types';

const SKIRT = '#2f8cff', GLASS = '#cfeeff', GLINT = '#ffffff', INK = '#1b1b22';

/** Diving mask with snorkel at the eye-line anchor; one wide lens, seal in the variant colour, strap to the back, short snorkel at the rear edge (stays below the top of the frame so it does not reach into hats or hair). */
export const divingmask: SkinPart = {
  id: 'divingmask',
  anchor: 'eye-line', swatch: SKIRT,
  draw(ctx, f) {
    const skirt = f.tint?.fill ?? SKIRT, edge = INK;
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale * f.facing, f.scale);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // strap and snorkel at the back
    ctx.beginPath(); ctx.moveTo(-18, -3); ctx.lineTo(-23, -4);
    ctx.strokeStyle = edge; ctx.lineWidth = 2.2; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-21, -2); ctx.lineTo(-21, -8.5); ctx.lineTo(-17.5, -8.5);
    ctx.strokeStyle = edge; ctx.lineWidth = 4.4; ctx.stroke();
    ctx.strokeStyle = '#ff9f43'; ctx.lineWidth = 2.4; ctx.stroke();
    // seal + lens
    ctx.beginPath(); ctx.roundRect(-18, -9, 36, 14, 6);
    ctx.fillStyle = skirt; ctx.fill();
    ctx.strokeStyle = edge; ctx.lineWidth = 1.4; ctx.stroke();
    ctx.beginPath(); ctx.roundRect(-14.5, -6, 29, 8, 3.5);
    ctx.fillStyle = GLASS; ctx.fill();
    ctx.strokeStyle = edge; ctx.lineWidth = 1; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-12, -4.5); ctx.lineTo(-8, -4.5);
    ctx.strokeStyle = GLINT; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.restore();
  },
};
