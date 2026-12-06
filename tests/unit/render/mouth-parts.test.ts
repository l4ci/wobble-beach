import { describe, expect, it } from 'vitest';
import { ITEMS, itemById } from '../../../src/data/items';
import { priceOf } from '../../../src/data/rarity';
import { PALETTES } from '../../../src/data/colors';
import { deScreens } from '../../../src/i18n/lang/de/screens';
import { enScreens } from '../../../src/i18n/lang/en/screens';
import { PARTS, partForItem } from '../../../src/render/skins/registry';
import type { PartFrame } from '../../../src/render/skins/types';

/** New mouth parts that are not hair mustaches (own lip colours). */
const MOUTH_PARTS = ['lipstick', 'biggrin'] as const;

function record(draw: (ctx: CanvasRenderingContext2D, f: PartFrame) => void, tint?: PartFrame['tint']) {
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
  draw(ctx, { x: 0, y: 0, scale: 1, rot: 0, palette: PALETTES.Orange, gaze: 0, facing: 1, tint });
  return { calls, colors };
}

describe.each(MOUTH_PARTS)('mouth part %s', (id) => {
  it('is registered in slot mouth at the mouth anchor, with base and colour variants', () => {
    expect(PARTS[id]).toBeDefined();
    expect(PARTS[id].id).toBe(id);
    expect(PARTS[id].anchor).toBe('mouth');
    expect(itemById(id)?.slot).toBe('mouth');
    const variants = ITEMS.filter((i) => i.part === id && i.id !== id);
    expect(variants.length).toBeGreaterThanOrEqual(3);
    for (const v of variants) {
      expect(v.slot).toBe('mouth');
      expect(v.price, v.id).toBe(priceOf(v.id));
      expect(v.price, v.id).toBeGreaterThan(0);
      expect(partForItem(v.id)!.tint).toEqual(v.tint);
    }
    expect(itemById(id)!.price).toBe(priceOf(id));
    expect(itemById(id)!.price).toBeGreaterThan(0);
  });

  it('follows the anchor and draws balanced without transparency', () => {
    const { calls, colors } = record(PARTS[id].draw);
    const n = (op: string) => calls.filter((c) => c.startsWith(`${op}(`)).length;
    expect(n('save')).toBe(n('restore'));
    expect(n('translate')).toBeGreaterThan(0);
    expect(n('rotate')).toBeGreaterThan(0);
    expect(colors.some((c) => c.includes('rgba('))).toBe(false);
  });

  it('variant colour replaces the default colour', () => {
    const tint = { fill: '#123456', edge: '#654321' };
    expect(record(PARTS[id].draw, tint).colors).toContain('#123456');
    expect(record(PARTS[id].draw).colors).not.toContain('#123456');
  });

  it('name and variants are translated in all languages', () => {
    for (const lang of [deScreens, enScreens] as Record<string, string>[]) {
      expect(lang[`screens.item.${id}`], id).toBeTruthy();
      for (const i of ITEMS.filter((x) => x.part === id && x.id.includes(':'))) {
        expect(lang[`screens.variant.${i.id.split(':')[1]}`], i.id).toBeTruthy();
      }
    }
  });
});

describe('big grin', () => {
  it('teeth stay white, also with a variant colour', () => {
    const tint = { fill: '#123456', edge: '#654321' };
    expect(record(PARTS.biggrin.draw, tint).colors).toContain('#ffffff');
    expect(record(PARTS.biggrin.draw).colors).toContain('#ffffff');
  });
});
