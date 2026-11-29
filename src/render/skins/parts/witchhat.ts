import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#2f2a3d', EDGE = '#0f0c14', SHINE = '#4c4562';
const BAND = '#8a3fc4', BAND_EDGE = '#4a1d70', BUCKLE = '#f2c23a', BUCKLE_EDGE = '#8a6414';

/**
 * Hexenhut zu Halloween: schwarzer, hoher Spitzhut mit eingeknickter, nach hinten fallender Spitze, breite flache Krempe
 * (an den Seiten auf dem Kopf, vorne leicht hochgezogen, damit die Augen frei bleiben), lila Band mit goldener
 * Viereckschnalle vorne (+x auf Seite 0, −x auf Seite 1 über `PartFrame.facing`). Anders als `wizard`: schwarz,
 * Schnalle statt Stern, geknickte statt gebogene Spitze.
 */
export const witchhat: SkinPart = {
  id: 'witchhat',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    beginHat(ctx, f, true, 1.6);
    // Kegel mit eingeknickter Spitze nach hinten
    ctx.beginPath(); ctx.moveTo(-16, 5);
    ctx.bezierCurveTo(-14, -10, -9, -19, -6, -26); ctx.lineTo(-11, -32); ctx.lineTo(-21, -38);
    ctx.lineTo(-7, -35); ctx.quadraticCurveTo(-3, -33, -1, -28);
    ctx.bezierCurveTo(6, -18, 13, -8, 16, 5); ctx.quadraticCurveTo(0, 8, -16, 5); ctx.closePath();
    fillStroke(ctx, FILL, EDGE);
    // Knickfalten und Glanzlinie
    ctx.strokeStyle = SHINE; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-6, -26); ctx.lineTo(-1, -28); ctx.moveTo(4, -16); ctx.quadraticCurveTo(9, -8, 11, 0); ctx.stroke();
    // Band
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-15, -3); ctx.quadraticCurveTo(0, 0, 14.6, -3); ctx.lineTo(16, 5); ctx.quadraticCurveTo(0, 8, -16, 5); ctx.closePath();
    fillStroke(ctx, BAND, BAND_EDGE);
    // Viereckschnalle vorne
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.rect(4, -3, 8, 8); fillStroke(ctx, BUCKLE, BUCKLE_EDGE);
    ctx.beginPath(); ctx.rect(6.5, -0.5, 3, 3); fillStroke(ctx, BAND, BUCKLE_EDGE);
    // Breite Krempe: an den Seiten auf dem Kopf, vorne leicht hochgezogen
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-37, 11); ctx.quadraticCurveTo(-31, 4.5, -16, 5); ctx.quadraticCurveTo(0, 8, 16, 4.5);
    ctx.quadraticCurveTo(31, 1, 38, 4.5); ctx.quadraticCurveTo(30, 9, 16, 9); ctx.quadraticCurveTo(0, 12.5, -16, 12);
    ctx.quadraticCurveTo(-30, 15.5, -37, 11); ctx.closePath();
    fillStroke(ctx, FILL, EDGE);
    ctx.strokeStyle = SHINE; ctx.lineWidth = 0.9;
    ctx.beginPath(); ctx.moveTo(-32, 10); ctx.quadraticCurveTo(-24, 7.5, -16, 8.5); ctx.quadraticCurveTo(0, 10.5, 16, 7); ctx.quadraticCurveTo(26, 5, 33, 5.5); ctx.stroke();
    ctx.restore();
  },
};
