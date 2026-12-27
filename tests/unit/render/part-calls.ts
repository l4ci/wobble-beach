import { createHash } from 'node:crypto';
import { PALETTES } from '../../../src/data/colors';
import { anchorFrames, blobGeometry } from '../../../src/render/skins/geometry';
import { PARTS } from '../../../src/render/skins/registry';
import type { PartFrame } from '../../../src/render/skins/types';
import { recordingCanvas } from '../fx/recording-canvas';

type Mat = [number, number, number, number, number, number];
const mul = (m: Mat, [a, b, c, d, e, f]: Mat): Mat =>
  [m[0] * a + m[2] * b, m[1] * a + m[3] * b, m[0] * c + m[2] * d, m[1] * c + m[3] * d, m[0] * e + m[2] * f + m[4], m[1] * e + m[3] * f + m[5]];

/** Draws a part (behind pass, main pass, then the limbs over it; `limbs`: without the main pass, so only what may leave the body; `'over'` and `'behind'`: that pass alone) and returns its draw calls and the world points of its path (controls, ends, arc centres). */
export function drawPart(id: string, f: PartFrame, limbs: boolean | 'over' | 'behind' = false) {
  const log: string[] = [];
  const pts: Array<[number, number]> = [];
  let m: Mat = [1, 0, 0, 1, 0, 0];
  const stack: Mat[] = [];
  const at = (x: number, y: number) => pts.push([m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
  const ops: Record<string, (...a: number[]) => void> = {
    save: () => { stack.push(m); }, restore: () => { m = stack.pop() ?? m; },
    translate: (x, y) => { m = mul(m, [1, 0, 0, 1, x, y]); },
    scale: (x, y) => { m = mul(m, [x, 0, 0, y, 0, 0]); },
    rotate: (t) => { m = mul(m, [Math.cos(t), Math.sin(t), -Math.sin(t), Math.cos(t), 0, 0]); },
    transform: (a, b, c, d, e, g) => { m = mul(m, [a, b, c, d, e, g]); },
    moveTo: at, lineTo: at, arc: at, ellipse: at,
    rect: (x, y, w, h) => { at(x, y); at(x + w, y + h); }, fillRect: (x, y, w, h) => { at(x, y); at(x + w, y + h); },
    strokeRect: (x, y, w, h) => { at(x, y); at(x + w, y + h); }, roundRect: (x, y, w, h) => { at(x, y); at(x + w, y + h); },
    quadraticCurveTo: (a, b, c, d) => { at(a, b); at(c, d); },
    bezierCurveTo: (a, b, c, d, e, g) => { at(a, b); at(c, d); at(e, g); },
  };
  // Gradients and text metrics answer but stay out of the log; every other call is logged, then applied to the matrix.
  const unlogged = new Set(['createLinearGradient', 'createRadialGradient', 'measureText']);
  const { ctx } = recordingCanvas({ keepState: false,
    handlers: {
      ...ops,
      createLinearGradient: () => ({ addColorStop: () => {} }), createRadialGradient: () => ({ addColorStop: () => {} }),
      measureText: () => ({ width: 0 }),
    },
    onCall: (op, a) => { if (!unlogged.has(op)) log.push(`${op}(${a.map((v) => typeof v === 'number' ? v.toFixed(3) : String(v)).join(',')})`); },
    onSet: (prop, v) => { log.push(`${prop}=${String(v)}`); },
  });
  if (limbs !== 'over') PARTS[id].drawBehind?.(ctx, f);
  if (!limbs) PARTS[id].draw(ctx, f);
  if (limbs !== 'behind') PARTS[id].drawOver?.(ctx, f);
  return { log, pts };
}

/** The part's anchor frame on a resting blob of side `idx`. */
export const partFrame = (id: string, idx: 0 | 1, swing?: { a: number; b: number }): PartFrame =>
  ({ ...anchorFrames(blobGeometry({ wob: 0, wobT: 0, sway: 0, shrinkT: 0 }, idx, 0), 200, 300, idx, PALETTES.Orange, 0)[PARTS[id].anchor], swing });

/** Short hash of the rest draw calls (both sides), for stored expected output. */
export const restHash = (id: string): string =>
  createHash('sha256').update([0, 1].map((idx) => drawPart(id, partFrame(id, idx as 0 | 1)).log.join('\n')).join('\n--\n')).digest('hex').slice(0, 16);
