import { SEASON_IDS, type SeasonId } from '../data/seasons';
import { BALL_ITEMS } from '../data/balls';
import { COLOR_ITEMS, FREE_ITEMS, ITEMS, ITEM_SLOT_ORDER, cosmeticById, itemInSeason, type Item, type CosmeticItem } from '../data/items';
import { compareRelease, releaseOf } from '../data/releases';
import type { Profile, ProfileStats } from '../config/types';
import { COSMETIC_SETS, SET_DISCOUNT_PERCENT, cosmeticSetById, type CosmeticSet } from '../data/cosmetic-sets';
import { setOffer, type SetOffer } from './cosmetic-sets';

export type BuyStatus = { kind: 'owned' } | { kind: 'season'; season: SeasonId } | { kind: 'level'; level: number } | { kind: 'buyable' } | { kind: 'short'; missing: number };

/** Alles, was der Shop anbietet: der Katalog ohne die freien Items, nach Slot in `ITEM_SLOT_ORDER` gruppiert (Katalogreihenfolge innerhalb des Slots). */
export function shopItems(seasons: readonly SeasonId[] = [], catalog: readonly Item[] = ITEMS): CosmeticItem[] {
  return [...ITEM_SLOT_ORDER.flatMap((slot) => catalog.filter((i) => i.slot === slot && !FREE_ITEMS.includes(i.id) && i.level === undefined && itemInSeason(i, seasons))), ...BALL_ITEMS.filter(i => !FREE_ITEMS.includes(i.id) && itemInSeason(i, seasons))];
}

function itemOrThrow(id: string, catalog?: readonly Item[]): CosmeticItem {
  const item = catalog?.find(item => item.id === id) ?? cosmeticById(id);
  if (!item) throw new Error(`Unbekanntes Item: ${id}`);
  return item;
}

/** Kaufstatus eines Items für dieses Profil; Besitz geht vor Gold. */
export function buyStatus(p: Profile, st: ProfileStats, id: string, seasons: readonly SeasonId[] = [], catalog?: readonly Item[]): BuyStatus {
  const item = itemOrThrow(id, catalog), { price } = item;
  if (p.inventory.includes(id)) return { kind: 'owned' };
  if (!itemInSeason(item, seasons) && 'season' in item && item.season) return { kind: 'season', season: item.season };
  const level = 'level' in item ? item.level : undefined;
  if (level !== undefined) return { kind: 'level', level };
  return st.gold >= price ? { kind: 'buyable' } : { kind: 'short', missing: price - st.gold };
}

/** Kauf: zieht den Preis ab und legt das Item ins Inventar. Wirft ohne Änderung, wenn besessen oder zu wenig Gold. */
export function buy(p: Profile, st: ProfileStats, id: string, seasons: readonly SeasonId[] = []): void {
  const status = buyStatus(p, st, id, seasons);
  if (status.kind === 'owned') throw new Error(`Item bereits besessen: ${id}`);
  if (status.kind === 'season') throw new Error(`Item außerhalb der Saison: ${id}`);
  if (status.kind === 'level') throw new Error(`Level-Item nicht kaufbar: ${id}`);
  if (status.kind === 'short') throw new Error(`Zu wenig Gold für ${id}: es fehlen ${status.missing}`);
  st.gold -= itemOrThrow(id).price;
  p.inventory.push(id);
}

/** Buy status of a set (#1282): `owned` when complete, `season` while a part is not on sale, else gold against the set price. */
export function setBuyStatus(p: Profile, st: ProfileStats, set: CosmeticSet, seasons: readonly SeasonId[] = [], catalog?: readonly Item[]): BuyStatus {
  const o = setOffer(p.inventory, set, seasons, catalog);
  if (o.complete) return { kind: 'owned' };
  if (!o.offered) {
    // Not on sale: a part out of its season, else a level reward (never sold).
    const parts = set.items.map(id => itemOrThrow(id, catalog));
    const season = parts.find(i => !itemInSeason(i, seasons) && 'season' in i && i.season);
    if (season && 'season' in season && season.season) return { kind: 'season', season: season.season };
    const level = parts.find((i): i is Item => 'level' in i && i.level !== undefined);
    return { kind: 'level', level: level?.level ?? 0 };
  }
  return st.gold >= o.price ? { kind: 'buyable' } : { kind: 'short', missing: o.price - st.gold };
}

