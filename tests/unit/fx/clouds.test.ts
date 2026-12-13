import { afterEach, describe, expect, it, vi } from 'vitest';
import { createClouds, updateClouds, type Cloud } from '../../../src/fx/clouds';
import { drawClouds } from '../../../src/render/clouds';
import { seededRng } from '../../../src/sim/rng';
import { recordingCanvas, type Call } from './recording-canvas';
import { stubDocument } from '../ui/fake-dom';

afterEach(() => vi.unstubAllGlobals());

function threeTicks() {
  const sprites: ReturnType<typeof recordingCanvas>[] = [];
  stubDocument({
    createElement: (tag: string) => {
      expect(tag).toBe('canvas');
      const sprite = recordingCanvas(`wrapped-${sprites.length}`);
      sprites.push(sprite);
      return sprite.canvas;
    },
  });
  const edge = recordingCanvas('edge').canvas, left = recordingCanvas('left').canvas;
  const clouds: Cloud[] = [
    { x: 999, y: 80, s: 0.4, v: 1, img: edge, a: 0.6 },
    { x: 50, y: 100, s: 0.4, v: 0.5, img: left, a: 0.8 },
  ];
  const rng = seededRng(7), screen = recordingCanvas();
  const frames: Call[][] = [];
  const positions: number[][] = [];
  const spriteCounts: number[] = [];
  for (let tick = 0; tick < 3; tick++) {
    updateClouds(clouds, rng, { x0: 0, x1: 800 });
    positions.push(clouds.map(c => c.x));
    spriteCounts.push(sprites.length);
    const start = screen.calls.length;
    drawClouds(screen.ctx, clouds, -15);
    frames.push(screen.calls.slice(start));
  }
  return { frames, positions, spriteCounts, sprites: sprites.map(s => s.calls) };
}

describe('cloud canvas calls', () => {
  it('pins three update/draw ticks, preserving order at the edge and after wrapping', () => {
    const result = threeTicks();
    // Exactly at x1 + 200 on tick 1: wrap only on tick 2, then move from x0 - 200.
    expect(result.positions).toEqual([[1000, 50.5], [-200, 51], [-199, 51.5]]);
    expect(result.spriteCounts).toEqual([0, 1, 1]);
    expect(result.frames).toEqual([
      [
        ['globalAlpha', 0.6], ['drawImage', 'edge', 936, 21, 128, 60],
        ['globalAlpha', 0.8], ['drawImage', 'left', -13.5, 41, 128, 60],
      ],
      [
        ['globalAlpha', 0.6], ['drawImage', 'wrapped-0', -264, 21, 128, 60],
        ['globalAlpha', 0.8], ['drawImage', 'left', -13, 41, 128, 60],
      ],
      [
        ['globalAlpha', 0.6], ['drawImage', 'wrapped-0', -263, 21, 128, 60],
        ['globalAlpha', 0.8], ['drawImage', 'left', -12.5, 41, 128, 60],
      ],
    ]);
    // Seed 7 builds seven puffs. Pin offscreen draw order too, including compositing.
    const puffOps = ['createRadialGradient', 'gradient.addColorStop', 'gradient.addColorStop', 'gradient.addColorStop', 'fillStyle', 'beginPath', 'arc', 'fill'];
    expect(result.sprites[0].map(([op]) => op.replace(/gradient-\d+/, 'gradient'))).toEqual([
      ...Array.from({ length: 7 }, () => puffOps).flat(),
      'globalCompositeOperation', 'fillStyle', 'fillRect',
      'createLinearGradient', 'gradient.addColorStop', 'gradient.addColorStop', 'fillStyle', 'fillRect',
      'globalCompositeOperation', 'createLinearGradient', 'gradient.addColorStop', 'gradient.addColorStop', 'gradient.addColorStop', 'fillStyle', 'fillRect',
      'createRadialGradient', 'gradient.addColorStop', 'gradient.addColorStop', 'fillStyle', 'fillRect', 'globalCompositeOperation',
    ]);
    expect(threeTicks()).toEqual(result);
  });

  it('keeps every puff inside the sprite so no cloud has a clipped top edge', () => {
    const sprites: ReturnType<typeof recordingCanvas>[] = [];
    stubDocument({ createElement: () => { const sp = recordingCanvas('s'); sprites.push(sp); return sp.canvas; } });
    for (let seed = 1; seed <= 40; seed++) createClouds(seededRng(seed));
    const arcs = sprites.flatMap(sp => sp.calls.filter(([op]) => op === 'arc'));
    expect(arcs.length).toBeGreaterThan(100);
    for (const [, x, y, r] of arcs as [string, number, number, number][]) {
      expect(y - r, `puff at (${x}, ${y}) r=${r} reaches above the sprite`).toBeGreaterThanOrEqual(0);
    }
  });
});
