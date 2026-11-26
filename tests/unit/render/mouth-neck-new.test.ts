import { describe, expect, it } from 'vitest';
import { ITEMS, itemById } from '../../../src/data/items';
import { deScreens } from '../../../src/i18n/lang/de/screens';
import { enScreens } from '../../../src/i18n/lang/en/screens';
import { PARTS, partForItem } from '../../../src/render/skins/registry';

/** #676: drei neue Mund- und drei neue Halsteile. Slot, Anker, Varianten, Namen (de/en). */
const NEW: ReadonlyArray<readonly [string, 'mouth' | 'neck', number]> = [
  ['tongue', 'mouth', 2], ['lollipop', 'mouth', 3], ['fangs', 'mouth', 2],
  ['whistle', 'neck', 3], ['bowtie', 'neck', 3], ['goldmedal', 'neck', 0],
];

describe.each(NEW)('Teil %s', (id, slot, variants) => {
  it('ist registriert, im richtigen Slot und zum Stufen-Preis', () => {
    expect(PARTS[id]?.anchor).toBe(slot);
    expect(itemById(id)?.slot).toBe(slot);
    expect(itemById(id)!.price).toBe(({ tongue: 20, lollipop: 20, fangs: 90, whistle: 40, bowtie: 40, goldmedal: 110 } as Record<string, number>)[id]);
    const vs = ITEMS.filter(i => i.part === id && i.id !== id);
    expect(vs).toHaveLength(variants);
    for (const v of vs) expect(partForItem(v.id)!.tint).toEqual(v.tint);
  });
  it('hat deutschen und englischen Namen', () => {
    expect(deScreens[`screens.item.${id}` as keyof typeof deScreens]).toBeTruthy();
    expect(enScreens[`screens.item.${id}` as keyof typeof enScreens]).toBeTruthy();
  });
});

/** Zeichnet ein Teil mit Recorder-Kontext; liefert die x-Koordinaten aller Pfadpunkte im Bildschirmraum (ohne Rotation, Skala 1). */
function xs(id: string, facing: 1 | -1): number[] {
  const out: number[] = [];
  let tx = 0, sx = 1;
  const ctx = new Proxy({}, {
    get: (_t, k) => {
      if (k === 'translate') return (x: number) => { tx += x * sx; };
      if (k === 'scale') return (x: number) => { sx *= x; };
      if (k === 'moveTo' || k === 'lineTo') return (x: number) => { out.push(tx + x * sx); };
      if (k === 'rect') return (x: number, _y: number, w: number) => { out.push(tx + x * sx, tx + (x + w) * sx); };
      if (k === 'arc' || k === 'ellipse') return (x: number, _y: number, r: number) => { out.push(tx + (x - r) * sx, tx + (x + r) * sx); };
      return () => {};
    },
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
  const frame = { x: 0, y: 0, scale: 1, rot: 0, facing, palette: {}, gaze: 0 } as never;
  PARTS[id]!.draw(ctx, frame);
  return out.sort((a, b) => a - b);
}

describe.each(['bowtie', 'goldmedal'])('%s spiegelt mit der Blickrichtung', id => {
  it('facing -1 ist facing 1 an x = 0 gespiegelt (Ausdehnung links/rechts)', () => {
    // Nur die Ausdehnung: die Ziffer auf der Medaille ist bewusst nicht gespiegelt.
    const a = xs(id, 1), b = xs(id, -1);
    expect(a[0]).toBeCloseTo(-b[b.length - 1]!, 6);
    expect(a[a.length - 1]).toBeCloseTo(-b[0]!, 6);
  });
});
