import type { ColorName } from '../data/colors';
import type { BallId } from '../data/balls';
import type { SeasonId } from '../data/seasons';
import { SET_CATEGORIES, SET_DISCOUNT_PERCENT, type CosmeticSet, type SetCategory } from '../data/cosmetic-sets';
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

/**
 * The price of a set from its missing parts' single prices: their sum minus `SET_DISCOUNT_PERCENT`, rounded down on the sum,
 * not per part. The one set pricing rule: the client offer and the server quote (#1433) both price a set here.
 */
export const setPrice = (partPrices: readonly number[]): number =>
  Math.floor(partPrices.reduce((sum, p) => sum + p, 0) * (100 - SET_DISCOUNT_PERCENT) / 100);

const partOf = (id: string, catalog?: readonly Item[]): CosmeticItem | undefined => catalog?.find(i => i.id === id) ?? cosmeticById(id);

/** Owned and missing parts, prices and whether the set is on sale, for this inventory and these active seasons. */
export function setOffer(inventory: readonly string[], set: CosmeticSet, seasons: readonly SeasonId[] = [], catalog?: readonly Item[]): SetOffer {
  const parts = set.items.map(id => partOf(id, catalog));
  const owned = set.items.filter(id => inventory.includes(id)), missing = set.items.filter(id => !inventory.includes(id));
  const partPrices = missing.map(id => partOf(id, catalog)?.price ?? 0);
  const offered = parts.every(item => item !== undefined && !('level' in item && item.level !== undefined) && itemInSeason(item, seasons));
  const fullPrice = partPrices.reduce((sum, p) => sum + p, 0);
  return { set, owned, missing, fullPrice, price: setPrice(partPrices), offered, complete: missing.length === 0 };
}

/** The season of a set with seasonal parts (all of one season, #1686), else undefined. */
export function setSeason(set: CosmeticSet, catalog?: readonly Item[]): SeasonId | undefined {
  for (const id of set.items) { const item = partOf(id, catalog); if (item && 'season' in item && item.season) return item.season; }
  return undefined;
}

export interface SetSection<T> { category: SetCategory; entries: T[] }

/**
 * Entries grouped by their set's category (#1734): the fixed `SET_CATEGORIES` order, list order inside a category, no empty
 * category. Holidays comes first while one of its sets is in season, so the current holiday sets lead the view.
 */
export function setSections<T>(entries: readonly T[], setOf: (entry: T) => CosmeticSet, seasons: readonly SeasonId[] = [], catalog?: readonly Item[]): SetSection<T>[] {
  const sections = SET_CATEGORIES.map((category): SetSection<T> => ({ category, entries: entries.filter(e => setOf(e).category === category) })).filter(s => s.entries.length > 0);
  const holidays = sections.find(s => s.category === 'holidays');
  const current = holidays?.entries.some(e => { const season = setSeason(setOf(e), catalog); return !!season && seasons.includes(season); });
  return current ? [holidays!, ...sections.filter(s => s !== holidays)] : sections;
}

/** Resolve set parts through the catalogue for wearing and drawing. Data tests enforce one colour and ball per set. */
export function setLoadoutIds(set: Pick<CosmeticSet, 'items'>): { parts: string[]; color?: ColorName; ball?: BallId } {
  const loadout: { parts: string[]; color?: ColorName; ball?: BallId } = { parts: [] };
  for (const id of set.items) {
    const item = cosmeticById(id);
    if (!item) throw new Error(`unknown set part: ${id}`);
    if ('slot' in item) loadout.parts.push(id);
    else if (item.kind === 'color') loadout.color = item.color;
    else loadout.ball = item.id;
  }
  return loadout;
}
