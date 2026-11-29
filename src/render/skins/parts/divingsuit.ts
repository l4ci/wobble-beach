import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#cdbb8e', EDGE = '#6f603e', BRASS = '#c9963e', BRASS_EDGE = '#6b4a14', BELT = '#4a3420';

/** Taucheranzug aus Segeltuch: Messing-Schulterplatte mit Bolzen, Nähte und Bleigürtel; symmetrisch, tiefer Halsrand lässt das Gesicht frei. */
export const divingsuit: SkinPart = {
  id: 'divingsuit', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // Anzug
    ctx.fillStyle = fill; ctx.fillRect(-42, -2, 84, 46);
    // Nähte
    ctx.strokeStyle = edge; ctx.lineWidth = 1.2; ctx.setLineDash([3, 2]);
    ctx.beginPath(); ctx.moveTo(-20, 12); ctx.lineTo(-24, 44); ctx.moveTo(20, 12); ctx.lineTo(24, 44); ctx.stroke();
    ctx.setLineDash([]);
    // Bleigürtel mit Gewichten
    ctx.fillStyle = BELT; ctx.fillRect(-42, 28, 84, 6);
    ctx.fillStyle = '#7d858f'; ctx.strokeStyle = '#3c4249'; ctx.lineWidth = 1;
    for (const x of [-30, -12, 6, 24]) { ctx.beginPath(); ctx.roundRect(x, 26, 6, 10, 1); ctx.fill(); ctx.stroke(); }
    // Messing-Schulterplatte
    ctx.fillStyle = BRASS; ctx.strokeStyle = BRASS_EDGE; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-42, -2); ctx.lineTo(42, -2); ctx.lineTo(42, 6); ctx.quadraticCurveTo(0, 18, -42, 6); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#f3d58c';
    for (const x of [-30, -15, 0, 15, 30]) { ctx.beginPath(); ctx.arc(x, 4 + (1 - (x / 42) ** 2) * 3.5, 1.5, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  },
};
