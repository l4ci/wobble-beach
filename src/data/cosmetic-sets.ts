/**
 * Cosmetic sets (#1282): existing items that belong together and sell as one offer. A set owns nothing of its own:
 * buying it buys the missing parts, so ownership, save and sync stay per item. "Cosmetic set" in code, because
 * "set" already means a volleyball set; the visible label is `screens.cosmeticSet.<id>`.
 */
export interface CosmeticSet { id: string; items: readonly string[] }

export const COSMETIC_SETS: readonly CosmeticSet[] = [
  { id: 'santa', items: ['santahat', 'santabeard', 'santaoutfit'] },
  { id: 'elf', items: ['elfhat', 'elfoutfit'] },
];

/** A set costs the sum of its missing parts minus this share, rounded down to whole gold. */
export const SET_DISCOUNT_PERCENT = 20;

export const cosmeticSetById = (id: string): CosmeticSet | undefined => COSMETIC_SETS.find(s => s.id === id);

/** Number of sets whose every part is in the inventory. */
export const completeSets = (inventory: readonly string[], sets: readonly CosmeticSet[] = COSMETIC_SETS): number =>
  sets.filter(s => s.items.every(id => inventory.includes(id))).length;
