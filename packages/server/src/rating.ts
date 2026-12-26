import type { MemoryAccountGuard } from './memory-account-guard';
import { RANKED_MODES, RATING_PROVISIONAL_GAMES, rankedModeOf, type RankedMode, type VerifiedResult } from '@wobble/shared';
import type { AccountProof } from './account-save-store';
import type { StoredTicket, TicketPatch } from './match-store';

/**
 * Elo ratings from verified ranked results (#1331, decision D5 on #88): every account starts at 1000; the step K is 40 while
 * the account has played fewer than 10 rated games (provisional), then 20. Only a ranked ticket that settles with a verified
 * result changes a rating, both seats once, inside the transaction (memory: the write) that settles the ticket. Classic and Turbo
 * (#2926) are two separate ratings by the same rules; the rules of the stored ticket say which one a result moves.
 */
export const RATING_START = 1000;
export const K_PROVISIONAL = 40;
export const K_SETTLED = 20;

/** One account's stored rating: an integer, and the number of rated games it counts. */
export interface Rating { rating: number; games: number }

/**
 * One seat's step in one settled ranked ticket (#1424): `rated` with the rating before and after it and the rated games after
 * it; `unrated` when the result changed no rating (a held pair), without the reason.
 */
export type RatingChange = { kind: 'rated'; before: number; after: number; games: number } | { kind: 'unrated' };

export interface RatingStore {
  /** The account's rating of `mode` (absent: Classic); null before its first rated game there. Read under the session and device check. */
  read(proof: AccountProof, device: string, mode?: RankedMode): Promise<Rating | null>;
  /** The account's own step in ticket `ticketId`; null when that ticket kept none (open, void, unranked, settled before #1424). Read under the session and device check. */
  change(proof: AccountProof, device: string, ticketId: string): Promise<RatingChange | null>;
  /** Called inside the account-deletion purge (the PostgreSQL row also goes with the account row). */
  deleteAllForAccount(accountId: string): Promise<void>;
}

const kOf = (games: number): number => (games < RATING_PROVISIONAL_GAMES ? K_PROVISIONAL : K_SETTLED);
/** Rounds half away from zero, so a change and its negation round to opposite integers. */
const rounded = (x: number): number => Math.sign(x) * Math.round(Math.abs(x));

/**
 * Both seats after one rated game that `winner` won. Seat 0's surprise (its score minus its expected score) is computed once;
 * seat 1's is its exact negation, and each side's change is that surprise times its own K, rounded the same way. So with
 * equal K the changes are exact opposites; a provisional seat moves twice as far as a settled one.
 */
export function eloStep(seats: readonly [Rating, Rating], winner: 0 | 1): [Rating, Rating] {
  const [a, b] = seats;
  const expected = 1 / (1 + 10 ** ((b.rating - a.rating) / 400));
  const surprise = (winner === 0 ? 1 : 0) - expected;
  return [
    { rating: a.rating + rounded(kOf(a.games) * surprise), games: a.games + 1 },
    { rating: b.rating - rounded(kOf(b.games) * surprise), games: b.games + 1 },
  ];
}

/** `hold`: a ranked result that stands but changes no rating (`why` is logged, never sent); the seats keep an unrated step (#1424). */
export type RatingDecision = { kind: 'rate'; result: VerifiedResult } | { kind: 'hold'; why: string } | { kind: 'skip'; why: string };

/**
 * What a step's patch means for the ratings: null when it closes nothing. A void, a rejected or an unranked ticket changes no
 * rating (`skip`, logged); a ranked ticket that settles with its verified result rates both seats unless `held` holds it back: the
 * reason the suspicious-pair rule gives (#1339, `heldPair` in ending-counts.ts), decided before the Elo update and logged like any other skip.
 * A ticket closes once (its row lock, and the result row's primary key on PostgreSQL), so a retried settle or a sweep racing a
 * submit finds it closed and never rates it again.
 */
export function ratingDecision(t: StoredTicket, p: TicketPatch, held: string | null = null): RatingDecision | null {
  if (!p.status) return null;
  if (p.status !== 'settled') return { kind: 'skip', why: `${p.status} ${p.reason ?? 'unknown'}` };
  if (!t.ranked) return { kind: 'skip', why: 'unranked' };
  if (!p.result || t.accountId === null || t.opponentAccountId === null) return { kind: 'skip', why: 'no-result' };
  return held ? { kind: 'hold', why: held } : { kind: 'rate', result: p.result };
}

