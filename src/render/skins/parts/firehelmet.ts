import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#d6342c', EDGE = '#6e1712', SHIELD = '#f4c64e', SHIELD_EDGE = '#8a6015';

/**
 * Feuerwehrhelm in Dreiviertelansicht: Kuppel mit Rippen und Kamm, lange Nackenkrempe hinten und Messingschild vorn
 * (+x auf Seite 0, −x auf Seite 1 über `PartFrame.facing`); Kamm und Rippen laufen zur Blickseite. Die Kuppel sitzt auf
 * dem Kopf, die Krempe vorne bleibt über den Augen.
 */
export const firehelmet: SkinPart = {
  id: 'firehelmet',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true);
    // Krempe: vorn kurz, hinten lang und über den Nacken abfallend
    ctx.beginPath(); ctx.moveTo(-39, 16); ctx.quadraticCurveTo(-33, 8, -21, 6.5); ctx.lineTo(20, 5);
    ctx.quadraticCurveTo(28, 6, 30, 10); ctx.quadraticCurveTo(2, 9, -39, 16); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Kuppel
    ctx.beginPath(); ctx.moveTo(-23, 10); ctx.bezierCurveTo(-25, -12, -9, -18, 2, -18); ctx.bezierCurveTo(13, -18, 24, -11, 22, 7);
    ctx.quadraticCurveTo(0, 9, -23, 10); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Rippen und Kamm, zur Blickseite versetzt
    ctx.lineWidth = 1.4; ctx.beginPath();
    ctx.moveTo(-15, 9); ctx.quadraticCurveTo(-13, -6, -3, -16); ctx.moveTo(8, 7); ctx.quadraticCurveTo(10, -6, 7, -16);
    ctx.stroke();
    ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-14, -11); ctx.quadraticCurveTo(0, -22, 15, -13); ctx.stroke();
    // Messingschild vorn
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(12, 6); ctx.lineTo(11.5, -6); ctx.quadraticCurveTo(16.5, -12, 21.5, -6); ctx.lineTo(21, 5.5); ctx.quadraticCurveTo(16.5, 7.5, 12, 6); ctx.closePath();
    fillStroke(ctx, SHIELD, SHIELD_EDGE);
    ctx.beginPath(); ctx.arc(16.5, 0, 2.6, 0, Math.PI * 2); fillStroke(ctx, fill, SHIELD_EDGE);
    ctx.restore();
  },
};
