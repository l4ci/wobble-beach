import type { SkinPart } from '../types';
import { fillStroke } from './hat';

/** Red clown nose at the eye-line anchor: shiny ball below and between the eyes, slightly offset toward the facing side (`PartFrame.facing`). */
export const clownnose: SkinPart = {
  id: 'clownnose',
  anchor: 'eye-line', swatch: '#e8262e',
  draw(ctx, f) {
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale * f.facing, f.scale);
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(2.5, 3, 4.4, 0, Math.PI * 2);
    fillStroke(ctx, f.tint?.fill ?? '#e8262e', f.tint?.edge ?? '#8a1016');
    ctx.beginPath(); ctx.ellipse(1.2, 1.4, 1.6, 1.1, -0.5, 0, Math.PI * 2); ctx.fillStyle = '#ffffff'; ctx.fill();
    ctx.restore();
  },
};
