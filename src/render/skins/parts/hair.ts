import { HAIR_BASE } from '../../../data/colors';
import type { PartFrame, SkinPart } from '../types';
import { beginHat, fillStroke } from './hat';
import { swingPath } from '../swing';
import { HEAD_SHAPES } from '../head-shapes';

// Hair lies below hats (PART_ORDER) and above the face: the hairline stays above the brows (y ≤ 8 on average).
// Coordinates at the crown anchor: origin on top of the head, +y down, +x forward (view direction).
// Highest points at y ≈ −9 so a cap (crown up to y ≈ −11) fully covers the hair.

type Draw = (ctx: CanvasRenderingContext2D, fill: string, edge: string, f: PartFrame) => void;

function hair(id: string, directed: boolean, shape: Draw): SkinPart {
  return {
    id,
    anchor: 'hair', swatch: HAIR_BASE.fill,
    draw(ctx: CanvasRenderingContext2D, f: PartFrame) {
      beginHat(ctx, f, directed, 1.6);
      shape(ctx, f.tint?.fill ?? HAIR_BASE.fill, f.tint?.edge ?? HAIR_BASE.edge, f);
      ctx.restore();
    },
  };
}

/** Hair cap over the crown; `front` sets how far the bangs reach into the forehead. */
function cap(ctx: CanvasRenderingContext2D, front: number): void {
  ctx.beginPath(); ctx.moveTo(-22, 14);
  ctx.bezierCurveTo(-25, -4, -10, -9, 0, -8); ctx.bezierCurveTo(10, -9, 25, -4, 22, 14);
  ctx.quadraticCurveTo(14, front, 0, front); ctx.quadraticCurveTo(-14, 2, -22, 14); ctx.closePath();
}

export const shorthair = hair('shorthair', true, (ctx, fill, edge) => { cap(ctx, 5); fillStroke(ctx, fill, edge); });

/** Side part: the bangs fall forward (+x) into the forehead, at the back the hair lies lower. */
export const sidepart = hair('sidepart', true, (ctx, fill, edge) => {
  ctx.beginPath(); ctx.moveTo(-22, 15);
  ctx.bezierCurveTo(-25, -4, -8, -10, 2, -9); ctx.bezierCurveTo(12, -9, 22, -1, 17, 11);
  ctx.quadraticCurveTo(13, 5, 5, 3); ctx.quadraticCurveTo(-8, 1, -22, 15); ctx.closePath();
  fillStroke(ctx, fill, edge);
  ctx.beginPath(); ctx.moveTo(3, -8); ctx.quadraticCurveTo(7, -3, 5, 2); ctx.stroke();   // part line
});

/** Far curls recede behind the crown; their radius decreases toward +x. */
function curlRow(ctx: CanvasRenderingContext2D, fill: string, edge: string, row: readonly (readonly number[])[]): void {
  for (const [x, y, r] of row) {
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); fillStroke(ctx, fill, edge);
  }
}

export const curls: SkinPart = {
  ...hair('curls', true, (ctx, fill, edge) => {
    curlRow(ctx, fill, edge, [[-19, 7, 6], [-12, 0, 6], [-4, -3.5, 5.7], [4, -2, 5.1]]);
  }),
  headShape: HEAD_SHAPES.plain,
  drawBehind(ctx, f) {
    beginHat(ctx, f, true, 1.6);
    curlRow(ctx, f.tint?.fill ?? HAIR_BASE.fill, f.tint?.edge ?? HAIR_BASE.edge, [[12, 1.5, 4.4], [18, 7, 3.8]]);
    ctx.restore();
  },
};

/** Mohawk: one diagonal centre crest on a smooth crown. */
export const mohawk: SkinPart = {
  ...hair('mohawk', true, (ctx, fill, edge) => {
    ctx.beginPath(); ctx.moveTo(-12, 5); ctx.lineTo(-8, -3); ctx.lineTo(-5, 0); ctx.lineTo(-1, -9); ctx.lineTo(2, -2);
    ctx.lineTo(7, -7); ctx.lineTo(8, 0); ctx.lineTo(12, -2); ctx.lineTo(10, 8);
    ctx.quadraticCurveTo(-1, 3, -12, 5); ctx.closePath(); fillStroke(ctx, fill, edge);
  }),
  headShape: HEAD_SHAPES.plain,
};

/** Swing strength of the long strands: below medium, with the lengths drawn behind the cheeks. */
const LONGHAIR_STRENGTH = 0.7;

/** Long hair: hair cap plus two strands that fall down the outside of the head to the shoulder; the strands swing (#2302). */
export const longhair: SkinPart = {
  ...hair('longhair', true, (ctx, fill, edge) => {
    cap(ctx, 5); fillStroke(ctx, fill, edge);
  }),
  drawBehind(ctx, f) {
    beginHat(ctx, f, true, 1.6);
    for (const s of [-1, 1]) {
      // each strand bends below the temple; its root under the cap stays
      const p = swingPath(ctx, f, [s * 24, 12], [s * 28, 24], LONGHAIR_STRENGTH, f.facing as 1 | -1);
      ctx.beginPath(); p.moveTo(s * 22, 6); p.bezierCurveTo(s * 31, 12, s * 32, 26, s * 28, 34);
      p.quadraticCurveTo(s * 25, 36, s * 24, 31); p.bezierCurveTo(s * 26, 22, s * 24, 14, s * 21, 10); ctx.closePath();
      fillStroke(ctx, f.tint?.fill ?? HAIR_BASE.fill, f.tint?.edge ?? HAIR_BASE.edge);
    }
    ctx.restore();
  },
  swing: LONGHAIR_STRENGTH,
};

/** Bun at the back of the head (−x), far enough to the side to stay visible next to a cap. */
export const bun = hair('bun', true, (ctx, fill, edge) => {
  ctx.beginPath(); ctx.arc(-25, 3, 6.5, 0, Math.PI * 2); fillStroke(ctx, fill, edge);
  cap(ctx, 5); fillStroke(ctx, fill, edge);
});

/** Pompadour: sides with sideburns and the back of the head lie flat, a high quiff rolls over the forehead at the front (+x). */
export const pompadour = hair('pompadour', true, (ctx, fill, edge) => {
  for (const s of [-1, 1]) { // sideburns: narrow strips at both temples; `directed` turns them with the view direction
    ctx.beginPath(); ctx.moveTo(s * 25.0, 10); ctx.lineTo(s * 22.5, 10); ctx.lineTo(s * 22.0, 15.0);
    ctx.quadraticCurveTo(s * 23.5, 18.0, s * 25.0, 14.0); ctx.closePath();
    fillStroke(ctx, fill, edge);
  }
  cap(ctx, 1); fillStroke(ctx, fill, edge);
  ctx.beginPath(); ctx.moveTo(-9, 2);
  ctx.bezierCurveTo(-13, -8, 2, -11, 12, -11); ctx.bezierCurveTo(24, -11, 31, -5, 29, 3);
  ctx.quadraticCurveTo(28, 7, 24, 6); ctx.quadraticCurveTo(21, 0, 14, -1); ctx.quadraticCurveTo(0, -2, -9, 2); ctx.closePath();
  fillStroke(ctx, fill, edge);
  ctx.beginPath(); ctx.moveTo(-3, -5); ctx.quadraticCurveTo(10, -9, 22, -3); ctx.moveTo(2, 0); ctx.quadraticCurveTo(12, -4, 24, 1); ctx.stroke(); // strands
});