/** Set purchase: deducts the set price once and adds every missing part in one step. Throws without change unless buyable. */
export function buySet(p: Profile, st: ProfileStats, setId: string, seasons: readonly SeasonId[] = []): void {
  const set = cosmeticSetById(setId);
  if (!set) throw new Error(`Unbekanntes Set: ${setId}`);
  const status = setBuyStatus(p, st, set, seasons);
  if (status.kind !== 'buyable') throw new Error(`Set nicht kaufbar: ${setId} (${status.kind})`);
  const o = setOffer(p.inventory, set, seasons);
  st.gold -= o.price;
  p.inventory.push(...o.missing);
}

/** The sets on sale now, in list order; complete sets stay as cards without a purchase. */
export function setsShop(owned: readonly string[], seasons: readonly SeasonId[] = [], sets: readonly CosmeticSet[] = [], catalog?: readonly Item[]): SetOffer[] {
  return sets.map(set => setOffer(owned, set, seasons, catalog)).filter(o => o.offered);
}

const seasonal = (item: CosmeticItem): boolean => 'season' in item && item.season !== undefined;

/** Everything the shop sells today: paid colours, then `shopItems`. */
function offer(seasons: readonly SeasonId[], catalog: readonly Item[]): CosmeticItem[] {
  return [...COLOR_ITEMS.filter(i => !FREE_ITEMS.includes(i.id) && itemInSeason(i, seasons)), ...shopItems(seasons, catalog)];
}

/** Every item the shop sells in some season, in shop order: the sale catalogue the server prices purchases from (#1344). */
export function saleCatalogue(catalog: readonly Item[] = ITEMS): CosmeticItem[] {
  return offer(SEASON_IDS, catalog);
}

/** What a catalogue version names: the sold items with their prices and seasons, the sets and the set discount. */
export interface SaleTable { items: readonly CosmeticItem[]; sets: readonly CosmeticSet[]; setDiscountPercent: number }

/**
 * The catalogue version of a sale table (#1949): a 32-bit FNV-1a hash of its content, reduced to the wire range 0..999 999 of
 * `quoteVersion`. Any change to an item's sale status, price or season, a set's parts or the set discount changes it.
 */
export function catalogueVersionOf(table: SaleTable): number {
  const text = JSON.stringify({
    items: table.items.map(i => [i.id, i.price, 'season' in i ? i.season ?? null : null]),
    sets: table.sets.map(s => [s.id, s.items]),
    setDiscountPercent: table.setDiscountPercent,
  });
  let hash = 0x811c9dc5;
  for (let n = 0; n < text.length; n++) hash = Math.imul(hash ^ text.charCodeAt(n), 0x01000193);
  return (hash >>> 0) % 1_000_000;
}

/**
 * Version of the sale catalogue this bundle sells from. A server purchase names it and is refused as stale on any other
 * (#1344, sets #1433). Derived from the table, so it needs no hand edit.
 */
export const CATALOGUE_VERSION = catalogueVersionOf({ items: saleCatalogue(), sets: COSMETIC_SETS, setDiscountPercent: SET_DISCOUNT_PERCENT });

/** Offered items of one part (`cap`, `cap:rot`, …); a ball or colour is a group of one. */
export interface ShopGroup { part: string; items: CosmeticItem[] }

