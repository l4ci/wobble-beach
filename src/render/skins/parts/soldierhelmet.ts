import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#6b7a2a', EDGE = '#333b10';

/** Stahlhelm mit umlaufender Krempe; der Nackenschutz hängt hinten (−x auf Seite 0, +x auf Seite 1 über `PartFrame.facing`). */
export const soldierhelmet: SkinPart = {
  id: 'soldierhelmet',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true);
    // Krempe mit Nackenschutz hinten
    ctx.beginPath(); ctx.moveTo(-36, 15); ctx.quadraticCurveTo(-30, 4, -20, 2); ctx.lineTo(20, 2);
    ctx.quadraticCurveTo(30, 3, 34, 9); ctx.quadraticCurveTo(0, 6, -36, 15); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Kuppel
    ctx.beginPath(); ctx.moveTo(-23, 4); ctx.bezierCurveTo(-24, -15, -9, -21, 0, -21); ctx.bezierCurveTo(10, -21, 24, -15, 23, 4);
    ctx.quadraticCurveTo(0, 8, -23, 4); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Glanzstreifen und Stern
    ctx.strokeStyle = edge; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(-18, 0); ctx.quadraticCurveTo(0, 4, 18, 0); ctx.stroke();
    ctx.fillStyle = '#f4d03f'; ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 2.2 : 5;
      ctx.lineTo(8 + Math.cos(a) * r, -10 + Math.sin(a) * r);
    }
    ctx.closePath(); ctx.fill();
    ctx.restore();
  },
};
