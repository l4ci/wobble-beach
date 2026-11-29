import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#f7f4ec', EDGE = '#8e8a80', SHADE = '#d9d4c8';

/**
 * Langer weißer Fliegerschal: breiter Wickel um den Hals mit Knoten vorne, ein Ende hängt vorne mit Fransen herab,
 * das lange Ende flattert waagerecht nach hinten (über `PartFrame.facing`, +x = vorne).
 */
export const whitescarf: SkinPart = {
  id: 'whitescarf',
  anchor: 'neck', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.lineWidth = 1.3;
    ctx.fillStyle = fill; ctx.strokeStyle = edge;
    // Langes Ende flattert waagerecht nach hinten
    ctx.beginPath(); ctx.moveTo(-14, -1); ctx.bezierCurveTo(-19, -5, -23, 0, -27, -4); ctx.lineTo(-28, 4);
    ctx.bezierCurveTo(-23, 7, -19, 3, -14, 7); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const t of [0.15, 0.45, 0.75]) { ctx.moveTo(-27.4 - t * 0.6, -4 + t * 8); ctx.lineTo(-30, -3.5 + t * 8); }
    ctx.stroke();
    // Breiter Wickel um den Hals, Faltenlinie in der Mitte
    ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(-25, -3); ctx.quadraticCurveTo(0, 5, 25, -3); ctx.lineTo(25, 6);
    ctx.quadraticCurveTo(0, 15, -25, 6); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = SHADE; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-22, 2); ctx.quadraticCurveTo(0, 10, 22, 2); ctx.stroke();
    // Vorne hängendes Ende mit Fransen, darüber der Knoten
    ctx.strokeStyle = edge; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(9, 5); ctx.lineTo(17, 4); ctx.quadraticCurveTo(18.5, 8.5, 19, 11.6);
    ctx.lineTo(10.5, 12.2); ctx.quadraticCurveTo(10, 8.5, 9, 5); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = SHADE; ctx.beginPath(); ctx.moveTo(14, 6); ctx.quadraticCurveTo(14.8, 8.5, 14.8, 11.4); ctx.stroke();
    ctx.strokeStyle = edge; ctx.lineWidth = 1;
    ctx.beginPath();
    for (const t of [0.12, 0.38, 0.62, 0.88]) { const x = 10.5 + t * 8.5, y = 12.2 - t * 0.6; ctx.moveTo(x, y); ctx.lineTo(x, y + 1.4); }
    ctx.stroke();
    ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.ellipse(13, 3.5, 5, 3.8, -0.15, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.restore();
  },
};
