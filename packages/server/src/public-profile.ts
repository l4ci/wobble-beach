import { RATING_PROVISIONAL_GAMES, isPublicId, type BoardEntry, type BoardVisibility, type ProfileLook, type PublicProfile, type PublicProfileStats, type PublicProfileTurbo, type RankedMode } from '@wobble/shared';
import { visibilityOf } from '@wobble/shared';
import { levelFor } from '@wobble/shared/match';
import type { Rating } from './rating';
import type { LedgerBalance } from './ledger';
import { LEADERBOARD_CACHE_MS } from './leaderboard';
import { publicStatsOf, type ProgressRow } from './achievement-progress';
import { storedVisibility } from './board-entry-store';
import { copyLook } from './look';

/**
 * The public profile (#2325): an account's board entry read by its random public id, with or without an account. One read of what the
 * server holds itself: the entry's name, flag and stored look, the XP of the entry's profile (the ledger balance), the rating
 * and the statistics of the entry's profile (`publicStatsOf`, T2). A private
 * entry (a Friends one reads with its visibility, #2326), an entry never published, an unknown id and an account whose deletion is pending all read as null, through the same
 * single read, so a caller cannot tell them apart. `accountId` never leaves the server: it finds the rank.
 */
export interface PublicProfileRow { accountId: string; visibility: ReadableVisibility; name: string; country: string; xp: number; rating: Rating | null; /** Ranked Turbo (#2926); `rating` is Classic. */ turbo: Rating | null; look: ProfileLook | null; stats: PublicProfileStats }
export interface PublicProfileStore {
  read(publicId: string): Promise<PublicProfileRow | null>;
  /** The account's own public id (#2365), for its owner only; null without a board entry. Hidden or not. */
  publicIdOf(accountId: string): Promise<string | null>;
  /**
   * The looks a stranger sees on the public profiles of `publicIds` (#2936), in one read: `read` finds the profile, `seenByStranger`
   * holds and it has a look. Every other id is missing from the map, without a reason.
   */
  strangerLooks(publicIds: readonly string[]): Promise<ReadonlyMap<string, ProfileLook>>;
}

/** The visibility of a profile a read finds: a private one reads as none (#2326). */
export type ReadableVisibility = Exclude<BoardVisibility, 'private'>;
/** Whether someone who is neither the owner nor a friend sees the whole profile a read found: the rule of the profile route and of `strangerLooks` (#2936). */
export const seenByStranger = (visibility: ReadableVisibility): boolean => visibility === 'public';
/**
 * One read of a profile, as the reader keeps it for every caller: the wire profile, and what the route needs to decide per caller
 * (#2326): whose it is and who may see it. `accountId` and `visibility` never reach the reply.
 */
export interface PublicProfileRead { accountId: string; visibility: ReadableVisibility; profile: PublicProfile }

/** How long one read of a profile serves every caller: the board's window (#1411), so profile and board agree. */
export const PUBLIC_PROFILE_CACHE_MS = LEADERBOARD_CACHE_MS;
/** Profiles one window keeps at most; reads beyond it go to the store uncached, so many ids cannot grow the cache. */
export const PUBLIC_PROFILE_CACHE_MAX = 10_000;

/** The rank of an account on the board of `mode` (absent: Classic) at a time: `LeaderboardReader.rankOf`. */
export interface RankSource { rankOf(now: number, accountId: string, mode?: RankedMode): Promise<number | null> }

