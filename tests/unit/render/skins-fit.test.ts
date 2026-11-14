import { describe, expect, it } from 'vitest';
import { fitFrameFor, fitViolations } from '../../../src/render/skins/fit';
import { PARTS } from '../../../src/render/skins/registry';
import { ITEMS } from '../../../src/data/items';

const FRAME = { x0: -20, y0: -10, x1: 20, y1: 10 };

describe('fitViolations', () => {
  it('meldet nichts, wenn das Teil im Rahmen liegt (auch am Rand mit Toleranz)', () => {
    expect(fitViolations({ x0: -20, y0: -10, x1: 20, y1: 10 }, FRAME)).toEqual([]);
    expect(fitViolations({ x0: -21, y0: -10, x1: 20, y1: 11 }, FRAME, 1)).toEqual([]);
  });
  it('nennt jede verletzte Seite mit Überstand in px', () => {
    const msgs = fitViolations({ x0: -25, y0: -10, x1: 20, y1: 14 }, FRAME);
    expect(msgs).toHaveLength(2);
    expect(msgs[0]).toMatch(/5 px.*links/);
    expect(msgs[1]).toMatch(/4 px.*unten/);
  });
  it('meldet ein Teil, das nichts zeichnet', () => {
    expect(fitViolations(null, FRAME)).toHaveLength(1);
  });
});

describe('Registrierung', () => {
  it('jedes Teil hat Items, und Anker und Item-Slot stimmen überein', () => {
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
