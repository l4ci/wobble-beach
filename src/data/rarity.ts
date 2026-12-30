import { COSMETICS, recordItemIds } from './cosmetic-records';
import type { CosmeticSet } from './cosmetic-sets';
import type { ItemSlot } from './items';

/** Shop price bands, in steps of 10 gold. Gold is the fixed 1000-gold exception. */
export const RARITIES = {
  pebble: { min: 20, max: 80 },
  shell: { min: 90, max: 180 },
  starfish: { min: 200, max: 380 },
  pearl: { min: 400, max: 700 },
} as const;
export type Rarity = keyof typeof RARITIES;

/** Minimum player level for a new purchase of each permanent rarity. */
export const RARITY_LEVEL: Readonly<Record<Rarity, number>> = { pebble: 1, shell: 10, starfish: 20, pearl: 30 };

const SEASONAL_IDS: ReadonlySet<string> = new Set(COSMETICS.filter(record => record.season !== undefined).flatMap(recordItemIds));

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

/** Seasonal and unrated items have no purchase gate. Derive exemptions from records to avoid an items/rarity cycle. */
export function gateLevelOf(id: string): number | null {
  const rarity = rarityOf(id);
  return rarity === null || SEASONAL_IDS.has(id) ? null : RARITY_LEVEL[rarity];
}

/** A set requires its rarest non-seasonal member, including members already owned. */
export function setGateLevel(set: Pick<CosmeticSet, 'items'>): number | null {
  const gates = set.items.map(gateLevelOf).filter((level): level is number => level !== null);
  return gates.length ? Math.max(...gates) : null;
}

export type ColorTier = 1 | 2 | 3 | 4 | 5;
/** Colour ladder: 1 richest, 5 base/pastel. Every body colour and variant is explicit; no colours.ts runtime import. */
export const COLOR_TIER: Readonly<Record<string, ColorTier>> = {
  'Gold': 1, 'gold': 1, 'roségold': 1,
  'Lila': 2, 'Lavendel': 2, 'Magenta': 2, 'Beere': 2, 'lila': 2,
  'Schwarz': 3, 'Weiß': 3, 'schwarz': 3, 'weiß': 3, 'silber': 3,
  'Bordeaux': 4, 'Senf': 4, 'Oliv': 4, 'Limette': 4, 'Dunkelgrün': 4, 'Petrol': 4,
  'Navy': 4, 'Pink': 4, 'Schneemann': 4, 'Sonnenuntergang': 4, 'Tarnfarbe': 4, 'Zebra': 4,
  'Leopard': 4, 'Pastellregenbogen': 4, 'Giraffe': 4, 'Kuh': 4, 'Tiger': 4, 'Dalmatiner': 4,
  'Frosch': 4, 'Konfetti': 4, 'Herzen': 4, 'Kleeblatt': 4, 'Ostereier': 4, 'Skelett': 4,
  'Zombie': 4, 'Lebkuchen': 4, 'Raureif': 4, 'Brandung': 4, 'Koi': 4, 'Einhorn': 4, 'Blumenwiese': 4, 'Eistrio': 4, 'Herbstlaub': 4,
  'Rot': 5, 'Koralle': 5, 'Pfirsich': 5, 'Orange': 5, 'Braun': 5, 'Sand': 5,
  'Gelb': 5, 'Grün': 5, 'Mint': 5, 'Türkis': 5, 'Hellblau': 5, 'Blau': 5,
  'Rosa': 5, 'Grau': 5, 'base': 5, 'blau': 5, 'blond': 5, 'braun': 5,
  'gelb': 5, 'grau': 5, 'grün': 5, 'rosa': 5, 'rot': 5,
};

/** Ten-gold steps above the band minimum: small face parts low, hair/neck middle, head/body high. */
export const SLOT_STEP: Readonly<Record<ItemSlot, number>> = {
  eyes: 0, 'eye-line': 0, mouth: 0, hair: 2, neck: 2, headShape: 4, 'head-top': 4, body: 4,
};
export const KIND_STEP = { ball: 2, color: 2 } as const;
const RECORD_BY_ID = new Map(COSMETICS.flatMap(record => recordItemIds(record).map(id => [id, record] as const)));

/** Balls and untinted parts use the base step; a body's colour name and a part's variant name use the ladder. */
export function colorTierOf(id: string): ColorTier {
  const record = RECORD_BY_ID.get(id);
  const name = record?.kind === 'ball' ? 'base' : record?.kind === 'color' ? id.slice('color:'.length) : id.split(':')[1] ?? 'base';
  return COLOR_TIER[name] ?? 5;
}

/** One price rule for every sold kind; free and level rewards stay unsold. */
export function priceOf(id: string): number {
  const rarity = rarityOf(id), record = RECORD_BY_ID.get(id);
  if (!rarity || !record) return id === 'color:Gold' ? 1000 : 0;
  if (record.price !== undefined) return record.price;
  const band = RARITIES[rarity];
  const step = record.kind === 'part' || record.kind === 'variant' ? SLOT_STEP[record.slot] : KIND_STEP[record.kind];
  return Math.min(band.max, Math.round((band.min + (step + 5 - colorTierOf(id)) * 10) / 10) * 10);
}

/** Catalogue metadata. Null rarity is reserved for unsold cosmetics and the Gold exception. */
export function rarityMetadata(id: string): { rarity?: Rarity; price: number } {
  const rarity = rarityOf(id), price = priceOf(id);
  return rarity ? { rarity, price } : { price };
}