const ranked = (rating: Rating | null, rank: number | null): PublicProfileTurbo => ({ rating: rating?.rating ?? null, provisional: rating !== null && rating.games < RATING_PROVISIONAL_GAMES, rank });
/** Field by field, nested objects too: the reply never carries more than these values, whatever the row holds. `turbo`: the Turbo rank, undefined while it is switched off. */
const wire = (row: PublicProfileRow, rank: number | null, turbo: number | null | undefined): PublicProfile => ({
  name: row.name, country: row.country, level: levelFor(row.xp), ...ranked(row.rating, rank), ...(turbo === undefined ? {} : { turbo: ranked(row.turbo, turbo) }),
  stats: { matches: row.stats.matches, wins: row.stats.wins, bestStreak: row.stats.bestStreak, onlineWins: row.stats.onlineWins, smashes: row.stats.smashes, seconds: row.stats.seconds },
  look: copyLook(row.look),
});

/**
 * Public profiles as the route serves them. A read keeps its answer, null too, for `ttlMs` from the start of the window, so a
 * repeated read inside it costs no store read and a hidden profile and an unknown id stay alike. A malformed id is null without a
 * read. A failed read is not kept. `turbo`: whether the profile shows the Turbo rating too (#2926).
 */
export function publicProfileReader(store: PublicProfileStore, board: RankSource, ttlMs = PUBLIC_PROFILE_CACHE_MS, maxEntries = PUBLIC_PROFILE_CACHE_MAX, turbo = false) {
  let window: { at: number; byId: Map<string, Promise<PublicProfileRead | null>> } | null = null;
  const fresh = async (now: number, publicId: string): Promise<PublicProfileRead | null> => {
    const row = await store.read(publicId);
    return row && { accountId: row.accountId, visibility: row.visibility, profile: wire(row, await board.rankOf(now, row.accountId), turbo ? await board.rankOf(now, row.accountId, 'turbo') : undefined) };
  };
  return {
    read(now: number, publicId: string): Promise<PublicProfileRead | null> {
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
  ratings(mode: RankedMode): Iterable<[accountId: string, rating: Rating, lastRankedAt: number]>;
  balance(accountId: string, profileId: string): Promise<LedgerBalance | null>;
  /** The achievement progress row of (account, profile) (#2325 T2). */
  progress(accountId: string, profileId: string): ProgressRow;
  /** An account whose deletion is pending: never shown. */
  fenced(accountId: string): boolean;
}

/** In-memory twin of `pgPublicProfileStore`. */
export function memoryPublicProfileStore(source: MemoryProfileSource): PublicProfileStore {
  /** The entry a read finds under its public id, or null: the one condition of `read` and `strangerLooks`. */
  const readable = (accountId: string, entry: BoardEntry) => {
    const { name, country, profileId } = entry, visibility = storedVisibility(visibilityOf(entry), entry.hidden);
    return visibility === 'private' || name === null || country === null || profileId === null || source.fenced(accountId) ? null : { visibility, name, country, profileId };
  };
  return {
    async read(publicId) {
      for (const [accountId, entry, , id] of source.entries()) {
        if (id !== publicId) continue;
        const found = readable(accountId, entry);
        if (!found) return null;
        const { visibility, name, country, profileId } = found;
        const ratingOf = (mode: RankedMode): Rating | null => { const r = [...source.ratings(mode)].find(([a]) => a === accountId)?.[1]; return r ? { rating: r.rating, games: r.games } : null; };
        const xp = (await source.balance(accountId, profileId))?.xp ?? 0;
        return { accountId, visibility, name, country, xp, rating: ratingOf('classic'), turbo: ratingOf('turbo'), look: copyLook(entry.look), stats: publicStatsOf(source.progress(accountId, profileId)) };
      }
      return null;
    },
    async strangerLooks(publicIds) {
      const looks = new Map<string, ProfileLook>();
      for (const [accountId, entry, , id] of source.entries()) {
        const found = publicIds.includes(id) ? readable(accountId, entry) : null, look = copyLook(entry.look);
        if (found && seenByStranger(found.visibility) && look) looks.set(id, look);
      }
      return looks;
    },
    async publicIdOf(accountId) {
      for (const [id, entry, , publicId] of source.entries()) if (id === accountId && entry.profileId !== null) return publicId;
      return null;
    },
  };
}
