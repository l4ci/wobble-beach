import { LEADERBOARD_TOP, RATING_PROVISIONAL_GAMES, type BoardEntry, type LeaderboardMe, type LeaderboardReply, type LeaderboardRow } from '@wobble/shared';
import type { AccountProof } from './account-save-store';
import { DEFAULT_LEADERBOARD_CONFIG, type LeaderboardConfig } from './config';
import type { Rating } from './rating';

/**
 * The ranked board (#1333; wire contract on #1333, 2026-11-22). An account is listed only with a rating (#1331), a published
 * board entry (#1342), `hidden` off and a ranked duel (rated or held) at most `activeDays` days old (#1699); nothing else counts
 * toward a rank. Ranks are competition-style on the rating alone (equal
 * ratings share a rank); rows of one rating are ordered by games desc, then by the entry's update time (oldest first), then by
 * account id so the order is total.
 *
 * The stores answer two reads (#1411): every listed account, shared by all callers and cached by `leaderboardReader` for at most
 * `LEADERBOARD_CACHE_MS`, and the caller's own state, read live under the session and device check on every call. The reply
 * places the caller by its live state into the cached list, so `me` never comes from another caller's read and an own hide,
 * publish or rename shows at once; everybody else's change shows within the window.
 */
export interface LeaderboardStore {
  /** Every listed account, in any order. No caller: it is the same for everyone. */
  listed(): Promise<Listed[]>;
  /** The caller's own rating and entry as of now. Read under the session and device check; throws like every account read. */
  own(proof: AccountProof, device: string): Promise<Own>;
}

/** A listed account as the ranking needs it. `at` is the entry's last write time; `id` never leaves the server. */
export interface Listed { id: string; rating: number; games: number; at: number; name: string; country: string; lastRankedAt: number }
/**
 * The caller's own state: its rating, its hide-me flag, its last ranked duel (null without one) and its listing when it qualifies
 * (rating, published entry, not hidden). Neither read applies the activity window: that needs the time of the ranking.
 */
export interface Own { rating: Rating | null; hidden: boolean; listed: Listed | null; lastRankedAt: number | null }

/**
 * How long one ranking serves every caller: a settled match shows within it, as does a hidden or deleted account (#1411). Plus the
 * open screen's reload (`LEADERBOARD_RELOAD_MS`) it stays at most 60 s (#1470); a test holds the sum.
 */
export const LEADERBOARD_CACHE_MS = 30_000;

/** The total order of the board. */
export const boardOrder = (a: Listed, b: Listed): number =>
  b.rating - a.rating || b.games - a.games || a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Whether a ranked duel at `lastRankedAt` still counts at `asOf`: a duel exactly `activeDays` days old does. */
const isActive = (lastRankedAt: number, asOf: number, activeDays: number): boolean => asOf - lastRankedAt <= activeDays * 86_400_000;

const provisional = (games: number): boolean => games < RATING_PROVISIONAL_GAMES;
const wireRow = (l: Listed, rank: number, you: boolean): LeaderboardRow =>
  ({ rank, name: l.name, country: l.country, rating: l.rating, games: l.games, provisional: provisional(l.games), you });

/** The reply for `callerId` from the ranked list (sorted by `boardOrder`) with the caller's own live listing put in its place. */
export function boardReply(ranked: readonly Listed[], callerId: string, own: Own, asOf: number, activeDays: number): LeaderboardReply {
  const board = ranked.filter(l => l.id !== callerId);
  const inactive = own.lastRankedAt !== null && !isActive(own.lastRankedAt, asOf, activeDays);
  const listed = inactive ? null : own.listed;
  if (listed) {
    const at = board.findIndex(l => boardOrder(listed, l) < 0);
    board.splice(at < 0 ? board.length : at, 0, listed);
  }
  const top: LeaderboardRow[] = [];
  let mine: LeaderboardRow | null = null, rank = 0;
  for (const [i, l] of board.entries()) {
    if (i === 0 || board[i - 1]!.rating !== l.rating) rank = i + 1;
    const you = l.id === callerId;
    if (i < LEADERBOARD_TOP || you) {
      const row = wireRow(l, rank, you);
      if (i < LEADERBOARD_TOP) top.push(row);
      if (you) mine = row;
    }
    if (i >= LEADERBOARD_TOP && (mine || !listed)) break;
  }
  const standing = own.rating && { rating: own.rating.rating, games: own.rating.games, provisional: provisional(own.rating.games) };
  const me: LeaderboardMe = mine ? { state: 'listed', row: mine }
    : !standing ? { state: 'unrated' }
    // Inactive wins over hidden and no entry (#1699): it is why the account would not be listed even after fixing those.
    : inactive ? { state: 'inactive', ...standing, hidden: own.hidden }
    // "Hide me" wins over a missing entry: it is the player's own choice, and the hidden state is what the screen offers to undo.
    : own.hidden ? { state: 'hidden', ...standing }
    // Rated, not hidden and not listed: no published entry.
    : { state: 'no-entry', ...standing };
  return { top, me, asOf, activeDays };
}

