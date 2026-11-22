import { expect, it } from 'vitest';
import { COSMETIC_SETS, completeSets, cosmeticSetById } from '../../../src/data/cosmetic-sets';
import { itemById } from '../../../src/data/items';

it('every set part is a catalog item, no level reward, and no two parts share a slot', () => {
  for (const set of COSMETIC_SETS) {
    const items = set.items.map(id => itemById(id));
    expect(items.every(Boolean), `${set.id}: every part exists`).toBe(true);
    expect(items.filter(i => i?.level !== undefined), `${set.id}: no level reward`).toEqual([]);
    const slots = items.map(i => i!.slot);
    expect(new Set(slots).size, `${set.id}: one part per slot (${slots.join(', ')})`).toBe(slots.length);
    expect(set.items.length, `${set.id}: a set has at least two parts`).toBeGreaterThanOrEqual(2);
  }
  expect(new Set(COSMETIC_SETS.map(s => s.id)).size).toBe(COSMETIC_SETS.length);
});

it('ships Santa and Elf from the winter items', () => {
  expect(cosmeticSetById('santa')?.items).toEqual(['santahat', 'santabeard', 'santaoutfit']);
  expect(cosmeticSetById('elf')?.items).toEqual(['elfhat', 'elfoutfit']);
});

it('counts complete sets only', () => {
  expect(completeSets(['santahat', 'santabeard'])).toBe(0);
  expect(completeSets(['santahat', 'santabeard', 'santaoutfit', 'elfhat'])).toBe(1);
  expect(completeSets(['santahat', 'santabeard', 'santaoutfit', 'elfhat', 'elfoutfit'])).toBe(2);
});
