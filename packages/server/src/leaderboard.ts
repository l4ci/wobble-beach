import { LEADERBOARD_TOP, RATING_PROVISIONAL_GAMES, type BoardEntry, type LeaderboardMe, type LeaderboardReply, type LeaderboardRow } from '@wobble/shared';
import type { AccountProof } from './account-save-store';
import type { Rating } from './rating';

/**
 * The ranked board (#1333; wire contract on #1333, 2026-11-22). An account is listed only with a rating (#1331), a published
 * board entry (#1342) and `hidden` off; nothing else counts toward a rank. Ranks are competition-style on the rating alone (equal
 * ratings share a rank); rows of one rating are ordered by games desc, then by the entry's update time (oldest first), then by
 * account id so the order is total. Read live, no cache: a settled match shows on the next read.
 */
export interface LeaderboardStore {
  /** The top rows and the caller's own position, from one snapshot taken at `proof.now()`. Read under the session and device check. */
  read(proof: AccountProof, device: string): Promise<LeaderboardReply>;
}

/** A listed row as both stores compute it: its position in the total order (1-based), never an account id. */
export interface PlacedRow extends Omit<LeaderboardRow, 'provisional'> { pos: number }
/** The caller's own rating and entry, whether listed or not. */
export interface Standing { rating: Rating | null; hidden: boolean }

/** Field by field, so a store row can never carry more than the wire row. */
const wireRow = (r: PlacedRow): LeaderboardRow =>
  ({ rank: r.rank, name: r.name, country: r.country, rating: r.rating, games: r.games, provisional: r.games < RATING_PROVISIONAL_GAMES, you: r.you });

/** The reply from the placed rows (the top positions, plus the caller's row when it lies beyond them) and the caller's standing. */
export function boardReply(rows: readonly PlacedRow[], standing: Standing, asOf: number): LeaderboardReply {
  const top = rows.filter(r => r.pos <= LEADERBOARD_TOP).map(wireRow);
  const mine = rows.find(r => r.you);
  const me: LeaderboardMe = mine ? { state: 'listed', row: top.find(r => r.you) ?? wireRow(mine) }
    : !standing.rating ? { state: 'unrated' }
    // "Hide me" wins over a missing entry: it is the player's own choice, and the hidden state is what the screen offers to undo.
    : standing.hidden ? { state: 'hidden', rating: standing.rating.rating, games: standing.rating.games }
    // Rated, not hidden and not listed: no published entry.
    : { state: 'no-entry', rating: standing.rating.rating, games: standing.rating.games };
  return { top, me, asOf };
}

/** What the memory board reads from its sibling memory stores. */
export interface MemoryBoardSource {
  ratings(): Iterable<[accountId: string, rating: Rating]>;
  /** Every stored entry with its last write time. */
  entries(): Iterable<[accountId: string, entry: BoardEntry, updatedAt: number]>;
  /** An account whose deletion is pending: never listed. */
  fenced(accountId: string): boolean;
}

/** In-memory twin of `pgLeaderboardStore`; `authorize` is the account-save store's session, device and fence check. */
export function memoryLeaderboardStore(authorize: (proof: AccountProof, device: string) => void, wait: () => Promise<void> | undefined, source: MemoryBoardSource): LeaderboardStore {
  return {
    async read(proof, device) {
      const pending = wait();
      if (pending) await pending;
      authorize(proof, device);
      const asOf = proof.now();
      const ratings = new Map(source.ratings());
      const entries = new Map([...source.entries()].map(([id, entry, at]) => [id, { entry, at }]));
      const listed = [...ratings].flatMap(([id, r]) => {
        const e = entries.get(id);
        return e && e.entry.name !== null && e.entry.country !== null && !e.entry.hidden && !source.fenced(id) ? [{ id, ...r, name: e.entry.name, country: e.entry.country, at: e.at }] : [];
      }).sort((a, b) => b.rating - a.rating || b.games - a.games || a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      const rows: PlacedRow[] = [];
      listed.forEach((l, i) => {
        const rank = i > 0 && listed[i - 1]!.rating === l.rating ? rows[i - 1]!.rank : i + 1;
        rows.push({ pos: i + 1, rank, name: l.name, country: l.country, rating: l.rating, games: l.games, you: l.id === proof.accountId });
      });
      return boardReply(rows.filter(r => r.pos <= LEADERBOARD_TOP || r.you), { rating: ratings.get(proof.accountId) ?? null, hidden: entries.get(proof.accountId)?.entry.hidden ?? false }, asOf);
    },
  };
}
