import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#23262d', EDGE = '#5a616d', PANEL = '#1fb8c4', PANEL_EDGE = '#0d5f66', ZIP = '#c9ced4';

/** Neopren-Surfanzug: Anzug in Variantenfarbe, feste türkise Seitenteile mit Flachnaht, Halsmanschette und Brustreißverschluss. Symmetrisch, kein `facing`. */
export const wetsuit: SkinPart = {
  id: 'wetsuit', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // Anzug
    ctx.fillStyle = fill; ctx.fillRect(-42, -2, 84, 46);
    // Seitenteile mit Flachnaht
    for (const s of [-1, 1]) {
      ctx.fillStyle = PANEL;
      ctx.beginPath(); ctx.moveTo(s * 15, -2); ctx.quadraticCurveTo(s * 28, 18, s * 20, 44);
      ctx.lineTo(s * 42, 44); ctx.lineTo(s * 42, -2); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = PANEL_EDGE; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(s * 15, -2); ctx.quadraticCurveTo(s * 28, 18, s * 20, 43); ctx.stroke();
      ctx.strokeStyle = edge; ctx.lineWidth = 0.9; ctx.setLineDash([2, 2]);
      ctx.beginPath(); ctx.moveTo(s * 12, -2); ctx.quadraticCurveTo(s * 25, 18, s * 17, 43); ctx.stroke();
      ctx.setLineDash([]);
    }
    // Halsmanschette
    ctx.fillStyle = edge;
    ctx.beginPath(); ctx.moveTo(-16, -2); ctx.lineTo(16, -2); ctx.quadraticCurveTo(0, 6, -16, -2); ctx.fill();
    // Brustreißverschluss, Zipper am Ende (liegt in der Füllfläche, ändert die Spiegelmaske nicht)
    ctx.strokeStyle = ZIP; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-10, 9); ctx.quadraticCurveTo(0, 12, 10, 9); ctx.stroke();
    ctx.fillStyle = ZIP; ctx.beginPath(); ctx.roundRect(9, 7.5, 6, 3.4, 1.2); ctx.fill();
    ctx.restore();
  },
};
