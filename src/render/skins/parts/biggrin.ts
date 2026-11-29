import type { PartFrame, SkinPart } from '../types';
import { fillStroke } from './hat';
import { LIPSTICK_BASE } from './lipstick';

// Koordinaten am Mund-Anker: 12 px unter der Augenlinie. Breites Grinsen in x ±15, y 0…11. Die undurchsichtigen Lippen
// samt Zahnreihe decken jeden gezeichneten Standardmund ab (neutral, Sprung, Smash, verloren, Jubel liegen in y 0…8).
// Variantenfarbe gilt für Lippen und Kontur, die Zähne bleiben weiß. Symmetrisch, braucht kein `facing`.
const TEETH = '#ffffff';

export const biggrin: SkinPart = {
  id: 'biggrin',
  anchor: 'mouth', swatch: LIPSTICK_BASE.fill,
  draw(ctx: CanvasRenderingContext2D, f: PartFrame) {
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale, f.scale);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 1.2;
    const fill = f.tint?.fill ?? LIPSTICK_BASE.fill, edge = f.tint?.edge ?? LIPSTICK_BASE.edge;
    // Lippenring.
    ctx.beginPath(); ctx.moveTo(-15, 0); ctx.quadraticCurveTo(0, 2, 15, 0); ctx.quadraticCurveTo(0, 21, -15, 0); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Zahnreihe im Innern: weiß, mit Fugen und Kieferlinie.
    const teeth = () => { ctx.beginPath(); ctx.moveTo(-12.5, 1.6); ctx.quadraticCurveTo(0, 3.4, 12.5, 1.6); ctx.quadraticCurveTo(0, 15, -12.5, 1.6); ctx.closePath(); };
    teeth(); ctx.fillStyle = TEETH; ctx.fill();
    ctx.save(); teeth(); ctx.clip();
    ctx.strokeStyle = edge; ctx.lineWidth = 0.7;
    ctx.beginPath();
    for (const x of [-8, -4, 0, 4, 8]) { ctx.moveTo(x, 0); ctx.lineTo(x, 12); }
    ctx.moveTo(-13, 5.4); ctx.lineTo(13, 5.4);
    ctx.stroke();
    ctx.restore();
    teeth(); ctx.lineWidth = 0.9; ctx.strokeStyle = edge; ctx.stroke();
    ctx.restore();
  },
};
