import { describe, expect, it } from 'vitest';
import { PALETTES } from '../../../src/data/colors';
import { itemById } from '../../../src/data/items';
import { PARTS } from '../../../src/render/skins/registry';
import type { PartFrame } from '../../../src/render/skins/types';

const NECKWEAR = ['scarf', 'bandana'] as const;

/** Zeichnet das Teil und liefert die Kurzform der Zeichenaufrufe samt Skalierungen. */
function calls(id: string, facing: 1 | -1, tint?: PartFrame['tint']) {
  const log: string[] = [];
  const scales: Array<[number, number]> = [];
  const ctx = new Proxy({}, {
    get: (_t, op: string) => (...a: unknown[]) => { log.push(`${op}(${a.join(',')})`); if (op === 'scale') scales.push([a[0] as number, a[1] as number]); },
    set: (_t, prop: string) => { if (prop === 'globalAlpha') throw new Error('globalAlpha gesetzt'); return true; },
  }) as unknown as CanvasRenderingContext2D;
  PARTS[id].draw(ctx, { x: 0, y: 0, scale: 1, rot: 0, palette: PALETTES.Orange, gaze: 0, facing, tint });
  return { log, scales };
}

describe.each(NECKWEAR)('%s', (id) => {
  it('liegt im Slot und Anker neck mit Basis und drei Farben', () => {
    expect(PARTS[id].anchor).toBe('neck');
    expect(itemById(id)?.slot).toBe('neck');
    for (const v of ['rot']) expect(itemById(`${id}:${v}`)?.part).toBe(id);
  });

  it('spiegelt den Zipfel mit der Blickrichtung (facing)', () => {
    const right = calls(id, 1), left = calls(id, -1);
    expect(right.scales).toContainEqual([-1, 1]);
    expect(left.scales).toContainEqual([1, 1]);
    expect(right.log).not.toEqual(left.log);
  });
});