/** Groups shop items by part in their order and leaves out every group whose items are all owned (fully bought, #1061), unless `keepOwned` (the New tab, #1684). */
export function shopGroups(items: readonly CosmeticItem[], owned: readonly string[], keepOwned = false): ShopGroup[] {
  const groups = new Map<string, CosmeticItem[]>();
  for (const item of items) {
    const part = 'part' in item ? item.part : item.id;
    groups.set(part, [...groups.get(part) ?? [], item]);
  }
  return [...groups].filter(([, g]) => keepOwned || g.some(i => !owned.includes(i.id))).map(([part, g]) => ({ part, items: g }));
}

export interface FeaturedShop { newest: { release: string; items: CosmeticItem[] } | null }

/**
 * Featured view (#1061). `newest`: the permanent items (variants included) of the highest release among the permanent items
 * on sale now. Seasonal items stay out of it: they have their own tab (`seasonalShop`, #1236).
 */
export function featuredShop(seasons: readonly SeasonId[] = [], catalog: readonly Item[] = ITEMS): FeaturedShop {
  const permanent = offer(seasons, catalog).filter(i => !seasonal(i));
  const release = permanent.map(releaseOf).filter((v): v is string => v !== undefined).reduce<string | null>((a, b) => a === null || compareRelease(b, a) > 0 ? b : a, null);
  return { newest: release === null ? null : { release, items: permanent.filter(i => releaseOf(i) === release) } };
}

/**
 * The New tab (#1061, renamed from Featured in #1684): the newest release. It stays while every item of it is owned, so the shop
 * never opens empty; single items of older releases are bought in the wardrobe. The id keeps its old name.
 */
export const FEATURED_TAB = 'featured';
/** Season tabs use stable ids; names come from the locale. */
export const SEASONAL_TAB = 'seasonal';
export const seasonTab = (season: SeasonId): `seasonal:${SeasonId}` => `${SEASONAL_TAB}:${season}`;
export const SETS_TAB = 'sets';
export type ShopTabId = typeof FEATURED_TAB | `seasonal:${SeasonId}` | typeof SETS_TAB;
const SHOP_TAB_ORDER: readonly ShopTabId[] = [FEATURED_TAB, ...SEASON_IDS.map(seasonTab), SETS_TAB];
export const shopTabSeason = (id: string): SeasonId | undefined => SEASON_IDS.find(season => seasonTab(season) === id);
/** Old category links and the former combined seasonal tab fall back to New. */
export const isShopTab = (v: string | undefined): v is ShopTabId => SHOP_TAB_ORDER.some(tab => tab === v);

/** Seasonal tab (#1236): the seasonal items on sale now, in shop order. */
export function seasonalShop(seasons: readonly SeasonId[] = [], catalog: readonly Item[] = ITEMS): CosmeticItem[] {
  return offer(seasons, catalog).filter(seasonal);
}

/** New, one tab per active season (also when fully owned), then Sets while something remains to buy. */
export function shopTabs(owned: readonly string[], seasons: readonly SeasonId[] = [], catalog: readonly Item[] = ITEMS, sets: readonly CosmeticSet[] = []): ShopTabId[] {
  return [
    ...(featuredShop(seasons, catalog).newest?.items.length ? [FEATURED_TAB] as const : []),
    ...[...new Set(seasons)].map(seasonTab),
    ...(setsShop(owned, seasons, sets, catalog).some(o => !o.complete) ? [SETS_TAB] as const : []),
  ];
}

/** The tab to show when `active` may have emptied: itself while visible, else the next visible one, else the previous, else null (no release in the catalogue). */
export function nextShopTab(active: ShopTabId, visible: readonly ShopTabId[]): ShopTabId | null {
  if (visible.includes(active)) return active;
  const at = SHOP_TAB_ORDER.indexOf(active);
  const rank = (tab: ShopTabId) => SHOP_TAB_ORDER.indexOf(tab);
  return visible.find(tab => rank(tab) > at) ?? [...visible].reverse().find(tab => rank(tab) < at) ?? null;
}