/** One line per closed ticket that changed no rating. The ticket id and the reason only: never an account id or address. */
export const logRatingSkip = (t: StoredTicket, why: string, log: (line: string) => void = line => console.info(line)): void => {
  log(JSON.stringify({ event: 'rating-unchanged', ticket: t.id, why }));
};

/** The memory match store's write: rates a settled ranked ticket, or keeps its held seats' unrated step (`ratingDecision` decided it); called once per closing. */
export interface RatingBooker { rate(t: StoredTicket, result: VerifiedResult, at: number): void; hold(t: StoredTicket, at: number): void }

/** The memory store's extras: every stored rating (the memory leaderboard, #1333) and a direct write, which tests use to seed ratings the Elo steps reach only slowly. */
export interface MemoryRatings { all(mode?: RankedMode): Iterable<[accountId: string, rating: Rating, lastRankedAt: number]>; /** The account has a ranked duel of any mode, rated or held (#1699). */ ranked(accountId: string): boolean; seed(accountId: string, rating: Rating, at: number, mode?: RankedMode): void }

/** In-memory twin of `pgRatingStore`; `guard` runs the account-save store's session, device and fence checks before the operation. */
export function memoryRatingStore(guard: MemoryAccountGuard): RatingStore & RatingBooker & MemoryRatings {
  const byMode = <T>(): Record<RankedMode, Map<string, T>> => ({ classic: new Map(), turbo: new Map() });
  const rows = byMode<Rating & { updatedAt: number }>();
  /** Each seat's step per ticket (#1424), keyed by account id, then ticket id. */
  const changes = new Map<string, Map<string, RatingChange>>();
  /** Each account's last held duel (#1699): it changes no rating row, but it keeps the account active on the board. */
  const heldAt = byMode<number>();
  const current = (mode: RankedMode, accountId: string): Rating => { const r = rows[mode].get(accountId); return r ? { rating: r.rating, games: r.games } : { rating: RATING_START, games: 0 }; };
  return {
    rate(t, result, at) {
      // No fence of its own: the match store closes a ticket once, so a double settle there rates twice here, as on PostgreSQL.
      if (t.accountId === null || t.opponentAccountId === null) return;
      const mode = rankedModeOf(t.rules), seats = [t.accountId, t.opponentAccountId] as const;
      const before = [current(mode, seats[0]), current(mode, seats[1])] as const, next = eloStep(before, result.winner);
      for (const side of [0, 1] as const) {
        rows[mode].set(seats[side], { ...next[side], updatedAt: at });
        const own = changes.get(seats[side]) ?? new Map<string, RatingChange>();
        own.set(t.id, { kind: 'rated', before: before[side].rating, after: next[side].rating, games: next[side].games });
        changes.set(seats[side], own);
      }
    },
    hold(t, at) {
      if (t.accountId === null || t.opponentAccountId === null) return;
      const held = heldAt[rankedModeOf(t.rules)];
      for (const seat of [t.accountId, t.opponentAccountId]) {
        held.set(seat, Math.max(at, held.get(seat) ?? at));
        const own = changes.get(seat) ?? new Map<string, RatingChange>();
        own.set(t.id, { kind: 'unrated' });
        changes.set(seat, own);
      }
    },
    async read(proof, device, mode = 'classic') {
      return guard(proof, device, () => {
        const r = rows[mode].get(proof.accountId);
        return r ? { rating: r.rating, games: r.games } : null;
      });
    },
    async change(proof, device, ticketId) {
      return guard(proof, device, () => {
        const c = changes.get(proof.accountId)?.get(ticketId);
        return c ? { ...c } : null;
      });
    },
    async deleteAllForAccount(accountId) { changes.delete(accountId); for (const mode of RANKED_MODES) { rows[mode].delete(accountId); heldAt[mode].delete(accountId); } },
    *all(mode = 'classic') { for (const [id, r] of rows[mode]) yield [id, { rating: r.rating, games: r.games }, Math.max(r.updatedAt, heldAt[mode].get(id) ?? r.updatedAt)]; },
    ranked(accountId) { return RANKED_MODES.some(mode => rows[mode].has(accountId) || heldAt[mode].has(accountId)); },
    seed(accountId, rating, at, mode = 'classic') { rows[mode].set(accountId, { ...rating, updatedAt: at }); },
  };
}
