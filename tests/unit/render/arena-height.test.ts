import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ARENAS, type Arena } from '../../../src/config/arenas';
import { artTop } from '../../../src/render/arenas/height';
import { createIllustration } from '../../../src/render/arenas/illustration';
import { recordingCanvas, type Call } from '../fx/recording-canvas';
import { paintedBounds } from './painted-bounds';

const FX = { gimmicks: true, clouds: true, sun: true, sea: true, shadows: true, particles: false, fps: false, screenShake: true };
/** A gradient that keeps its colours, so that a test can tell a painted shape from light. */
const gradient = () => { const stops: string[] = []; return { stops, addColorStop: (_: number, color: string) => { stops.push(color); } }; };
const solid = (paint: unknown) => (typeof paint === 'string' ? [paint] : (paint as { stops?: string[] }).stops ?? []).every(c => /^#[0-9a-f]{6}$/.test(c));
/** Every canvas in the order it was made. `end` is how much the first one, on which all passes are painted, had recorded by then. */
let made: { raw: Call[]; canvas: HTMLCanvasElement; end?: number }[] = [];
beforeEach(() => {
  made = [];
  vi.stubGlobal('Path2D', class { constructor(readonly data = '') {} moveTo() {} lineTo() {} });
  vi.stubGlobal('document', { createElement: () => { const c = recordingCanvas({ width: 1000, height: 600, handlers: { createLinearGradient: gradient, createRadialGradient: gradient } }); made.push({ raw: c.raw, canvas: c.canvas, end: made[0]?.raw.length }); return c.canvas; } });
});
afterEach(() => vi.unstubAllGlobals());

const BLOSSOMS = ['#912857', '#bd3861', '#f07389', '#7a2c5c', '#ed5576'];
/** The calls that paint the blossoms alone, each with the transforms before it. */
function blossomTop(): number {
  const calls = made[0]!.raw, kept: Call[] = [];
  let shape: Call | undefined;
  for (const call of calls) {
    if (['save', 'restore', 'translate', 'scale', 'rotate', 'transform'].includes(call[0])) kept.push(call);
    if (call[0] === 'ellipse') shape = call;
    if (call[0] === 'fillStyle' && BLOSSOMS.includes(call[1] as string) && shape) kept.push(shape);
  }
  return paintedBounds(kept).top;
}
const PATH_SIZE: Record<string, number> = { M: 2, L: 2, T: 2, H: 1, V: 1, Q: 4, C: 6, A: 7, Z: 0 };
/** The calls that draw the text of a `Path2D`. A small letter counts from the last point. An arc becomes the ellipse around its middle. */
function pathCalls(data: string): Call[] {
  const calls: Call[] = [];
  let x = 0, y = 0, hold = [0, 0];
  for (const [, letter, rest] of data.matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
    const op = letter!.toUpperCase(), size = PATH_SIZE[op], all = (rest!.match(/-?\d*\.?\d+/g) ?? []).map(Number);
    if (size === undefined) throw new Error(`path letter ${letter} in ${data}`);
    for (let i = 0; i < all.length; i += size) {
      let n = all.slice(i, i + size);
      if (letter !== op) n = n.map((v, k) => v + (op === 'V' || k % 2 ? y : x));
      if (op === 'H') n = [n[0]!, y];
      if (op === 'V') n = [x, n[0]!];
      if (op === 'T') n = [2 * x - hold[0]!, 2 * y - hold[1]!, ...n];
      const [endX, endY] = n.slice(-2) as [number, number];
      if (op === 'A') calls.push(['ellipse', (x + endX) / 2, (y + endY) / 2, n[0]!, n[1]!]);
      else calls.push([op === 'M' ? 'moveTo' : n.length === 2 ? 'lineTo' : n.length === 4 ? 'quadraticCurveTo' : 'bezierCurveTo', ...n]);
      hold = n.length === 4 ? n.slice(0, 2) : [endX, endY];
      [x, y] = [endX, endY];
    }
  }
  return calls;
}
/** The highest point of the shapes in solid colours. Light (translucent colours and gradients) may run over the edge of a pass. */
function solidTop(calls: readonly Call[]): number {
  const kept: Call[] = [];
  let shape: Call[] = [], visible = false;
  for (const call of calls) {
    if (['save', 'restore', 'translate', 'scale', 'rotate', 'transform'].includes(call[0])) kept.push(call);
    else if (call[0] === 'beginPath') shape = [];
    else if (['moveTo', 'lineTo', 'quadraticCurveTo', 'bezierCurveTo', 'ellipse', 'arc', 'roundRect'].includes(call[0])) shape.push(call);
    else if (call[0] === 'fillStyle' || call[0] === 'strokeStyle') {
      visible = solid(call[1]);
      if (visible) kept.push(...shape);
      shape = [];
    } else if ((call[0] === 'fill' || call[0] === 'stroke') && visible && call[1]) kept.push(...pathCalls((call[1] as { data?: string }).data ?? ''));
  }
  return paintedBounds(kept).top;
}
const draw = (arena: Arena, top: number) => {
  const target = recordingCanvas({ width: 1000, height: 600 });
  return { target, art: createIllustration(target.ctx, arena, 'noon', FX, 1000, 1, undefined, top) };
};

describe('height of the arena scenery', () => {
  it('2942 shows the whole crown of the blossom trees on a wide screen', () => {
    draw('lake', 0);
    expect(blossomTop()).toBeGreaterThanOrEqual(0);
  });

  it('2942 asks for sky in steps, up to the tallest screen, and for none on a wide one', () => {
    expect([0, -0.2, -1, -100, -101, -565, -3000].map(artTop)).toEqual([0, 0, 100, 100, 200, 600, 800]);
  });

  it.each(ARENAS)('2942 paints the picture of the %s up to the top edge of a tall screen, in cached passes only', arena => {
    const { target, art } = draw(arena, 600);
    const from = target.raw.length;
    art.paintBack(0, true, -565);
    const sky = target.raw.slice(from).find(c => c[0] === 'drawImage')!;
    expect(sky[7], 'top edge of the sky').toBeLessThanOrEqual(-565);
    // The foreground is solid from y = 465, so the sky may end behind it.
    expect((sky[7] as number) + (sky[9] as number), 'bottom edge of the sky').toBeGreaterThanOrEqual(465);
    // No copy may read above its own canvas: that is where a crown or a roof would be cut.
    for (const [op, canvas, , sy] of target.raw) if (op === 'drawImage') expect(sy as number, String(canvas)).toBeGreaterThanOrEqual(0);
  });

  it.each(ARENAS)('2942 keeps everything that the passes of the %s paint above the picture', arena => {
    draw(arena, 600);
    const work = made[0]!;
    let from = 0;
    for (const pass of made.slice(1)) {
      const copy = pass.raw.find(c => c[0] === 'drawImage' && c[1] === work.canvas);
      if (!copy || pass.end === undefined) continue;
      const kept = 600 + (copy[3] as number), top = solidTop(work.raw.slice(from, pass.end));
      from = pass.end;
      // The sky keeps the full height. The copies of the other passes start at `RISE`, or at y = 0 without a value.
      if (kept < 600) expect(kept + top, `room between the highest shape (${top.toFixed(0)}) and the cut at ${-kept}`).toBeGreaterThanOrEqual(2);
    }
  });

  it('2942 gives the memory of the work canvas back once every pass is copied', () => {
    draw('jungle', 600);
    expect([made[0]!.canvas.width, made[0]!.canvas.height]).toEqual([0, 0]);
  });
});
