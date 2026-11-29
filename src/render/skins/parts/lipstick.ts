import type { PartFrame, SkinPart } from '../types';
import { fillStroke } from './hat';

// Koordinaten am Mund-Anker: 12 px unter der Augenlinie. Volle Lippen in y −1…9, x ±11; sie decken den
// gezeichneten Standardmund (y 2…8) ab. Symmetrisch, braucht kein `facing`.
export const LIPSTICK_BASE = { fill: '#d6213f', edge: '#7a0f24' } as const;

export const lipstick: SkinPart = {
  id: 'lipstick',
  anchor: 'mouth', swatch: LIPSTICK_BASE.fill,
  draw(ctx: CanvasRenderingContext2D, f: PartFrame) {
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale, f.scale);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 1.2;
    const fill = f.tint?.fill ?? LIPSTICK_BASE.fill, edge = f.tint?.edge ?? LIPSTICK_BASE.edge;
    // Obere Lippe mit Amorbogen, untere Lippe voller.
    ctx.beginPath(); ctx.moveTo(-11, 3.5);
    ctx.quadraticCurveTo(-6, -1.5, -2.5, -0.5); ctx.quadraticCurveTo(0, 1, 2.5, -0.5);
    ctx.quadraticCurveTo(6, -1.5, 11, 3.5); ctx.quadraticCurveTo(5, 4.5, 0, 4.5); ctx.quadraticCurveTo(-5, 4.5, -11, 3.5);
    ctx.closePath(); fillStroke(ctx, fill, edge);
    ctx.beginPath(); ctx.moveTo(-11, 3.5);
    ctx.quadraticCurveTo(-8, 9, 0, 9.5); ctx.quadraticCurveTo(8, 9, 11, 3.5);
    ctx.quadraticCurveTo(5, 4.5, 0, 4.5); ctx.quadraticCurveTo(-5, 4.5, -11, 3.5);
    ctx.closePath(); fillStroke(ctx, fill, edge);
    ctx.restore();
  },
};
