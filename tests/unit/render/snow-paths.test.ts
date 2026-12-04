import { afterAll, expect, it, vi } from 'vitest';
import { recordingCanvas } from '../fx/recording-canvas';

afterAll(() => vi.unstubAllGlobals());

it('builds the two snow paths lazily once and reuses them across contexts and frames', async () => {
  // Importing the renderer must also work in Node before a canvas is installed.
  vi.stubGlobal('Path2D', undefined);
  const { drawSnowTexture } = await import('../../../src/render/snow');
  let constructions = 0, ellipses = 0;
  vi.stubGlobal('Path2D', class {
    constructor() { constructions++; }
    moveTo() {}
    ellipse() { ellipses++; }
  });

  const paths: unknown[][] = [];
  for (let frame = 0; frame < 100; frame++) {
    const r = recordingCanvas();
    drawSnowTexture(r.ctx);
    paths.push(r.calls.filter(([op]) => op === 'fill').map(([, path]) => path));
  }
  console.info(`100 snow draws: ${constructions} Path2D constructions, ${ellipses} ellipses built`);
  expect(constructions).toBe(2);
  expect(ellipses).toBe(192);
  expect(paths[0]).toHaveLength(2);
  expect(paths[0]![0]).not.toBe(paths[0]![1]);
  for (const pair of paths) {
    expect(pair[0]).toBe(paths[0]![0]);
    expect(pair[1]).toBe(paths[0]![1]);
  }
});
