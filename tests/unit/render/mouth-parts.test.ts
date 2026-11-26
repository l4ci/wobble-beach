import { describe, expect, it } from 'vitest';
import { ITEMS, itemById } from '../../../src/data/items';
import { PALETTES } from '../../../src/data/colors';
import { deScreens } from '../../../src/i18n/lang/de/screens';
import { enScreens } from '../../../src/i18n/lang/en/screens';
import { PARTS, partForItem } from '../../../src/render/skins/registry';
import type { PartFrame } from '../../../src/render/skins/types';

/** Neue Mund-Teile, die keine Haar-Schnurrbärte sind (eigene Lippenfarben). */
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

describe.each(MOUTH_PARTS)('Mund-Teil %s', (id) => {
  it('ist im Slot mouth am Mund-Anker registriert, mit Basis und Farbvarianten', () => {
    expect(PARTS[id]).toBeDefined();
    expect(PARTS[id].id).toBe(id);
    expect(PARTS[id].anchor).toBe('mouth');
    expect(itemById(id)?.slot).toBe('mouth');
    const variants = ITEMS.filter((i) => i.part === id && i.id !== id);
    expect(variants.length).toBeGreaterThanOrEqual(3);
    for (const v of variants) {
      expect(v.slot).toBe('mouth');
      expect(v.price).toBe(v.id === 'lipstick:lila' ? 120 : v.id.endsWith(':lila') ? 50 : v.id.endsWith(':schwarz') ? 40 : 20);
      expect(partForItem(v.id)!.tint).toEqual(v.tint);
    }
    expect(itemById(id)!.price).toBe(20);
  });

  it('folgt dem Anker und zeichnet ausgewogen ohne Transparenz', () => {
    const { calls, colors } = record(PARTS[id].draw);
    const n = (op: string) => calls.filter((c) => c.startsWith(`${op}(`)).length;
    expect(n('save')).toBe(n('restore'));
    expect(n('translate')).toBeGreaterThan(0);
    expect(n('rotate')).toBeGreaterThan(0);
    expect(colors.some((c) => c.includes('rgba('))).toBe(false);
  });

  it('Variantenfarbe ersetzt die Standardfarbe', () => {
    const tint = { fill: '#123456', edge: '#654321' };
    expect(record(PARTS[id].draw, tint).colors).toContain('#123456');
    expect(record(PARTS[id].draw).colors).not.toContain('#123456');
  });

  it('Name und Varianten sind in allen Sprachen übersetzt', () => {
    for (const lang of [deScreens, enScreens] as Record<string, string>[]) {
      expect(lang[`screens.item.${id}`], id).toBeTruthy();
      for (const i of ITEMS.filter((x) => x.part === id && x.id.includes(':'))) {
        expect(lang[`screens.variant.${i.id.split(':')[1]}`], i.id).toBeTruthy();
      }
    }
  });
});

describe('Breites Grinsen', () => {
  it('Zähne bleiben weiß, auch mit Variantenfarbe', () => {
    const tint = { fill: '#123456', edge: '#654321' };
    expect(record(PARTS.biggrin.draw, tint).colors).toContain('#ffffff');
    expect(record(PARTS.biggrin.draw).colors).toContain('#ffffff');
  });
});
