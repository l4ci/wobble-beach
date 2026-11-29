import type { SkinPart } from '../types';

const LENS = '#1b1b22', GLINT = '#9a9aa6';

function lens(ctx: CanvasRenderingContext2D, cx: number, ink: string, glass: string): void {
  ctx.beginPath(); ctx.roundRect(cx - 7, -7, 14, 10, 4);
  ctx.fillStyle = glass; ctx.fill();
  ctx.strokeStyle = ink; ctx.lineWidth = 1.4; ctx.stroke();
}

/** Sonnenbrille am Augenlinien-Anker; zwei dunkle Gläser, Steg, Bügel, grauer Glanzstrich. Bügel zeigt über `PartFrame.facing` nach hinten (−x auf Seite 0, +x auf Seite 1). */
export const sunglasses: SkinPart = {
  id: 'sunglasses',
  anchor: 'eye-line', swatch: LENS,
  draw(ctx, f) {
    const ink = f.tint?.edge ?? f.palette.line, glass = f.tint?.fill ?? LENS;
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot); ctx.scale(f.scale * f.facing, f.scale);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    lens(ctx, -8, ink, glass); lens(ctx, 8, ink, glass);
    ctx.beginPath(); ctx.moveTo(-1, -4); ctx.lineTo(1, -4); ctx.strokeStyle = ink; ctx.lineWidth = 1.4; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-15, -4); ctx.lineTo(-21, -6); ctx.stroke();
    // Glanzstrich bleibt bei x −12…−9 und spiegelt mit `facing` mit (bewusst, Glanz sitzt am Glas, nicht am Bügel).
    ctx.beginPath(); ctx.moveTo(-12, -5); ctx.lineTo(-9, -5); ctx.strokeStyle = GLINT; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.restore();
  },
};
