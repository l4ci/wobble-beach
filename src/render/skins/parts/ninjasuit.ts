import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#26232c', EDGE = '#6a6577', INNER = '#141218';

/** Ninja-Anzug: dunkle Wickeljacke mit gekreuztem Kragen und Gürtelschärpe; der Knoten sitzt hinten über `facing`, das Gesicht bleibt frei. */
export const ninjasuit: SkinPart = {
  id: 'ninjasuit', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // Anzug; tiefer Ausschnitt hält das Gesicht frei
    ctx.fillStyle = fill; ctx.fillRect(-42, -2, 84, 46);
    // Unterhemd im Ausschnitt
    ctx.fillStyle = INNER;
    ctx.beginPath(); ctx.moveTo(-13, -2); ctx.lineTo(13, -2); ctx.lineTo(0, 12); ctx.closePath(); ctx.fill();
    // Gekreuzter Kragen: rechte Bahn über der linken
    ctx.fillStyle = fill; ctx.strokeStyle = edge; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(-13, -2); ctx.lineTo(-18, -2); ctx.lineTo(5, 19); ctx.lineTo(9, 19); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(13, -2); ctx.lineTo(18, -2); ctx.lineTo(-5, 19); ctx.lineTo(-9, 19); ctx.closePath(); ctx.fill(); ctx.stroke();
    // Schärpe
    ctx.fillStyle = edge; ctx.strokeStyle = INNER; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.rect(-42, 18, 84, 6); ctx.fill(); ctx.stroke();
    // Knoten mit Enden auf der Rückseite
    ctx.scale(f.facing, 1);
    ctx.beginPath(); ctx.moveTo(-24, 24); ctx.lineTo(-29, 34); ctx.lineTo(-25, 35); ctx.lineTo(-21, 25);
    ctx.moveTo(-20, 24); ctx.lineTo(-18, 35); ctx.lineTo(-14, 34); ctx.lineTo(-17, 24); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.rect(-24, 17, 7, 8); ctx.fill(); ctx.stroke();
    ctx.restore();
  },
};
