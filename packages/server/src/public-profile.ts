import { RATING_PROVISIONAL_GAMES, isPublicId, type BoardEntry, type PublicProfile } from '@wobble/shared';
import { levelFor } from '@wobble/shared/match';
import type { Rating } from './rating';
import type { LedgerBalance } from './ledger';
import { LEADERBOARD_CACHE_MS } from './leaderboard';

/**
 * The public profile (#2325 T1): an account's board entry read by its random public id, without an account. One read of what the
 * server holds itself: the entry's name and flag, the XP of the entry's profile (the ledger balance) and the rating. A hidden
 * entry, an entry never published, an unknown id and an account whose deletion is pending all read as null, through the same
 * single read, so a caller cannot tell them apart. `accountId` never leaves the server: it finds the rank.
 */
export interface PublicProfileRow { accountId: string; name: string; country: string; xp: number; rating: Rating | null }
export interface PublicProfileStore {
  read(publicId: string): Promise<PublicProfileRow | null>;
}

/** How long one read of a profile serves every caller: the board's window (#1411), so profile and board agree. */
export const PUBLIC_PROFILE_CACHE_MS = LEADERBOARD_CACHE_MS;
/** Profiles one window keeps at most; reads beyond it go to the store uncached, so many ids cannot grow the cache. */
export const PUBLIC_PROFILE_CACHE_MAX = 10_000;

/** The board's rank of an account at a time: `LeaderboardReader.rankOf`. */
export interface RankSource { rankOf(now: number, accountId: string): Promise<number | null> }

/** Field by field: the reply never carries more than these six values, whatever the row holds. */
const wire = (row: PublicProfileRow, rank: number | null): PublicProfile => ({
  name: row.name, country: row.country, level: levelFor(row.xp), rating: row.rating?.rating ?? null,
  provisional: row.rating !== null && row.rating.games < RATING_PROVISIONAL_GAMES, rank,
});

/**
 * Public profiles as the route serves them. A read keeps its answer, null too, for `ttlMs` from the start of the window, so a
 * repeated read inside it costs no store read and a hidden profile and an unknown id stay alike. A malformed id is null without a
 * read. A failed read is not kept.
 */
export function publicProfileReader(store: PublicProfileStore, board: RankSource, ttlMs = PUBLIC_PROFILE_CACHE_MS, maxEntries = PUBLIC_PROFILE_CACHE_MAX) {
  let window: { at: number; byId: Map<string, Promise<PublicProfile | null>> } | null = null;
  const fresh = async (now: number, publicId: string): Promise<PublicProfile | null> => {
    const row = await store.read(publicId);
    return row && wire(row, await board.rankOf(now, row.accountId));
  };
  return {
    read(now: number, publicId: string): Promise<PublicProfile | null> {
      if (!isPublicId(publicId)) return Promise.resolve(null);
      if (!window || now < window.at || now - window.at >= ttlMs) window = { at: now, byId: new Map() };
      const kept = window.byId.get(publicId);
      if (kept) return kept;
      const read = fresh(now, publicId);
      if (window.byId.size < maxEntries) {
        const byId = window.byId;
        byId.set(publicId, read);
        read.catch(() => { if (byId.get(publicId) === read) byId.delete(publicId); });
      }
      return read;
    },
  };
}

/** What the memory profile reads from its sibling memory stores. */
export interface MemoryProfileSource {
  entries(): Iterable<[accountId: string, entry: BoardEntry, updatedAt: number, publicId: string]>;
  ratings(): Iterable<[accountId: string, rating: Rating, lastRankedAt: number]>;
  balance(accountId: string, profileId: string): Promise<LedgerBalance | null>;
  /** An account whose deletion is pending: never shown. */
  fenced(accountId: string): boolean;
}

/** In-memory twin of `pgPublicProfileStore`. */
export function memoryPublicProfileStore(source: MemoryProfileSource): PublicProfileStore {
  return {
    async read(publicId) {
      for (const [accountId, entry, , id] of source.entries()) {
        if (id !== publicId) continue;
        if (entry.hidden || entry.name === null || entry.country === null || entry.profileId === null || source.fenced(accountId)) return null;
        const rating = [...source.ratings()].find(([a]) => a === accountId)?.[1] ?? null;
        const xp = (await source.balance(accountId, entry.profileId))?.xp ?? 0;
        return { accountId, name: entry.name, country: entry.country, xp, rating: rating && { rating: rating.rating, games: rating.games } };
      }
      return null;
    },
  };
}
