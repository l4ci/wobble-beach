import { beginBody } from '../body-transform';
import { LIMB_SWING, swingPath, tailSwing } from '../swing';
import type { SkinPart } from '../types';
import { fillStroke } from './hat';
import { webbedFoot } from './thin-limbs';

const FILL = '#262a35', EDGE = '#555c6e', FLIPPER = '#4a5468', FLIPPER_EDGE = '#c3cad8', BELLY = '#fbfaf6', BELLY_EDGE = '#b9bcc4', FEET = '#f59a23', FEET_EDGE = '#a35a0c';
/** Swing strength of the short, stiff tail. */
const TAIL = 0.5;

/**
 * Winter penguin costume: black suit with a white belly offset to the facing side (`facing`, +x = front). The light-edged
 * flippers stand off on both sides, a short pointed tail touches the ground at the back, two orange webbed feet stand
 * below. The neck edge stays below the face.
 */
export const penguincostume: SkinPart = {
  id: 'penguincostume', anchor: 'body', swatch: FILL, clipToBody: true, swing: TAIL,
  drawBehind(ctx, f) {
    beginBody(ctx, f);
    const tail = swingPath(ctx, tailSwing(f), [-19, 32], [-32, 39], TAIL, f.facing);
    ctx.beginPath(); tail.moveTo(-20, 24); tail.quadraticCurveTo(-27, 34, -37, 39); tail.quadraticCurveTo(-39, 42, -34, 42.4); tail.quadraticCurveTo(-20, 43.5, -8, 38); ctx.closePath();
    fillStroke(ctx, f.tint?.fill ?? FILL, f.tint?.edge ?? EDGE);
    // Far flipper, behind the body
    const far = swingPath(ctx, f, [25, 7], [35, 17], LIMB_SWING, f.facing);
    ctx.beginPath(); far.moveTo(25, 4); far.bezierCurveTo(34, 3, 40, 12, 41, 25); far.bezierCurveTo(34, 26, 25, 19, 23, 9); far.quadraticCurveTo(22.5, 5, 25, 4); ctx.closePath();
    fillStroke(ctx, FLIPPER, FLIPPER_EDGE);
    ctx.restore();
  },
  draw(ctx, f) {
    beginBody(ctx, f);
    ctx.fillStyle = f.tint?.fill ?? FILL; ctx.fillRect(-42, -2, 84, 46);
    // White belly
    ctx.beginPath(); ctx.ellipse(7, 22, 21, 20.5, 0, 0, Math.PI * 2); fillStroke(ctx, BELLY, BELLY_EDGE);
    // Neck edge
    ctx.strokeStyle = f.tint?.edge ?? EDGE;
    ctx.beginPath(); ctx.moveTo(-22, -1); ctx.quadraticCurveTo(0, 6, 22, -1); ctx.stroke();
    ctx.restore();
  },
  drawOver(ctx, f) {
    beginBody(ctx, f);
    for (const x of [-9, 14]) webbedFoot(ctx, x, FEET, FEET_EDGE);
    // Near flipper: a closed leaf shape from the shoulder out and down
    const near = swingPath(ctx, f, [-21, 7], [-34, 18], LIMB_SWING, f.facing);
    ctx.beginPath(); near.moveTo(-20, 4); near.bezierCurveTo(-32, 3, -39, 13, -41, 26); near.bezierCurveTo(-33, 27, -21, 20, -18, 9); near.quadraticCurveTo(-17.5, 5, -20, 4); ctx.closePath();
    fillStroke(ctx, FLIPPER, FLIPPER_EDGE);
    ctx.restore();
  },
};
