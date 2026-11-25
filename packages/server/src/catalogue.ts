import { CATALOGUE_VERSION, COSMETIC_SETS, activeSeasons, saleCatalogue, setPrice, type SeasonId } from '@wobble/shared/match';

/**
 * The server's sale catalogue (#1344): the client's own (`saleCatalogue`, `src/data` prices) at `CATALOGUE_VERSION`, built once.
 * It is not a second price table, so the two cannot drift; a version change refuses every quote of the old one as stale.
 */
export interface CatalogueItem { price: number; season?: SeasonId }

const SALE: ReadonlyMap<string, CatalogueItem> = new Map(saleCatalogue().map(i => [i.id, { price: i.price, ...('season' in i && i.season ? { season: i.season } : {}) }]));

/** The item as the catalogue sells it; null for anything the shop does not sell (free items, level rewards, unknown ids). */
export const catalogueItem = (id: string): CatalogueItem | null => SALE.get(id) ?? null;

export type Quote = { kind: 'ok'; price: number; season: SeasonId | undefined } | { kind: 'stale'; version: number } | { kind: 'not-for-sale' };

/** The price of `itemId` under the quote's catalogue version: stale for any other version than this server's, before the item is looked at. */
export function quote(itemId: string, version: number): Quote {
  if (version !== CATALOGUE_VERSION) return { kind: 'stale', version: CATALOGUE_VERSION };
  const item = SALE.get(itemId);
  return item ? { kind: 'ok', price: item.price, season: item.season } : { kind: 'not-for-sale' };
}

const SETS: ReadonlyMap<string, readonly string[]> = new Map(COSMETIC_SETS.map(s => [s.id, s.items]));

export type SetQuote = { kind: 'ok'; price: number; missing: string[]; seasons: SeasonId[] } | { kind: 'stale'; version: number } | { kind: 'not-for-sale' };

/**
 * The price of set `setId` for an inventory that owns `owned`, under the quote's catalogue version (#1433). Stale for any
 * other version; not for sale for an unknown set or one with a part the shop does not sell. `missing` are the parts the
 * purchase adds, `seasons` the seasons its parts need on sale.
 */
export function quoteSet(setId: string, owned: readonly string[], version: number): SetQuote {
  if (version !== CATALOGUE_VERSION) return { kind: 'stale', version: CATALOGUE_VERSION };
  const parts = SETS.get(setId)?.map(id => ({ id, item: SALE.get(id) }));
  if (!parts || parts.some(p => !p.item)) return { kind: 'not-for-sale' };
  const missing = parts.filter(p => !owned.includes(p.id));
  const seasons = [...new Set(parts.flatMap(p => p.item?.season ? [p.item.season] : []))];
  return { kind: 'ok', price: setPrice(missing.map(p => p.item!.price)), missing: missing.map(p => p.id), seasons };
}

/** The set a sold part belongs to (#1511); null for a part of no set. Parts belong to one set at most (catalogue test). */
const SET_OF: ReadonlyMap<string, string> = new Map(COSMETIC_SETS.flatMap(s => s.items.map(id => [id, s.id] as const)));
export const setOfItem = (itemId: string): string | null => SET_OF.get(itemId) ?? null;
/** The parts of a set in set order; empty for an unknown set. */
export const setParts = (setId: string): readonly string[] => SETS.get(setId) ?? [];

/**
 * How a set booking spreads the set price `total` over its parts' entries (#1511): in proportion to the single `prices`,
 * rounded down, the remainder on the first part. The shares sum to `total`; every part pays at least 1 gold for every set and
 * owned subset of the catalogue (catalogue test), as the ledger's purchase check demands.
 */
export function splitSetPrice(prices: readonly number[], total: number): number[] {
  const full = prices.reduce((a, b) => a + b, 0);
  const shares = prices.map(p => Math.floor(p * total / full));
  shares[0]! += total - shares.reduce((a, b) => a + b, 0);
  return shares;
}

const HOUR = 3_600_000;
/** Time zones in use run from UTC-12 to UTC+14. */
const ZONES = { west: -12, east: 14 } as const;

/**
 * The seasons on sale at server time `at`: every season active on a calendar date that `at` falls on in some time zone
 * (UTC-12 to UTC+14). The date comes from the server clock only, never the client; the span keeps a client whose local
 * calendar shows the season from being refused at the edge of a window.
 */
export function seasonsAt(at: number): SeasonId[] {
  const out = new Set<SeasonId>();
  for (let h = ZONES.west; h <= ZONES.east; h++) {
    const d = new Date(at + h * HOUR);
    for (const s of activeSeasons(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())) out.add(s);
  }
  return [...out];
}
