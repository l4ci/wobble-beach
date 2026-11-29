import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#fbfaf6', EDGE = '#8f969e';

/** Latzschürze: Halsbänder, Latz mit Tasche, Taillenband zu den Seiten und weiter Rock; symmetrisch, das Gesicht bleibt frei. */
export const apron: SkinPart = {
  id: 'apron', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = fill; ctx.strokeStyle = edge;
    // Halsbänder und Taillenband
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-12, 6); ctx.lineTo(-17, -2); ctx.moveTo(12, 6); ctx.lineTo(17, -2); ctx.stroke();
    ctx.beginPath(); ctx.rect(-41, 19, 82, 4); ctx.fill(); ctx.lineWidth = 1.2; ctx.stroke();
    // Latz und Rock
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-14, 4); ctx.lineTo(14, 4); ctx.lineTo(16, 19); ctx.lineTo(28, 23); ctx.lineTo(32, 44);
    ctx.lineTo(-32, 44); ctx.lineTo(-28, 23); ctx.lineTo(-16, 19); ctx.closePath();
    ctx.fill(); ctx.stroke();
    // Taillennaht und Tasche
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-28, 23); ctx.lineTo(28, 23); ctx.stroke();
    ctx.beginPath(); ctx.rect(-8, 8, 16, 8); ctx.stroke();
    ctx.restore();
  },
};
