import { describe, expect, it } from 'vitest';
import { fitFrameFor, fitViolations, SLOT_FRAMES } from '../../../src/render/skins/fit';
import { PARTS } from '../../../src/render/skins/registry';
import { ITEMS } from '../../../src/data/items';

const FRAME = { x0: -20, y0: -10, x1: 20, y1: 10 };

describe('fitViolations', () => {
  it('reports nothing when the part lies inside the frame (also at the edge within tolerance)', () => {
    expect(fitViolations({ x0: -20, y0: -10, x1: 20, y1: 10 }, FRAME)).toEqual([]);
    expect(fitViolations({ x0: -21, y0: -10, x1: 20, y1: 11 }, FRAME, 1)).toEqual([]);
  });
  it('names every violated side with its overhang in px', () => {
    const msgs = fitViolations({ x0: -25, y0: -10, x1: 20, y1: 14 }, FRAME);
    expect(msgs).toHaveLength(2);
    expect(msgs[0]).toMatch(/5 px.*links/);
    expect(msgs[1]).toMatch(/4 px.*unten/);
  });
  it('reports a part that draws nothing', () => {
    expect(fitViolations(null, FRAME)).toHaveLength(1);
  });
});

describe('registration', () => {
  it('every part has items, and anchor and item slot match', () => {
    for (const [id, part] of Object.entries(PARTS)) {
      const items = ITEMS.filter((i) => i.part === id);
      expect(items.length, `${id} ohne Item`).toBeGreaterThan(0);
      for (const i of items) expect(i.slot, i.id).toBe(part.anchor);
    }
  });
});

it('allows the full Santa beard without relaxing the moustache frame', () => {
  const fullBeard = { x0: -28, y0: -7, x1: 28, y1: 38 };
  expect(fitViolations(fullBeard, fitFrameFor('santabeard', 'mouth'))).toEqual([]);
  for (const moustache of ['walrus', 'handlebar', 'pencil', 'chevron', 'fumanchu']) {
    expect(fitViolations(fullBeard, fitFrameFor(moustache, 'mouth'))).not.toEqual([]);
  }
});

it('allows aviatorcap at +3 but still rejects +4, without relaxing other head frames', () => {
  const slot = SLOT_FRAMES['head-top'];
  expect(slot).toEqual({ x0: -48, y0: -42, x1: 48, y1: 18 });
  // Keep the preview envelope unchanged; its identity also controls thumbnail crops.
  expect(fitFrameFor('aviatorcap', 'head-top')).toBe(slot);
  // Main's drawn bottom is y=17: +3 reaches 20, +4 reaches 21.
  const lowered = { x0: -25, y0: -12, x1: 26, y1: 20 };
  expect(fitViolations(lowered, slot)).toEqual(['ragt 2 px über den Slot-Rahmen nach unten']);
  expect(fitViolations(lowered, slot, 1, 'aviatorcap')).toEqual([]);
  expect(fitViolations({ ...lowered, y1: 21 }, slot, 1, 'aviatorcap')).toEqual([
    'ragt 2 px über den Slot-Rahmen nach unten',
  ]);
  for (const [id, part] of Object.entries(PARTS)) {
    if (id === 'aviatorcap') continue;
    const frame = fitFrameFor(id, part.anchor);
    expect(fitViolations(lowered, frame, 1, id), id).toEqual(fitViolations(lowered, frame));
  }
  // The allowance cannot leak to another frame or another edge.
  expect(fitViolations(lowered, { ...slot }, 1, 'aviatorcap')).not.toEqual([]);
  for (const overflow of [{ x0: -50 }, { x1: 50 }, { y0: -44 }]) {
    expect(fitViolations({ ...lowered, ...overflow }, slot, 1, 'aviatorcap')).toHaveLength(1);
  }
});
