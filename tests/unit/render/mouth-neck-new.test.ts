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
  it('ist registriert, im richtigen Slot und zum Slot-Preis', () => {
    expect(PARTS[id]?.anchor).toBe(slot);
    expect(itemById(id)?.slot).toBe(slot);
    expect(itemById(id)!.price).toBe(itemById(slot === 'mouth' ? 'walrus' : 'scarf')!.price);
    const vs = ITEMS.filter(i => i.part === id && i.id !== id);
    expect(vs).toHaveLength(variants);
    for (const v of vs) expect(partForItem(v.id)!.tint).toEqual(v.tint);
  });
  it('hat deutschen und englischen Namen', () => {
    expect(deScreens[`screens.item.${id}` as keyof typeof deScreens]).toBeTruthy();
    expect(enScreens[`screens.item.${id}` as keyof typeof enScreens]).toBeTruthy();
  });
});
