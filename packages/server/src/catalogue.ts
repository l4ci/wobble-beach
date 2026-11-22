import { CATALOGUE_VERSION, activeSeasons, saleCatalogue, type SeasonId } from '@wobble/shared/match';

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
