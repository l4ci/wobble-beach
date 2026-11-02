import { describe, expect, it } from 'vitest';
import { PALETTES } from '../../../src/data/colors';
import { ITEMS, itemById } from '../../../src/data/items';
import { PARTS, partForItem } from '../../../src/render/skins/registry';
import type { PartFrame } from '../../../src/render/skins/types';

const BELTS = ['piratebelt', 'leatherbelt'] as const;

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

describe('Gürtel', () => {
  it('liegen im Taillen-Slot, folgen dem Anker und zeichnen balanciert ohne Transparenz', () => {
    for (const id of BELTS) {
      expect(PARTS[id], id).toBeDefined();
      expect(PARTS[id].id).toBe(id);
      expect(PARTS[id].anchor).toBe('waist');
      const { calls, colors } = record(PARTS[id].draw, 1);
      const n = (op: string) => calls.filter((c) => c.startsWith(`${op}(`)).length;
      expect(n('save'), id).toBe(n('restore'));
      expect(n('translate'), id).toBeGreaterThan(0);
      expect(n('rotate'), id).toBeGreaterThan(0);
      expect(colors.some((c) => c.includes('rgba(')), id).toBe(false);
    }
  });

  it('sind symmetrisch: keine Spiegelung über facing', () => {
    for (const id of BELTS) expect(PARTS[id], id).toBeDefined();
    for (const id of BELTS) expect(record(PARTS[id].draw, -1).calls).toEqual(record(PARTS[id].draw, 1).calls);
  });

  it('Variantenfarbe ersetzt die Standardfarbe', () => {
    const tint = { fill: '#123456', edge: '#654321' };
    for (const id of BELTS) {
      expect(PARTS[id], id).toBeDefined();
      expect(record(PARTS[id].draw, 1, tint).colors, id).toContain('#123456');
      expect(record(PARTS[id].draw, 1).colors, id).not.toContain('#123456');
    }
  });

  it('sind im Shop: Basis 100, Varianten 60, Taillen-Slot', () => {
    for (const id of BELTS) {
      expect(itemById(id), id).toBeDefined();
      const base = itemById(id)!;
      expect(base.slot).toBe('waist');
      expect(base.price).toBe(100);
      expect(partForItem(id)).toBeDefined();
      for (const v of ITEMS.filter((i) => i.part === id && i.id !== id)) {
        expect(v.price).toBe(60);
        expect(v.tint).toBeDefined();
        expect(partForItem(v.id)!.tint).toEqual(v.tint);
      }
    }
    expect(itemById('leatherbelt:schwarz')).toBeDefined();
    expect(itemById('leatherbelt:braun')).toBeDefined();
    expect(ITEMS.filter((i) => i.part === 'piratebelt' && i.id !== 'piratebelt').length).toBeGreaterThan(0);
  });

  it('Schwarz und Braun sind echte dunkle Tints, nicht die Spielerpaletten', () => {
    expect(itemById('leatherbelt:schwarz')).toBeDefined();
    const black = itemById('leatherbelt:schwarz')!.tint!;
    expect(black.fill).not.toBe(PALETTES.Schwarz.base);
    expect(black.edge).not.toBe(PALETTES.Schwarz.line);   // Palette hat helle Kontur
    expect(itemById('leatherbelt:braun')!.tint!.fill).not.toBe(PALETTES.Braun.base);
  });
});
