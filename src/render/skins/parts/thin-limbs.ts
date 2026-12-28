import { plainPath, type SwingPath } from '../swing';
import { fillStroke } from './hat';

// Tubes and webbed feet; the furry arms and tails are in `limbs.ts`. Two files by user, so a part loads only what it draws with.

/** Webbed foot on the ground, seen from the front: ankle at (x, 34), three toes down to y 43, the lowest line every figure window shows. */
export function webbedFoot(ctx: CanvasRenderingContext2D, x: number, fill: string, edge: string): void {
  ctx.beginPath(); ctx.moveTo(x - 2.5, 35);
  ctx.quadraticCurveTo(x - 5, 39, x - 9.5, 40.5); ctx.quadraticCurveTo(x - 10, 42.8, x - 7, 42.5);
  ctx.quadraticCurveTo(x - 4, 41, x - 1.5, 42.6); ctx.quadraticCurveTo(x, 43.4, x + 1.5, 42.6);
  ctx.quadraticCurveTo(x + 4, 41, x + 7, 42.5); ctx.quadraticCurveTo(x + 10, 42.8, x + 9.5, 40.5);
  ctx.quadraticCurveTo(x + 5, 39, x + 2.5, 35); ctx.quadraticCurveTo(x, 33.5, x - 2.5, 35); ctx.closePath();
  fillStroke(ctx, fill, edge);
}

/** A limb of straight pieces with round joints: its width, then the points from the root out. */
export type Tube = readonly [width: number, ...points: number[]];
/** Thin limbs with one common outline (1.8 px), open at their roots; `pads` are round ends as [x, y, radius]; `p` bends them. */
export function tubes(ctx: CanvasRenderingContext2D, lines: readonly Tube[], fill: string, edge: string, pads: readonly (readonly [number, number, number])[] = [], p: SwingPath = plainPath(ctx)): void {
  for (const [colour, grow] of [[edge, 1.8], [fill, 0]] as const) {
    ctx.strokeStyle = ctx.fillStyle = colour;
    for (const [w, x, y, ...rest] of lines) {
      // The fill starts a little before the root and so covers the end of the outline there
      const k = grow ? 0 : 2.4 / Math.hypot(rest[0]! - x!, rest[1]! - y!);
      ctx.lineWidth = w + 2 * grow;
      ctx.beginPath(); p.moveTo(x! - (rest[0]! - x!) * k, y! - (rest[1]! - y!) * k);
      for (let i = 0; i < rest.length; i += 2) p.lineTo(rest[i]!, rest[i + 1]!);
      ctx.stroke();
    }
    for (const [x, y, r] of pads) { ctx.beginPath(); p.rigid(x, y, () => ctx.arc(x, y, r + grow, 0, Math.PI * 2)); ctx.fill(); }
  }
  ctx.lineWidth = 1.8;
}
