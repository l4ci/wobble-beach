import { describe, expect, it } from 'vitest';
import { PALETTES } from '../../../src/data/colors';
import { bodyEdgeAnchors } from '../../../src/render/skins/body-contour';
import { blobGeometry } from '../../../src/render/skins/geometry';
import { PARTS } from '../../../src/render/skins/registry';
import type { PartFrame } from '../../../src/render/skins/types';
import { recordingCanvas } from '../fx/recording-canvas';

const neutral = { wob: 0, wobT: 0, sway: 0, shrinkT: 0 };

describe('wrap drawing allocation budget', () => {
  it.each([['piratebelt', 27], ['leatherbelt', 17], ['tutu', 17]] as const)(
    '%s initializes on demand and reuses each sampled height', (id, distinctHeights) => {
      let reads = 0, queries = 0;
      const g = new Proxy(blobGeometry(neutral, 0, 0), {
        get(target, key, receiver) { reads++; return Reflect.get(target, key, receiver); },
      });
      const at = bodyEdgeAnchors(g, 0), initialReads = reads;
      const results = new Set<ReturnType<typeof at>>();
      const frame: PartFrame = { x: 0, y: 0, rot: 0, scale: 1, facing: 1, gaze: 0, palette: PALETTES.Orange,
        bodyEdgesAt(y) { queries++; const edges = at(y); results.add(edges); return edges; } };
      // Canvas is the external boundary; allocation identity is observed through
      // the real solver and real garment, without replacing either collaborator.
      const { ctx } = recordingCanvas({ keepState: false });
      PARTS[id].draw(ctx, frame);
      console.info(`${id}: initial geometry reads ${initialReads}; queries ${queries}; distinct edge objects ${results.size}`);
      expect(initialReads, 'unused body frames must not initialize contour state').toBe(0);
      expect(results.size, 'each local height must reuse its edge result across both sides/bands').toBe(distinctHeights);
      const retained = at(4), before = { ...retained };
      at(11);
      expect(at(4)).toBe(retained);
      expect(retained).toEqual(before);
    },
  );
  it.each([-100, 100, Number.NaN, Number.POSITIVE_INFINITY])('rejects a cross-section without two body intersections (%s)', y => {
    const at = bodyEdgeAnchors(blobGeometry(neutral, 0, 0), 0);
    expect(() => at(y)).toThrow(RangeError);
    expect(at(4).left).toBeCloseTo(-30.199337741083, 10);
  });
});
