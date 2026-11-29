import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#c8263a', EDGE = '#7c1322', GREEN = '#1f7a3e', WHITE = '#fbf7ee', RIB = '#a51d2f';

/**
 * Weihnachtspullover: roter Strickpullover mit geripptem Kragen und Bund, grünes Band mit weißen Schneeflocken und
 * Zickzackreihen darüber und darunter, vorne ein kleiner Tannenbaum. Das Muster folgt der Blickrichtung (`facing`),
 * damit beide Seiten Spiegelbilder sind; der Ausschnitt bleibt unter dem Gesicht.
 */
export const christmassweater: SkinPart = {
  id: 'christmassweater', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = fill; ctx.fillRect(-42, -2, 84, 46);
    // Grünes Band mit Schneeflocken
    ctx.fillStyle = GREEN; ctx.fillRect(-42, 12, 84, 13);
    ctx.strokeStyle = WHITE; ctx.lineWidth = 1.1;
    ctx.beginPath();
    for (const x of [-33, -15, 21, 37]) {
      for (let k = 0; k < 3; k++) {
        const a = (k * Math.PI) / 3, dx = Math.cos(a) * 4, dy = Math.sin(a) * 4;
        ctx.moveTo(x - dx, 18.5 - dy); ctx.lineTo(x + dx, 18.5 + dy);
      }
    }
    ctx.stroke();
    // Tannenbaum vorne im Band
    ctx.fillStyle = WHITE;
    ctx.beginPath(); ctx.moveTo(3, 23); ctx.lineTo(8, 13.5); ctx.lineTo(13, 23); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffd23b'; ctx.beginPath(); ctx.arc(8, 13.5, 1.5, 0, Math.PI * 2); ctx.fill();
    // Zickzackreihen über und unter dem Band
    ctx.strokeStyle = WHITE; ctx.lineWidth = 1.4;
    for (const y of [8, 29]) {
      ctx.beginPath(); ctx.moveTo(-42, y);
      for (let x = -42; x < 42; x += 6) { ctx.lineTo(x + 3, y - 2.5); ctx.lineTo(x + 6, y); }
      ctx.stroke();
    }
    // Rippenbund unten und Kragen
    ctx.fillStyle = RIB; ctx.fillRect(-42, 36, 84, 8);
    ctx.strokeStyle = edge; ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = -40; x <= 40; x += 4) { ctx.moveTo(x, 37); ctx.lineTo(x, 44); }
    ctx.stroke();
    ctx.fillStyle = RIB; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-24, -2); ctx.quadraticCurveTo(0, 8, 24, -2); ctx.lineTo(24, -6); ctx.lineTo(-24, -6); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-24, -2); ctx.quadraticCurveTo(0, 8, 24, -2); ctx.stroke();
    ctx.restore();
  },
};
