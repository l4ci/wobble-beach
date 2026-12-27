import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ARENAS, type Arena } from '../../../src/config/arenas';
import { artTop } from '../../../src/render/arenas/height';
import { createIllustration } from '../../../src/render/arenas/illustration';
import { recordingCanvas, type Call } from '../fx/recording-canvas';
import { paintedBounds } from './painted-bounds';

const FX = { gimmicks: true, clouds: true, sun: true, sea: true, shadows: true, particles: false, fps: false, screenShake: true };
let made: { raw: Call[]; canvas: HTMLCanvasElement }[] = [];
beforeEach(() => {
  made = [];
  vi.stubGlobal('Path2D', class { moveTo() {} lineTo() {} });
  vi.stubGlobal('document', { createElement: () => { const c = recordingCanvas({ width: 1000, height: 600 }); made.push(c); return c.canvas; } });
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
});
