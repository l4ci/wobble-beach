import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#2b2b33', EDGE = '#0c0c10', GOLD = '#f4c64e', GOLD_EDGE = '#8a6015', LACE = '#c0392b';

/**
 * Samurai-Kabuto in Dreiviertelansicht: lackierte Kuppel, Schirm und goldener Hörnerkamm sitzen vorne (+x auf Seite 0,
 * −x auf Seite 1 über `PartFrame.facing`), der Nackenschutz aus geschnürten Lamellen hängt hinten tief über den Kopf.
 * Das Gesicht bleibt frei.
 */
export const kabuto: SkinPart = {
  id: 'kabuto',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 1.8);
    // Hörnerkamm (Kuwagata) über der Stirn
    ctx.save(); ctx.translate(8, 0);
    ctx.beginPath(); ctx.moveTo(-3, -14); ctx.bezierCurveTo(-10, -22, -18, -30, -15, -40); ctx.bezierCurveTo(-12, -30, -5, -24, 0, -18);
    ctx.bezierCurveTo(5, -24, 12, -30, 15, -40); ctx.bezierCurveTo(18, -30, 10, -22, 3, -14); ctx.closePath();
    fillStroke(ctx, GOLD, GOLD_EDGE);
    ctx.restore();
    // Nackenschutz (Shikoro) hinten: ausgestellte Lamellen, die der Kopfform folgen, mit roter Schnürung
    ctx.beginPath(); ctx.moveTo(-4, 5); ctx.quadraticCurveTo(-15, 6, -23, 2); ctx.lineTo(-35, 12);
    ctx.quadraticCurveTo(-22, 17, -9, 15); ctx.quadraticCurveTo(-6, 10, -4, 5); ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.lineWidth = 1.3;
    for (const t of [0.35, 0.7]) {
      ctx.strokeStyle = LACE; ctx.beginPath();
      ctx.moveTo(-4 - 5 * t, 5 + 10 * t); ctx.quadraticCurveTo(-15 - 5 * t, 6 + 11 * t, -23 - 12 * t, 2 + 10 * t); ctx.stroke();
    }
    ctx.strokeStyle = edge; ctx.lineWidth = 1.8;
    // Kuppel (Hachi) mit Nietreihen, nach vorne versetzt
    ctx.beginPath(); ctx.moveTo(-23, 4); ctx.bezierCurveTo(-24, -15, -10, -21, 1, -21); ctx.bezierCurveTo(12, -21, 24, -15, 23, 4);
    ctx.quadraticCurveTo(0, 7, -23, 4); ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.lineWidth = 1.2; ctx.beginPath();
    for (const x of [-12, 0, 12]) { ctx.moveTo(x * 1.4 + 5, 4); ctx.quadraticCurveTo(x * 1.1 + 4, -12, x * 0.4 + 2, -20); }
    ctx.stroke();
    // Schirm (Mabizashi) vorne mit Goldkante
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(-8, 4); ctx.quadraticCurveTo(12, 0, 31, 4); ctx.lineTo(31, 8); ctx.quadraticCurveTo(12, 5, -8, 8); ctx.closePath();
    fillStroke(ctx, fill, GOLD_EDGE);
    // Zierscheibe vorn
    ctx.beginPath(); ctx.arc(8, -10, 4, 0, Math.PI * 2); fillStroke(ctx, GOLD, GOLD_EDGE);
    ctx.restore();
  },
};
