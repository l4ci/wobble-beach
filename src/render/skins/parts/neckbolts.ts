import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';
import { fillStroke } from './hat';

const FILL = '#a3acb6', EDGE = '#454d57', SHINE = '#dfe4ea', NUT = '#7d8691';

/** Frankenstein-Halsschrauben zu Halloween: links und rechts am Hals je eine Sechskantmutter mit kurzem Bolzen und Kopf, x ±30, y −3…7; symmetrisch. */
export const neckbolts: SkinPart = {
  id: 'neckbolts',
  anchor: 'neck', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 1.1;
    for (const s of [-1, 1]) {
      // Bolzen
      ctx.beginPath(); ctx.rect(s > 0 ? 21 : -27, 0.5, 6, 3); fillStroke(ctx, fill, edge);
      // Kopf
      ctx.beginPath(); ctx.roundRect(s > 0 ? 26 : -29.5, -2.5, 3.5, 9, 1); fillStroke(ctx, fill, edge);
      ctx.strokeStyle = SHINE; ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.moveTo(s * 27.7, -1); ctx.lineTo(s * 27.7, 4.5); ctx.stroke();
      ctx.lineWidth = 1.1;
      // Sechskantmutter am Hals
      ctx.beginPath(); ctx.moveTo(s * 17, -1); ctx.lineTo(s * 20, -2.5); ctx.lineTo(s * 22, -1); ctx.lineTo(s * 22, 5); ctx.lineTo(s * 20, 6.5);
      ctx.lineTo(s * 17, 5); ctx.closePath();
      fillStroke(ctx, NUT, edge);
    }
    ctx.restore();
  },
};
