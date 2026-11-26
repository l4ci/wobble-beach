import { describe, expect, it } from 'vitest';
import { ITEMS } from '../../../src/data/items';
import { PALETTES } from '../../../src/data/colors';
import { withItem } from '../../../src/profile/inventory';
import { HEAD_SHAPES } from '../../../src/render/skins/head-shapes';
import { resolveSkin } from '../../../src/render/skins/registry';
import { drawItemThumb } from '../../../src/render/skins/thumbnail';

const sparse = new Set(['mohawk', 'combover']);

describe('hair head underlay (#1572)', () => {
  it('uses a smooth render head only for every mohawk and comb-over variant', () => {
    for (const item of ITEMS.filter(i => i.slot === 'hair')) {
      for (const id of Object.keys(HEAD_SHAPES)) {
        const selected = withItem({ id, parts: ['cap'] }, item.id);
        expect(selected.id, `stored ${item.id}`).toBe('bumps');
        expect(resolveSkin(selected).headShape.id, item.id).toBe(sparse.has(item.part) ? 'plain' : 'bumps');
      }
    }
  });

  it('uses the same head in wardrobe and shop tiles as on the wobble', () => {
    const arcs: number[][] = [];
    const ctx = new Proxy({}, {
      get: (_target, name) => (...args: number[]) => { if (name === 'arc') arcs.push(args); },
      set: () => true,
    }) as CanvasRenderingContext2D;
    for (const item of ITEMS.filter(i => i.slot === 'hair')) {
      arcs.length = 0;
      drawItemThumb(ctx, 64, item.id, PALETTES.Orange);
      // The complete smooth crown is one uninterrupted circle segment.
      const smoothCrown = arcs.some(([, , r, start, end]) => r === 23 && start === Math.PI + 0.25 && end === 2 * Math.PI - 0.25);
      expect(smoothCrown, item.id).toBe(sparse.has(item.part));
    }
  });
});
