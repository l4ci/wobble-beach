import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#9aa5b1', EDGE = '#46505c', SHINE = '#eef2f6';

/** Brustpanzer aus Stahl: gewölbte Platte mit Mittelgrat, Halsrand, Nieten und Bauchreifen; symmetrisch, tiefer Halsrand lässt das Gesicht frei. */
export const knightarmor: SkinPart = {
  id: 'knightarmor', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = fill; ctx.strokeStyle = edge;
    // Platte
    ctx.fillRect(-42, -2, 84, 46);
    // Halsrand
    ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(-22, -1); ctx.quadraticCurveTo(0, 7, 22, -1); ctx.stroke();
    // Mittelgrat und Glanz
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(0, 4); ctx.lineTo(0, 28); ctx.stroke();
    ctx.strokeStyle = SHINE; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(-6, 8); ctx.quadraticCurveTo(-14, 16, -12, 24); ctx.stroke();
    // Bauchreifen
    ctx.strokeStyle = edge; ctx.lineWidth = 1.4;
    for (const y of [29, 35, 41]) { ctx.beginPath(); ctx.moveTo(-42, y + 2); ctx.quadraticCurveTo(0, y - 3, 42, y + 2); ctx.stroke(); }
    // Nieten an den Schultern
    ctx.fillStyle = edge;
    for (const x of [-28, 28]) for (const y of [4, 12]) { ctx.beginPath(); ctx.arc(x, y, 1.6, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  },
};
