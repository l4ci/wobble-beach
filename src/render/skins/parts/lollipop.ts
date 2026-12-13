import type { PartFrame, SkinPart } from '../types';
import { fillStroke } from './hat';

// Coordinates at the mouth anchor (+x = facing side, oriented via `facing`): the disc (centre x 5, y 4.5, radius 4.5) sits on the
// dark mouth opening (x 2.5), the stick points down and outward from the disc centre. The stick runs behind the disc.
export const lollipop: SkinPart = {
  id: 'lollipop',
  anchor: 'mouth', swatch: '#ff7ab8', mouth: 'closed',
  draw(ctx: CanvasRenderingContext2D, f: PartFrame) {
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale * f.facing, f.scale);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const fill = f.tint?.fill ?? '#ff7ab8', edge = f.tint?.edge ?? '#a8306c';
    ctx.beginPath(); ctx.ellipse(2.5, 3.4, 2.4, 2.2, 0, 0, Math.PI * 2); ctx.fillStyle = '#5a2a0a'; ctx.fill();
    ctx.strokeStyle = '#241a14'; ctx.lineWidth = 1; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(5, 4.5); ctx.lineTo(15, 10); ctx.strokeStyle = '#6b6659'; ctx.lineWidth = 2.6; ctx.stroke();
    ctx.strokeStyle = '#f2efe6'; ctx.lineWidth = 1.4; ctx.stroke();
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(5, 4.5, 4.5, 0, Math.PI * 2); fillStroke(ctx, fill, edge);
    ctx.beginPath(); ctx.arc(5, 4.5, 2.4, 0.4, Math.PI * 4.2); ctx.lineWidth = 0.9; ctx.strokeStyle = '#ffffff'; ctx.stroke();
    ctx.restore();
  },
};
