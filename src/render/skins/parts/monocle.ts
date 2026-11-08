import type { SkinPart } from '../types';

const RIM = '#d9a400', RIM_EDGE = '#7a5a00', LENS = '#e8f4ff', GLINT = '#ffffff';

/** Monokel am Augenlinien-Anker; ein Glas vor dem vorderen Auge, Metallrand in Variantenfarbe, Kettchen nach unten. Sitzt über `PartFrame.facing` immer auf der Blickseite. */
export const monocle: SkinPart = {
  id: 'monocle',
  anchor: 'eye-line',
  draw(ctx, f) {
    const rim = f.tint?.fill ?? RIM, edge = f.tint?.edge ?? RIM_EDGE;
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale * f.facing, f.scale);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.arc(8, -3, 6.5, 0, Math.PI * 2);
    ctx.fillStyle = LENS; ctx.fill();
    ctx.strokeStyle = rim; ctx.lineWidth = 1.8; ctx.stroke();
    ctx.beginPath(); ctx.arc(8, -3, 7.4, 0, Math.PI * 2);
    ctx.strokeStyle = edge; ctx.lineWidth = 0.6; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(5, -6); ctx.lineTo(8, -6.5);
    ctx.strokeStyle = GLINT; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(9, 3.5); ctx.quadraticCurveTo(14, 7, 11, 7.5);
    ctx.strokeStyle = rim; ctx.lineWidth = 1; ctx.stroke();
    ctx.restore();
  },
};
