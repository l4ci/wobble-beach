import type { SeasonId } from '../data/seasons';
import { SET_DISCOUNT_PERCENT, type CosmeticSet } from '../data/cosmetic-sets';
import { cosmeticById, itemInSeason, type CosmeticItem, type Item } from '../data/items';

/** What a set offers this inventory now (#1282). */
export interface SetOffer {
  set: CosmeticSet;
  owned: string[];
  missing: string[];
  /** Sum of the missing parts' single prices (shown struck through). */
  fullPrice: number;
  /** The set price: `fullPrice` minus the discount, rounded down on the sum. */
  price: number;
  /** Every part is on sale now: in season and not a level reward. A complete set stays offered (shown without a purchase). */
  offered: boolean;
  complete: boolean;
}

const partOf = (id: string, catalog?: readonly Item[]): CosmeticItem | undefined => catalog?.find(i => i.id === id) ?? cosmeticById(id);

/** Owned and missing parts, prices and whether the set is on sale, for this inventory and these active seasons. */
export function setOffer(inventory: readonly string[], set: CosmeticSet, seasons: readonly SeasonId[] = [], catalog?: readonly Item[]): SetOffer {
  const parts = set.items.map(id => partOf(id, catalog));
  const owned = set.items.filter(id => inventory.includes(id)), missing = set.items.filter(id => !inventory.includes(id));
  const fullPrice = missing.reduce((sum, id) => sum + (partOf(id, catalog)?.price ?? 0), 0);
  const offered = parts.every(item => item !== undefined && !('level' in item && item.level !== undefined) && itemInSeason(item, seasons));
  return { set, owned, missing, fullPrice, price: Math.floor(fullPrice * (100 - SET_DISCOUNT_PERCENT) / 100), offered, complete: missing.length === 0 };
}
