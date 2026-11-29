import { applyBodyTransform } from '../body-transform';
import type { SkinPart } from '../types';
import { fillStroke } from './hat';

const FILL = '#2f4a8a', EDGE = '#16264f', STRIPE = '#e8e2d2', COLLAR = '#ffffff', COLLAR_EDGE = '#9aa3ad';

/** Krawatte am Hals: weiße Kragenspitzen, Knoten und lange Klinge mit Schrägstreifen, um 4 Einheiten zur Blickseite versetzt, x ±7, y −1…14; der Kragen bleibt unter dem Mund. */
export const necktie: SkinPart = {
  id: 'necktie',
  anchor: 'neck', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    ctx.save(); applyBodyTransform(ctx, f); ctx.translate(f.facing * 4, 0);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 1.1;
    // Kragenspitzen
    for (const s of [1, -1]) {
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(s * 6.5, -0.6); ctx.lineTo(s * 3.6, 3.6); ctx.closePath();
      fillStroke(ctx, COLLAR, COLLAR_EDGE);
    }
    // Klinge
    ctx.beginPath(); ctx.moveTo(-1.6, 3); ctx.lineTo(1.6, 3); ctx.lineTo(4, 11); ctx.lineTo(0, 14.2); ctx.lineTo(-4, 11); ctx.closePath();
    fillStroke(ctx, fill, edge);
    ctx.save(); ctx.clip();
    ctx.beginPath();
    for (const y of [5.5, 9, 12.5]) { ctx.moveTo(-5, y + 1.5); ctx.lineTo(5, y - 2); }
    ctx.strokeStyle = STRIPE; ctx.lineWidth = 1.1; ctx.stroke();
    ctx.restore();
    // Knoten
    ctx.beginPath(); ctx.moveTo(-2.6, 0); ctx.lineTo(2.6, 0); ctx.lineTo(1.8, 3.6); ctx.lineTo(-1.8, 3.6); ctx.closePath();
    ctx.lineWidth = 1.1; fillStroke(ctx, fill, edge);
    ctx.restore();
  },
};
