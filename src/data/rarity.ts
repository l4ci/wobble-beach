import { COSMETICS, recordItemIds } from './cosmetic-records';

/** Four shop rarities. Prices and placement are a look-check proposal for #1106.
 * A weekly quest pays 100 or 150 gold: an entry item fits one reward, a Pearl takes saving.
 * Free/level rewards remain unsold; Gold retains its decided 1000-gold exception.
 */
export const RARITIES = {
  pebble: { price: 60 },
  shell: { price: 110 },
  starfish: { price: 200 },
  pearl: { price: 400 },
} as const;
export type Rarity = keyof typeof RARITIES;

/** Tier of every item id, from the records: a variant takes its own tier when the record names one, else its part's. */
const RARITY_BY_ID = new Map<string, Rarity>(COSMETICS.flatMap(record => recordItemIds(record).flatMap(id => {
  const variant = id.split(':')[1];
  const tier = (record.kind === 'part' && variant !== undefined ? record.variantRarity?.[variant] : undefined) ?? record.rarity;
  return tier ? [[id, tier] as const] : [];
})));

/** Pure metadata lookup by item id: no inventory migration or financial side effect. Unknown and unsold IDs have no rarity. */
export function rarityOf(id: string): Rarity | null {
  return RARITY_BY_ID.get(id) ?? null;
}

/** Catalogue metadata. Null rarity is reserved for unsold cosmetics and the Gold exception. */
export function rarityMetadata(id: string): { rarity?: Rarity; price: number } {
  const rarity = rarityOf(id);
  return rarity ? { rarity, price: RARITIES[rarity].price } : { price: id === 'color:Gold' ? 1000 : 0 };
}
