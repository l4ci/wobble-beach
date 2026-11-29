import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#fbe7a1', EDGE = '#c9a24a';
const PINK = '#f48fb8', PINK_EDGE = '#b8517c', BLUE = '#8cc8f0', BLUE_EDGE = '#3f84b8', MINT = '#9be3b4';

/**
 * Osterei-Kostüm: eine bemalte Eierschale um den Körper, oben als gezackter Bruchrand (der Wobbel schlüpft heraus).
 * Rosa Zickzackband, hellblaue Welle und Tupfen; das Muster folgt der Blickrichtung (`facing`), damit beide Seiten Spiegelbilder sind. Der
 * Bruchrand bleibt unter dem Gesicht.
 */
export const eastereggcostume: SkinPart = {
  id: 'eastereggcostume', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // Schale mit gezacktem Bruchrand oben
    const crack: readonly (readonly [number, number])[] = [[-42, 2], [-35, -3], [-28, 3], [-20, -3], [-12, 3], [-4, -3], [4, 3], [12, -3], [20, 3], [28, -3], [35, 3], [42, -2]];
    ctx.beginPath(); ctx.moveTo(-42, 44);
    for (const [x, y] of crack) ctx.lineTo(x, y);
    ctx.lineTo(42, 44); ctx.closePath();
    ctx.fillStyle = fill; ctx.fill();
    ctx.save(); ctx.clip();
    // Rosa Zickzackband
    ctx.beginPath(); ctx.moveTo(-44, 12);
    for (let x = -44; x <= 44; x += 8) { ctx.lineTo(x + 4, 8); ctx.lineTo(x + 8, 12); }
    ctx.lineTo(44, 20);
    for (let x = 44; x >= -44; x -= 8) { ctx.lineTo(x - 4, 16); ctx.lineTo(x - 8, 20); }
    ctx.closePath();
    ctx.fillStyle = PINK; ctx.strokeStyle = PINK_EDGE; ctx.lineWidth = 1; ctx.fill(); ctx.stroke();
    // Hellblaue Welle
    ctx.beginPath(); ctx.moveTo(-44, 28);
    for (let x = -44; x < 44; x += 12) ctx.quadraticCurveTo(x + 6, 23, x + 12, 28);
    ctx.lineTo(44, 33);
    for (let x = 44; x > -44; x -= 12) ctx.quadraticCurveTo(x - 6, 28, x - 12, 33);
    ctx.closePath();
    ctx.fillStyle = BLUE; ctx.strokeStyle = BLUE_EDGE; ctx.fill(); ctx.stroke();
    // Tupfen
    ctx.fillStyle = MINT;
    for (const [x, y] of [[-26, 3], [-8, 4], [10, 4], [28, 3], [-18, 38], [0, 39], [18, 38]] as const) {
      ctx.beginPath(); ctx.arc(x, y, 2.2, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    // Bruchrand nachziehen
    ctx.strokeStyle = edge; ctx.lineWidth = 1.4;
    ctx.beginPath(); crack.forEach(([x, y], k) => (k === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y))); ctx.stroke();
    ctx.restore();
  },
};
