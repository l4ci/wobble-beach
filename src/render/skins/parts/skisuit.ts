import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';

const FILL = '#2aa7d8', EDGE = '#145e80', BLOCK = '#f25c8a', BLOCK_EDGE = '#a12e57', WHITE = '#f8fbff';
const ZIP = '#e9edf2', PASS = '#ffd23b', PASS_EDGE = '#8a6414';

/**
 * Skianzug im Winter: wattierter Anzug mit gebogenen Steppnähten, schräger pinker Farbblock mit weißem Streifen über
 * der Brust, Stehkragen, Reißverschluss mit Skipass-Anhänger zur Blickseite. Das Muster folgt der Blickrichtung
 * (`facing`), damit beide Seiten Spiegelbilder sind; der Kragen bleibt unter dem Gesicht.
 */
export const skisuit: SkinPart = {
  id: 'skisuit', anchor: 'body', swatch: FILL, clipToBody: true,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f); ctx.scale(f.facing, 1);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = fill; ctx.fillRect(-42, -2, 84, 46);
    // Schräger Farbblock mit weißem Streifen
    ctx.fillStyle = BLOCK;
    ctx.beginPath(); ctx.moveTo(-42, -2); ctx.lineTo(42, -2); ctx.lineTo(42, 4); ctx.lineTo(-42, 20); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = WHITE; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(40, 6.8); ctx.lineTo(-40, 22.1); ctx.stroke();
    ctx.strokeStyle = BLOCK_EDGE; ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(40, 4.4); ctx.lineTo(-40, 19.6); ctx.stroke();
    // Steppnähte, nach unten gewölbt
    ctx.strokeStyle = edge; ctx.lineWidth = 1;
    ctx.beginPath();
    for (const y of [28, 36]) { ctx.moveTo(-40, y - 2); ctx.quadraticCurveTo(0, y + 3, 40, y - 2); }
    ctx.stroke();
    // Reißverschluss mit Skipass
    ctx.strokeStyle = ZIP; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(8, -2); ctx.lineTo(8, 44); ctx.stroke();
    ctx.strokeStyle = edge; ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(8, 8); ctx.lineTo(13, 14); ctx.stroke();
    ctx.fillStyle = PASS; ctx.strokeStyle = PASS_EDGE; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(11, 14, 8, 6, 1); ctx.fill(); ctx.stroke();
    // Stehkragen
    ctx.fillStyle = fill; ctx.strokeStyle = edge; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-24, -6); ctx.lineTo(24, -6); ctx.lineTo(24, -1); ctx.quadraticCurveTo(0, 6, -24, -1); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
  },
};