/**
 * The board as the route serves it. One ranking (`store.listed()`, sorted) serves every caller for `ttlMs` from the time it was
 * taken; concurrent reads share one ranking in flight, and a failed ranking is not kept. Time is the caller's `proof.now()`, the
 * clock every account read already uses. `ttlMs` 0 ranks on every read. `asOf` is the time the ranking was taken, and activity is
 * measured at it (#1699).
 */
export function leaderboardReader(store: LeaderboardStore, ttlMs = LEADERBOARD_CACHE_MS, { activeDays }: LeaderboardConfig = DEFAULT_LEADERBOARD_CONFIG) {
  let cached: { at: number; ranked: Promise<Listed[]> } | null = null;
  const ranking = (now: number) => {
    if (cached && now >= cached.at && now - cached.at < ttlMs) return cached;
    const entry = { at: now, ranked: store.listed().then(all => all.filter(l => isActive(l.lastRankedAt, now, activeDays)).sort(boardOrder)) };
    entry.ranked.catch(() => { if (cached === entry) cached = null; });
    return (cached = entry);
  };
  return {
    async read(proof: AccountProof, device: string): Promise<LeaderboardReply> {
      // The caller's own read comes first: it is the session and device check, so a refused caller never starts a ranking.
      const own = await store.own(proof, device);
      const { at, ranked } = ranking(proof.now());
      return boardReply(await ranked, proof.accountId, own, at, activeDays);
    },
  };
}

/** What the memory board reads from its sibling memory stores. */
export interface MemoryBoardSource {
  ratings(): Iterable<[accountId: string, rating: Rating, lastRankedAt: number]>;
  /** Every stored entry with its last write time. */
  entries(): Iterable<[accountId: string, entry: BoardEntry, updatedAt: number]>;
  /** An account whose deletion is pending: never listed. */
  fenced(accountId: string): boolean;
}

type Rated = Rating & { lastRankedAt: number };

/** In-memory twin of `pgLeaderboardStore`; `authorize` is the account-save store's session, device and fence check. */
export function memoryLeaderboardStore(authorize: (proof: AccountProof, device: string) => void, wait: () => Promise<void> | undefined, source: MemoryBoardSource): LeaderboardStore {
  const listing = (id: string, rating: Rated | undefined, entry: { entry: BoardEntry; at: number } | undefined): Listed | null =>
    rating && entry && entry.entry.name !== null && entry.entry.country !== null && !entry.entry.hidden && !source.fenced(id)
      ? { id, rating: rating.rating, games: rating.games, at: entry.at, name: entry.entry.name, country: entry.entry.country, lastRankedAt: rating.lastRankedAt } : null;
  const entries = () => new Map([...source.entries()].map(([id, entry, at]) => [id, { entry, at }]));
  const rated = (): Map<string, Rated> => new Map([...source.ratings()].map(([id, r, lastRankedAt]) => [id, { ...r, lastRankedAt }]));
  return {
    async listed() {
      const byId = entries();
      return [...rated()].flatMap(([id, r]) => listing(id, r, byId.get(id)) ?? []);
    },
    async own(proof, device) {
      const pending = wait();
      if (pending) await pending;
      authorize(proof, device);
      const id = proof.accountId, r = rated().get(id), entry = entries().get(id);
      return { rating: r ? { rating: r.rating, games: r.games } : null, hidden: entry?.entry.hidden ?? false, listed: listing(id, r, entry), lastRankedAt: r?.lastRankedAt ?? null };
    },
  };
}
