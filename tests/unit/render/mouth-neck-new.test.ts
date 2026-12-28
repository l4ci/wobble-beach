import { describe, expect, it } from 'vitest';
import { ITEMS, itemById } from '../../../src/data/items';
import { priceOf } from '../../../src/data/rarity';
import { deCosmetics } from '../../../src/i18n/lang/de/cosmetics';
import { enCosmetics } from '../../../src/i18n/lang/en/cosmetics';
import { PARTS, partForItem } from '../../../src/render/skins/registry';
import { recordingCanvas } from '../fx/recording-canvas';

/** #676: three new mouth and three new neck parts. Slot, anchor, variants, names (de/en). */
const NEW: ReadonlyArray<readonly [string, 'mouth' | 'neck', number]> = [
  ['tongue', 'mouth', 2], ['lollipop', 'mouth', 3], ['fangs', 'mouth', 2],
  ['whistle', 'neck', 3], ['bowtie', 'neck', 3], ['goldmedal', 'neck', 0],
];

describe.each(NEW)('part %s', (id, slot, variants) => {
  it('is registered, in the right slot and at the tier price', () => {
    expect(PARTS[id]?.anchor).toBe(slot);
    expect(itemById(id)?.slot).toBe(slot);
    expect(itemById(id)!.price).toBe(priceOf(id));
    expect(itemById(id)!.price).toBeGreaterThan(0);
    const vs = ITEMS.filter(i => i.part === id && i.id !== id);
    expect(vs).toHaveLength(variants);
    for (const v of vs) expect(partForItem(v.id)!.tint).toEqual(v.tint);
  });
  it('has a German and an English name', () => {
    expect(deCosmetics[`screens.item.${id}` as keyof typeof deCosmetics]).toBeTruthy();
    expect(enCosmetics[`screens.item.${id}` as keyof typeof enCosmetics]).toBeTruthy();
  });
});

/** Draws a part with a recorder context; returns the x coordinates of all path points in screen space (no rotation, scale 1). */
function xs(id: string, facing: 1 | -1): number[] {
  const out: number[] = [];
  let tx = 0, sx = 1;
  const point = (x: number) => { out.push(tx + x * sx); };
  const round = (x: number, _y: number, r: number) => { out.push(tx + (x - r) * sx, tx + (x + r) * sx); };
  const { ctx } = recordingCanvas({ keepState: false, handlers: {
    translate: (x: number) => { tx += x * sx; },
    scale: (x: number) => { sx *= x; },
    moveTo: point, lineTo: point,
    rect: (x: number, _y: number, w: number) => { out.push(tx + x * sx, tx + (x + w) * sx); },
    arc: round, ellipse: round,
  } });
  const frame = { x: 0, y: 0, scale: 1, rot: 0, facing, palette: {}, gaze: 0 } as never;
  PARTS[id]!.draw(ctx, frame);
  return out.sort((a, b) => a - b);
}

describe.each(['bowtie', 'goldmedal'])('%s mirrors with the facing direction', id => {
  it('facing -1 is facing 1 mirrored at x = 0 (extent left/right)', () => {
    // Only the extent: the digit on the medal is deliberately not mirrored.
    const a = xs(id, 1), b = xs(id, -1);
    expect(a[0]).toBeCloseTo(-b[b.length - 1]!, 6);
    expect(a[a.length - 1]).toBeCloseTo(-b[0]!, 6);
  });
});
