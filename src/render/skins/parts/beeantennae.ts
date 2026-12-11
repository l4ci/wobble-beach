import { swingPath } from '../swing';
import type { SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';

/** Springy stalks with light balls: medium swing. */
const STRENGTH = 1;
const FILL = '#ffd21f', EDGE = '#5c4a00', STALK = '#26221c';

/**
 * Bee antennae in three-quarter view: black headband across the head, low at the back of the side of the head; the two
 * curved antennae with yellow balls are offset toward the facing side (+x on side 0, −x on side 1 via
 * `PartFrame.facing`), the front one leans forward. The eyes stay clear.
 */
export const beeantennae: SkinPart = {
  id: 'beeantennae',
  anchor: 'head-top', swatch: FILL, swing: STRENGTH,
  draw(ctx, f) {
    const fill = f.tint?.fill ?? FILL, edge = f.tint?.edge ?? EDGE;
    beginHat(ctx, f, true, 2.6);
    // antennae: rear one shorter and more upright, front one leaning forward
    const balls = [[-14, -26], [24, -27]] as const;
    // each stalk bends from its foot on the band; its ball rides on the stalk tip
    const stalks = [swingPath(ctx, f, [-4, 0], [-9, -11], STRENGTH, f.facing as 1 | -1),
      swingPath(ctx, f, [10, 1], [17, -11], STRENGTH, f.facing as 1 | -1)] as const;
    const tips = [[-14, -22], [24, -23]] as const;
    ctx.strokeStyle = STALK;
    ctx.beginPath();
    stalks[0].moveTo(-4, 1); stalks[0].bezierCurveTo(-5, -10, -15, -12, -14, -22);
    stalks[1].moveTo(10, 2); stalks[1].bezierCurveTo(12, -10, 23, -13, 24, -23);
    ctx.stroke();
    // balls
    ctx.lineWidth = 1.6;
    balls.forEach(([x, y], i) => stalks[i].rigid(tips[i][0], tips[i][1], () => { ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); fillStroke(ctx, fill, edge); }));
    ctx.fillStyle = '#fff8d0';
    balls.forEach(([x, y], i) => stalks[i].rigid(tips[i][0], tips[i][1], () => { ctx.beginPath(); ctx.arc(x - 1.6, y - 1.6, 1.4, 0, Math.PI * 2); ctx.fill(); }));
    // headband following the head shape: lower at the back than at the front
    ctx.lineWidth = 5; ctx.strokeStyle = STALK;
    ctx.beginPath(); ctx.moveTo(-21, 13); ctx.quadraticCurveTo(-3, -12, 20, 9); ctx.stroke();
    ctx.restore();
  },
};
