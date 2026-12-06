import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

/** Sand and red accent, shared with the bucket and spade belt of the Sandcastle set (#1732). */
export const SAND = '#e8c77a', SAND_EDGE = '#9a7434', SAND_SHADE = '#c9a25a', SAND_GRAIN = '#b18a45';
export const TOY_RED = '#e0352b', TOY_RED_EDGE = '#7a1414';
const DOOR = '#7a5426', POLE = '#5a3a1c';

/**
 * Sandcastle hat: a small sandcastle of bucket shapes on the head. Wall with battlements, two slightly conical towers, a taller
 * centre tower with an arched gate, window slits and sand grains. On top a red pennant flies towards the facing side (+x on
 * side 0, −x on side 1 via `PartFrame.facing`). The lower edge follows the head curve; the eyes stay clear.
 */
export const sandcastlehat: SkinPart = {
  id: 'sandcastlehat',
  anchor: 'head-top', swatch: SAND,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? SAND, edge = f.tint?.edge ?? SAND_EDGE;
    beginHat(ctx, f, true, 1.6);
    // Flagpole and pennant behind the centre tower
    ctx.strokeStyle = POLE; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(1, -30); ctx.lineTo(1, -41); ctx.stroke();
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(1.6, -41); ctx.quadraticCurveTo(7, -40, 13, -37.5); ctx.quadraticCurveTo(7, -36, 1.6, -34.2); ctx.closePath();
    fillStroke(ctx, TOY_RED, TOY_RED_EDGE);
    ctx.lineWidth = 1.6;
    // Side towers: bucket shapes, narrower on top, with battlements
    const tower = (x0: number, x1: number, top: number, bottom: number): void => {
      const w = x1 - x0, m = w / 5;
      ctx.beginPath(); ctx.moveTo(x0, bottom); ctx.lineTo(x0 + 1.2, top);
      ctx.lineTo(x0 + 1.2, top - 4); ctx.lineTo(x0 + 1.2 + m, top - 4); ctx.lineTo(x0 + 1.2 + m, top - 1.5);
      ctx.lineTo(x0 + w / 2 - m / 2, top - 1.5); ctx.lineTo(x0 + w / 2 - m / 2, top - 4); ctx.lineTo(x0 + w / 2 + m / 2, top - 4);
      ctx.lineTo(x0 + w / 2 + m / 2, top - 1.5); ctx.lineTo(x1 - 1.2 - m, top - 1.5); ctx.lineTo(x1 - 1.2 - m, top - 4);
      ctx.lineTo(x1 - 1.2, top - 4); ctx.lineTo(x1 - 1.2, top); ctx.lineTo(x1, bottom); ctx.closePath();
      fillStroke(ctx, fill, edge);
    };
    tower(-22, -10, -14, 8);
    tower(10, 22, -12, 6);
    // Wall between the towers with battlements; the lower edge follows the head curve
    ctx.beginPath(); ctx.moveTo(-14, 9.4); ctx.lineTo(-14, -4);
    for (let x = -14; x < 14; x += 7) { ctx.lineTo(x, -7.5); ctx.lineTo(x + 3.5, -7.5); ctx.lineTo(x + 3.5, -4); ctx.lineTo(x + 7, -4); }
    ctx.lineTo(14, 6.4); ctx.quadraticCurveTo(0, 4.8, -14, 9.4); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Centre tower with battlements
    ctx.beginPath(); ctx.moveTo(-7, 6.2); ctx.lineTo(-6, -24);
    ctx.lineTo(-6, -29); ctx.lineTo(-3, -29); ctx.lineTo(-3, -26.5); ctx.lineTo(-0.5, -26.5); ctx.lineTo(-0.5, -29);
    ctx.lineTo(3.5, -29); ctx.lineTo(3.5, -26.5); ctx.lineTo(5.5, -26.5); ctx.lineTo(5.5, -29); ctx.lineTo(8, -29);
    ctx.lineTo(8, -24); ctx.lineTo(9, 5.3); ctx.quadraticCurveTo(1, 4.9, -7, 6.2); ctx.closePath();
    fillStroke(ctx, fill, edge);
    // Mould grooves of the bucket shapes
    ctx.strokeStyle = SAND_SHADE; ctx.lineWidth = 1;
    for (const [x0, x1, y] of [[-20.6, -11.4, -6], [11.4, 20.6, -4], [-5.6, 7.6, -17], [-5.8, 7.8, -8]] as const) {
      ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke();
    }
    // Arched gate and window slits
    ctx.fillStyle = DOOR; ctx.strokeStyle = edge; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-2, 5.2); ctx.lineTo(-2, -1); ctx.arc(1, -1, 3, Math.PI, 0); ctx.lineTo(4, 5); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = DOOR;
    for (const [x, y] of [[-17, -10], [15, -8], [-0.5, -21]] as const) {
      ctx.beginPath(); ctx.moveTo(x, y + 4); ctx.lineTo(x, y + 1); ctx.arc(x + 1.5, y + 1, 1.5, Math.PI, 0); ctx.lineTo(x + 3, y + 4); ctx.closePath();
      ctx.fill();
    }
    // Sand grains
    ctx.fillStyle = SAND_GRAIN;
    for (const [x, y] of [[-19, 0], [-13, 3], [-9, -1], [12, 1], [18, -1], [16, 3], [-3, -12], [5, -13], [-1, -5], [6, 1], [-17, -3], [19, -8]] as const) {
      ctx.beginPath(); ctx.arc(x, y, 0.75, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  },
};
