import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#c9a46a', EDGE = '#5e4020', ACCENT = '#9a3f2c', SHIRT = '#fbfaf6';

/** Karomuster auf den Stoff zeichnen; der aktuelle Pfad begrenzt das Muster. */
function checks(ctx: CanvasRenderingContext2D, edge: string, y0: number, y1: number): void {
  ctx.save(); ctx.clip();
  ctx.lineWidth = 0.9; ctx.strokeStyle = edge;
  ctx.beginPath();
  for (let x = -42; x <= 42; x += 6) { ctx.moveTo(x, y0); ctx.lineTo(x, y1); }
  for (let y = y0; y <= y1; y += 6) { ctx.moveTo(-42, y); ctx.lineTo(42, y); }
  ctx.stroke();
  ctx.lineWidth = 1.2; ctx.strokeStyle = ACCENT;
  ctx.beginPath();
  for (let x = -39; x <= 42; x += 12) { ctx.moveTo(x, y0); ctx.lineTo(x, y1); }
  for (let y = y0 + 3; y <= y1; y += 12) { ctx.moveTo(-42, y); ctx.lineTo(42, y); }
  ctx.stroke();
  ctx.restore();
}

/** Karierter Detektivmantel mit kurzem Schulterumhang, Kragen und doppelter Knopfreihe; symmetrisch, der Ausschnitt hält das Gesicht frei. */
export const checkedcoat: SkinPart = {
  id: 'checkedcoat', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // Mantel
    ctx.beginPath(); ctx.rect(-42, -2, 84, 46); ctx.fillStyle = fill; ctx.fill();
    checks(ctx, edge, -2, 44);
    // Hemd im Ausschnitt
    ctx.fillStyle = SHIRT; ctx.beginPath(); ctx.moveTo(-10, -2); ctx.lineTo(10, -2); ctx.lineTo(0, 12); ctx.closePath(); ctx.fill();
    // Doppelte Knopfreihe
    ctx.fillStyle = edge;
    for (const y of [26, 34]) for (const x of [-5, 5]) { ctx.beginPath(); ctx.arc(x, y, 1.6, 0, Math.PI * 2); ctx.fill(); }
    ctx.strokeStyle = edge; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(0, 12); ctx.lineTo(0, 44); ctx.stroke();
    // Schulterumhang mit Kragen
    const cape = (): void => {
      ctx.beginPath(); ctx.moveTo(-42, -2); ctx.lineTo(-10, -2); ctx.lineTo(-2, 12); ctx.lineTo(-3, 18); ctx.quadraticCurveTo(-24, 22, -42, 18); ctx.closePath();
      ctx.moveTo(42, -2); ctx.lineTo(10, -2); ctx.lineTo(2, 12); ctx.lineTo(3, 18); ctx.quadraticCurveTo(24, 22, 42, 18); ctx.closePath();
    };
    cape(); ctx.fillStyle = fill; ctx.fill();
    checks(ctx, edge, -2, 24);
    cape(); ctx.strokeStyle = edge; ctx.lineWidth = 1.8; ctx.stroke(); ctx.lineWidth = 1.3;
    ctx.fillStyle = fill;
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(s * 10, -2); ctx.lineTo(s * 19, -2); ctx.lineTo(s * 13, 7); ctx.lineTo(s * 4, 5); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  },
};
