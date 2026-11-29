import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#9c6534', EDGE = '#45270e', STITCH = '#e3c08a';

/** Offene Lederweste: zwei spitz zulaufende Vorderteile mit V-Öffnung, Ziernaht, Brusttaschen und Fransensaum; symmetrisch, die Körpermitte bleibt frei. */
export const cowboyvest: SkinPart = {
  id: 'cowboyvest', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    for (const s of [-1, 1]) {
      // Vorderteil: oben am Ausschnitt schmal, unten zur Mitte gerundet
      ctx.fillStyle = fill; ctx.strokeStyle = edge; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(s * 42, -2); ctx.lineTo(s * 9, -2); ctx.lineTo(s * 3, 36); ctx.lineTo(s * 20, 31); ctx.lineTo(s * 42, 31); ctx.closePath();
      ctx.fill();
      ctx.beginPath(); ctx.moveTo(s * 9, -2); ctx.lineTo(s * 3, 36); ctx.lineTo(s * 20, 31); ctx.lineTo(s * 42, 31); ctx.stroke();
      // Fransen
      ctx.lineWidth = 1.3; ctx.beginPath();
      for (let x = 22; x <= 41; x += 4) { ctx.moveTo(s * x, 31); ctx.lineTo(s * (x - 1), 36); }
      ctx.stroke();
      // Ziernaht und Brusttasche
      ctx.strokeStyle = STITCH; ctx.lineWidth = 1; ctx.setLineDash([2, 2]);
      ctx.beginPath(); ctx.moveTo(s * 12.5, 1); ctx.lineTo(s * 7, 31); ctx.lineTo(s * 19, 27.5); ctx.lineTo(s * 40, 27.5); ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = edge; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(s * 16, 12); ctx.lineTo(s * 27, 12); ctx.stroke();
    }
    ctx.restore();
  },
};
