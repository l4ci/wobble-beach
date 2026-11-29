import { tintFill } from '../../gold';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

const FILL = '#5b3fd0', EDGE = '#2a1a7a';

/** Zauberhut mit nach hinten abgeknickter Spitze (−x auf Seite 0, +x auf Seite 1 über `PartFrame.facing`). */
export const wizard: SkinPart = {
  id: 'wizard',
  anchor: 'head-top', swatch: FILL,
  draw(ctx, f) {
    const edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true);
    const fill = tintFill(ctx, f.tint, FILL, [-32, -44, 32, 10]);
    // Krempe
    ctx.beginPath(); ctx.moveTo(-32, 10); ctx.quadraticCurveTo(-30, 2, -18, 1); ctx.lineTo(18, 1);
    ctx.quadraticCurveTo(30, 2, 32, 10); ctx.quadraticCurveTo(0, 4, -32, 10); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Kegel, Spitze nach hinten geknickt
    ctx.beginPath(); ctx.moveTo(-17, 3); ctx.bezierCurveTo(-16, -14, -6, -26, 2, -34); ctx.quadraticCurveTo(-6, -38, -19, -34);
    ctx.quadraticCurveTo(-4, -44, 8, -30); ctx.bezierCurveTo(14, -20, 17, -8, 17, 3);
    ctx.quadraticCurveTo(0, 6, -17, 3); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Goldband und Stern
    ctx.fillStyle = '#ffc83d'; ctx.strokeStyle = edge; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-17, -4); ctx.quadraticCurveTo(0, 0, 17, -4); ctx.lineTo(17, 3); ctx.quadraticCurveTo(0, 6, -17, 3); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 1.8 : 4.2;
      ctx.lineTo(2 + Math.cos(a) * r, -16 + Math.sin(a) * r);
    }
    ctx.closePath(); ctx.fill();
    ctx.restore();
  },
};
