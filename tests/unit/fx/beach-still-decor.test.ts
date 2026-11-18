import { expect, it } from 'vitest';
import { createShells } from '../../../src/fx/shells';
import { seededRng } from '../../../src/sim/rng';
import { drawShells } from '../../../src/render/shells';
import { recordingCanvas } from './recording-canvas';

it('sometimes places small urchins and sand dollars below the court without replacing the four shells', () => {
  const counts = new Map<string, number>(), drawings = new Set<string>();
  for (let seed = 0; seed < 30; seed++) {
    const pieces = createShells(seededRng(seed), { x0: 240, x1: 560, y0: 0 });
    expect(pieces.slice(0, 4).map(p => p.shape)).toEqual(['fan', 'spiral', 'fan', 'spiral']);
    for (const p of pieces.slice(4)) {
      counts.set(p.shape, (counts.get(p.shape) ?? 0) + 1);
      expect(p.x).toBeGreaterThanOrEqual(264); expect(p.x).toBeLessThanOrEqual(536);
      expect(p.y - 18 * p.size).toBeGreaterThan(520);
      expect(p.y + 18 * p.size).toBeLessThan(600);
      const canvas = recordingCanvas(); drawShells(canvas.ctx, [p]);
      expect(canvas.calls.length).toBeGreaterThan(20);
      drawings.add(JSON.stringify(canvas.calls.filter(([op]) => !['translate', 'rotate'].includes(op))));
    }
    expect(createShells(seededRng(seed), { x0: 240, x1: 560, y0: 0 })).toEqual(pieces);
  }
  expect(drawings.size).toBe(2);
  for (const shape of ['urchin', 'sandDollar']) {
    expect(counts.get(shape) ?? 0).toBeGreaterThan(0);
    expect(counts.get(shape) ?? 0).toBeLessThan(30);
  }
});
