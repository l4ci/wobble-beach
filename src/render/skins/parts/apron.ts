import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#fbfaf6', EDGE = '#8f969e';

/** Bib apron: neck straps, bib with pocket, waist band to the sides and a wide skirt; symmetric, the face stays clear. */
export const apron: SkinPart = {
  id: 'apron', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = fill; ctx.strokeStyle = edge;
    // neck straps and waist band
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-12, 6); ctx.lineTo(-17, -2); ctx.moveTo(12, 6); ctx.lineTo(17, -2); ctx.stroke();
    ctx.beginPath(); ctx.rect(-41, 19, 82, 4); ctx.fill(); ctx.lineWidth = 1.2; ctx.stroke();
    // bib and skirt
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-14, 4); ctx.lineTo(14, 4); ctx.lineTo(16, 19); ctx.lineTo(28, 23); ctx.lineTo(32, 44);
    ctx.lineTo(-32, 44); ctx.lineTo(-28, 23); ctx.lineTo(-16, 19); ctx.closePath();
    ctx.fill(); ctx.stroke();
    // waist seam and pocket
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-28, 23); ctx.lineTo(28, 23); ctx.stroke();
    ctx.beginPath(); ctx.rect(-8, 8, 16, 8); ctx.stroke();
    ctx.restore();
  },
};
