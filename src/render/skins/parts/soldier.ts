import { applyBodyTransform } from '../body-transform';
import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { edgesAt, wrapBand } from '../wrap-band';
import { fillStroke } from './hat';
import { dot, line, polygon } from '../../drawing-primitives';

const KHAKI = '#7f8a4c', INK = '#2b3218', GREEN = '#465c2f', BROWN = '#74563a', DARK = '#2f3524', WEB = '#5d5a38', BRASS = '#d8b25a';
const STEEL = '#d5dce4', STEEL_EDGE = '#5d6876';
/** Light tags on a short chain, as the whistle. */
const STRENGTH = 0.8;

/** Blotches: x, y, half width, half height, tilt, colour. */
const BLOTCHES: readonly (readonly [number, number, number, number, number, string])[] = [
  [-26, 6, 9, 5, 0.4, GREEN], [-6, 14, 9, 4.5, -0.3, BROWN], [14, 5, 8, 4, 0.3, GREEN], [29, 14, 8, 5, -0.5, BROWN], [-20, 20, 7, 4, 0.2, DARK],
  [7, 21, 8, 4, 0.5, GREEN], [24, 24, 6, 3.6, 0, DARK], [-32, 31, 8, 5, -0.3, BROWN], [-10, 38, 10, 4.5, 0.2, GREEN], [12, 38, 7, 4, -0.4, BROWN], [31, 36, 8, 4.5, 0.4, GREEN], [2, 4, 5, 2.6, 0, DARK],
];

/** Camouflage jacket and trousers with a collar, chest pockets and a web belt. No badges. */
export const camouniform: SkinPart = {
  id: 'camouniform', anchor: 'body', swatch: KHAKI, clipToBody: true,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = KHAKI; ctx.fillRect(-42, -2, 84, 46);
    for (const [x, y, rx, ry, a, fill] of BLOTCHES) {
      ctx.beginPath(); ctx.ellipse(x, y, rx, ry, a, 0, Math.PI * 2); ctx.ellipse(x + rx * 0.6, y + ry * 0.7, rx * 0.55, ry * 0.8, a, 0, Math.PI * 2);
      ctx.fillStyle = fill; ctx.fill();
    }
    line(ctx, -42, -2, 42, -2, INK, 2);
    // button placket
    line(ctx, 0, 7, 0, 27, INK, 1.6); for (const y of [12, 17.5, 23]) dot(ctx, 3, y, 1.1, INK);
    // collar
    for (const s of [-1, 1]) polygon(ctx, [s, 6, s * 19, -4, s * 21, 3, s * 9, 10], KHAKI, INK, 1.4);
    // chest pockets
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.roundRect(s < 0 ? -20 : 8, 14, 12, 9, 1.5); ctx.lineWidth = 1.4; fillStroke(ctx, KHAKI, INK);
      polygon(ctx, [s * 14 - 6, 14, s * 14 + 6, 14, s * 14, 18.6], KHAKI, INK, 1.2);
    }
    // belt
    ctx.fillStyle = WEB; ctx.strokeStyle = INK; ctx.lineWidth = 1.5; wrapBand(ctx, f, 27, 33, 33);
    ctx.beginPath(); ctx.roundRect(-5, 26.4, 10, 7.2, 1.4); fillStroke(ctx, BRASS, INK);
    line(ctx, 0, 34, 0, 44, INK, 1.4);
    ctx.restore();
  },
};

/** Two blank steel tags on a bead chain. */
export const dogtags: SkinPart = {
  id: 'dogtags', anchor: 'neck', swatch: STEEL, swing: STRENGTH,
  draw(ctx, f) {
    ctx.save(); applyBodyTransform(ctx, f); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    const e = edgesAt(f, -3, 24.6), p = swingPath(ctx, f, [0, -3], [0, 5], STRENGTH, 1);
    const chain = (): void => { ctx.beginPath(); p.moveTo(e.left + 0.5, -3); p.quadraticCurveTo(-12, 1, 0, 4); p.quadraticCurveTo(12, 1, e.right - 0.5, -3); };
    chain(); ctx.strokeStyle = STEEL_EDGE; ctx.lineWidth = 2.8; ctx.stroke();
    ctx.setLineDash([0.1, 2.6]); chain(); ctx.strokeStyle = STEEL; ctx.lineWidth = 1.9; ctx.stroke(); ctx.setLineDash([]);
    p.rigid(0, 4, () => {
      for (const [x, a] of [[-3.4, 0.28], [3.4, -0.2]]) {
        ctx.save(); ctx.translate(x, 8.6); ctx.rotate(a);
        ctx.beginPath(); ctx.roundRect(-3.2, -4.6, 6.4, 9, 2.6); ctx.lineWidth = 1.2; fillStroke(ctx, STEEL, STEEL_EDGE);
        line(ctx, -1.4, 0, 1.4, 0, STEEL_EDGE, 0.8); line(ctx, -1.4, 2, 1.4, 2, STEEL_EDGE, 0.8);
        ctx.restore();
      }
    });
    ctx.restore();
  },
};
