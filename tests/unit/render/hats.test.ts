import { describe, expect, it } from 'vitest';
import { PALETTES } from '../../../src/data/colors';
import { ITEMS, itemById } from '../../../src/data/items';
import { PARTS, partForItem } from '../../../src/render/skins/registry';
import type { PartFrame } from '../../../src/render/skins/types';

const HATS = ['napoleon', 'crown', 'pirate', 'bikehelmet', 'soldierhelmet', 'wizard'] as const;
/** Gerichtete Hüte spiegeln sich über `facing`; die Krone ist symmetrisch und braucht es nicht. */
const DIRECTED = HATS.filter((h) => h !== 'crown');

function record(draw: (ctx: CanvasRenderingContext2D, f: PartFrame) => void, facing: 1 | -1, tint?: PartFrame['tint']) {
  const calls: string[] = [];
  const colors: string[] = [];
  const ctx = new Proxy({}, {
    get: (_t, op: string) => (...args: unknown[]) => { calls.push(`${op}(${args.join(',')})`); },
    set: (_t, prop: string, v: unknown) => {
      if (prop === 'globalAlpha') throw new Error('globalAlpha gesetzt');
      if (prop === 'fillStyle' || prop === 'strokeStyle') colors.push(String(v));
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  draw(ctx, { x: 0, y: 0, scale: 1, rot: 0, palette: PALETTES.Orange, gaze: 0, facing, tint });
  return { calls, colors };
}

describe('sechs neue Hüte', () => {
  it('liegen im Kopf-Slot und zeichnen balanciert ohne Transparenz', () => {
    for (const id of HATS) {
      expect(PARTS[id], id).toBeDefined();
      expect(PARTS[id].id).toBe(id);
      expect(PARTS[id].anchor).toBe('head-top');
      const { calls, colors } = record(PARTS[id].draw, 1);
      const n = (op: string) => calls.filter((c) => c.startsWith(`${op}(`)).length;
      expect(n('save'), id).toBe(n('restore'));
      expect(n('save'), id).toBeGreaterThan(0);
      expect(n('fill') + n('stroke'), id).toBeGreaterThan(0);
      expect(colors.some((c) => c.includes('rgba(')), id).toBe(false);
    }
  });

  it('gerichtete Hüte spiegeln über facing, die Krone nicht', () => {
    for (const id of DIRECTED) {
      expect(record(PARTS[id].draw, 1).calls.some((c) => c.startsWith('scale(-1')), id).toBe(false);
      expect(record(PARTS[id].draw, -1).calls.some((c) => c.startsWith('scale(-1')), id).toBe(true);
    }
    expect(record(PARTS.crown.draw, -1).calls).toEqual(record(PARTS.crown.draw, 1).calls);
  });

  it('Variantenfarbe ersetzt die Standardfarbe', () => {
    const tint = { fill: '#123456', edge: '#654321' };
    for (const id of HATS) {
      expect(record(PARTS[id].draw, 1, tint).colors, id).toContain('#123456');
      expect(record(PARTS[id].draw, 1).colors, id).not.toContain('#123456');
    }
  });

  it('sind im Shop: Basis 100 Gold, Varianten 60, Farben aus den Paletten', () => {
    for (const id of HATS) {
      const base = itemById(id)!;
      expect(base.slot).toBe('head-top');
      expect(base.price).toBe(100);
      expect(base.tint).toBeUndefined();
      for (const v of ITEMS.filter((i) => i.part === id && i.id !== id)) {
        expect(v.price).toBe(60);
        expect(v.tint).toBeDefined();
        expect(partForItem(v.id)!.tint).toEqual(v.tint);
      }
      expect(partForItem(id)).toBeDefined();
    }
    expect(ITEMS.filter((i) => i.part === 'napoleon' && i.id !== 'napoleon').length).toBeGreaterThan(0);
  });
});
