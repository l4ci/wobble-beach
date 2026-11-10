import type { PartFrame, SkinPart } from '../types';
import { fillStroke } from './hat';

// Koordinaten am Mund-Anker: Stiel aus dem Mundwinkel nach vorn (+x = Blickseite), Scheibe in x 7…17, y −1…9. Gerichtet über `facing`.
export const lollipop: SkinPart = {
  id: 'lollipop',
  anchor: 'mouth',
  draw(ctx: CanvasRenderingContext2D, f: PartFrame) {
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale * f.facing, f.scale);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 1.2;
    const fill = f.tint?.fill ?? '#ff7ab8', edge = f.tint?.edge ?? '#a8306c';
    ctx.beginPath(); ctx.moveTo(1, 3); ctx.lineTo(12, 4); ctx.strokeStyle = '#f2efe6'; ctx.lineWidth = 2.6; ctx.stroke();
    ctx.lineWidth = 0.8; ctx.strokeStyle = '#8a8578'; ctx.stroke();
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(12, 4, 5, 0, Math.PI * 2); fillStroke(ctx, fill, edge);
    ctx.beginPath(); ctx.arc(12, 4, 2.8, 0.4, Math.PI * 4.2); ctx.lineWidth = 0.9; ctx.strokeStyle = '#ffffff'; ctx.stroke();
    ctx.restore();
  },
};
