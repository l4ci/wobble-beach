import { wrapBand } from '../wrap-band';
import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';
import { fillStroke } from './hat';
import { SAND, SAND_EDGE, SAND_GRAIN, TOY_RED, TOY_RED_EDGE } from './sandcastlehat';

const RIM = '#f0645a', HANDLE = '#2f7fd6', HANDLE_EDGE = '#143f85', BLADE = '#2f7fd6', BLADE_EDGE = '#143f85';
const GRIP = '#f2c230', GRIP_EDGE = '#8a6200';

/**
 * Eimer-und-Schaufel-Gürtel: schmaler Gurt in Sandfarbe um die Taille, an der Blickseite hängt ein roter Spielzeugeimer
 * mit Henkel und etwas Sand, an der anderen Seite steckt eine blaue Spielzeugschaufel mit gelbem Griff. Gerichtet über
 * `facing` (+x Eimer vorn auf Seite 0); der Gurt folgt der Körperkontur. Rot und Sand teilen sich mit dem Sandburghut.
 */
export const bucketspadebelt: SkinPart = {
  id: 'bucketspadebelt',
  anchor: 'body', swatch: TOY_RED,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? TOY_RED, edge = f.tint?.edge ?? TOY_RED_EDGE;
    ctx.save(); applyBodyTransform(ctx, f);
    ctx.lineWidth = 1.2; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // Gurt
    ctx.fillStyle = SAND; ctx.strokeStyle = SAND_EDGE;
    wrapBand(ctx, f, 3, 8, 24);
    ctx.scale(f.facing, 1);
    // Schaufel an der Rückseite: Stiel hinter dem Gurt, Blatt nach unten
    ctx.save(); ctx.translate(-15, 5.5); ctx.rotate(0.32);
    ctx.beginPath(); ctx.roundRect(-1.3, -11, 2.6, 13, 1.2); fillStroke(ctx, GRIP, GRIP_EDGE);
    ctx.beginPath(); ctx.roundRect(-3.2, -13.5, 6.4, 3, 1.4); fillStroke(ctx, GRIP, GRIP_EDGE);
    ctx.beginPath(); ctx.moveTo(-4.2, 2); ctx.lineTo(4.2, 2); ctx.lineTo(3.8, 10); ctx.quadraticCurveTo(0, 14.5, -3.8, 10); ctx.closePath();
    fillStroke(ctx, BLADE, BLADE_EDGE);
    ctx.restore();
    // Schlaufe über dem Schaufelstiel
    ctx.beginPath(); ctx.rect(-18, 2.6, 5, 6); fillStroke(ctx, SAND, SAND_EDGE);
    // Eimer an der Blickseite: Henkel am Gurt, konischer Körper, heller Rand, Sand oben
    ctx.save(); ctx.translate(16, 3); ctx.scale(1.15, 1.15);
    ctx.beginPath(); ctx.moveTo(-6, 6); ctx.quadraticCurveTo(0, -3, 6, 6);
    ctx.strokeStyle = HANDLE_EDGE; ctx.lineWidth = 2.4; ctx.stroke();
    ctx.strokeStyle = HANDLE; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.ellipse(0, 6.4, 6.6, 1.6, 0, 0, Math.PI * 2); fillStroke(ctx, SAND, SAND_EDGE);
    ctx.beginPath(); ctx.moveTo(-6.8, 6.6); ctx.lineTo(-5, 17); ctx.quadraticCurveTo(0, 18.4, 5, 17); ctx.lineTo(6.8, 6.6);
    ctx.quadraticCurveTo(0, 8.6, -6.8, 6.6); ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.beginPath(); ctx.moveTo(-6.8, 6.6); ctx.quadraticCurveTo(0, 8.6, 6.8, 6.6); ctx.lineTo(6.5, 8.6); ctx.quadraticCurveTo(0, 10.6, -6.5, 8.6); ctx.closePath();
    fillStroke(ctx, RIM, edge);
    ctx.fillStyle = SAND_GRAIN;
    for (const [x, y] of [[-2, 13], [2.5, 14.5]] as const) { ctx.beginPath(); ctx.arc(x, y, 0.8, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
    ctx.restore();
  },
};
