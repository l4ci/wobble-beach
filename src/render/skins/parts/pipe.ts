import type { PartFrame, SkinPart } from '../types';
import { fillStroke } from './hat';

const FILL = '#8a5428', EDGE = '#3d2210', STEM = '#2a2226', EMBER = '#3a2a22';

// Coordinates at the mouth anchor (+x = facing side, directed via `facing`): the mouthpiece sits in the mouth corner (x 3, y 4),
// the stem runs forward and down, the bowl stands upright in front. The mouth stays closed (`mouth: 'closed'`).
export const pipe: SkinPart = {
  id: 'pipe',
  anchor: 'mouth', swatch: FILL, mouth: 'closed',
  draw(ctx: CanvasRenderingContext2D, f: PartFrame) {
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale * f.facing, f.scale);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    // Stem
    ctx.beginPath(); ctx.moveTo(3, 4); ctx.quadraticCurveTo(6.5, 8, 9.5, 8);
    ctx.strokeStyle = EDGE; ctx.lineWidth = 3.2; ctx.stroke();
    ctx.strokeStyle = STEM; ctx.lineWidth = 2; ctx.stroke();
    // Bowl
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(8, -2); ctx.lineTo(17.2, -2); ctx.lineTo(16.8, 6); ctx.quadraticCurveTo(16.4, 12, 12.6, 12);
    ctx.quadraticCurveTo(8.8, 12, 8.4, 7); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Opening with embers
    ctx.beginPath(); ctx.ellipse(12.6, -2, 4.6, 1.4, 0, 0, Math.PI * 2); fillStroke(ctx, EMBER, edge);
    ctx.fillStyle = '#f08a24'; ctx.beginPath(); ctx.arc(13.2, -2.1, 0.9, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  },
};
