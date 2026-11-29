import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#3f7a2e', EDGE = '#1d3d14', BELT = '#6b4423', BELT_EDGE = '#2e1c0c', BUCKLE = '#d9b44a', LACE = '#e8d9a8';

/** Grüne Tunika mit geschnürtem V-Ausschnitt, braunem Gürtel und gezacktem Saum; symmetrisch, tiefer Ausschnitt lässt das Gesicht frei. */
export const robinhoodtunic: SkinPart = {
  id: 'robinhoodtunic', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // Tunika mit gezacktem Saum
    ctx.fillStyle = fill; ctx.strokeStyle = edge; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(-42, -2); ctx.lineTo(42, -2); ctx.lineTo(42, 38);
    for (let x = 42; x > -42; x -= 12) { ctx.lineTo(x - 6, 43); ctx.lineTo(x - 12, 38); }
    ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(41, 38);
    for (let x = 42; x > -42; x -= 12) { ctx.lineTo(x - 6, 43); ctx.lineTo(Math.max(x - 12, -41), 38); }
    ctx.stroke();
    // V-Ausschnitt mit Schnürung
    ctx.beginPath(); ctx.moveTo(-9, -2); ctx.lineTo(0, 14); ctx.lineTo(9, -2); ctx.stroke();
    ctx.strokeStyle = LACE; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-5, 3); ctx.lineTo(4, 7); ctx.moveTo(5, 3); ctx.lineTo(-4, 7); ctx.moveTo(-3, 8); ctx.lineTo(2, 11); ctx.stroke();
    // Gürtel mit Schnalle
    ctx.fillStyle = BELT; ctx.strokeStyle = BELT_EDGE; ctx.lineWidth = 1.2;
    ctx.fillRect(-42, 24, 84, 6);
    ctx.beginPath(); ctx.moveTo(-42, 24); ctx.lineTo(42, 24); ctx.moveTo(-42, 30); ctx.lineTo(42, 30); ctx.stroke();
    ctx.fillStyle = BUCKLE; ctx.strokeStyle = '#7a5a14';
    ctx.beginPath(); ctx.roundRect(-5, 23, 10, 8, 1.5); ctx.fill(); ctx.stroke();
    ctx.fillStyle = BELT; ctx.fillRect(-2.5, 25.5, 5, 3);
    ctx.restore();
  },
};
