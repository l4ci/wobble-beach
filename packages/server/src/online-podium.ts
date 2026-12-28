import { podiumCounts, podiumWinsEnough } from '@wobble/shared/match';
import type { MatchStore, StoredTicket } from './match-store';
import type { TournamentStore } from './tournaments';

/** Accounts that must have played a verified match of the tournament before its first place pays (maintainer decision on #2892). */
export const PRIZE_MIN_ACCOUNTS = 4;

/** A match of the bracket that two accounts played to its end: `host` holds side 0, `seed` is the one both devices named. */
export interface PlayedMatch { host: string; guest: string; seed: number; winner: 0 | 1 }
/** `since`: the start of the tournament. `at`: its end; one tournament always asks with the same time, so a repeated question finds its own booking. */
export interface PrizeClaim { winner: string; matches: readonly PlayedMatch[]; since: number; at: number }
/** `open`: a match that could still decide it is not settled yet, so ask again. */
export type PrizeResult = { kind: 'paid'; gold: number } | { kind: 'open' } | { kind: 'none' };

/** What the tickets of the tournament say: the winner's profile, or why nothing is booked. The devices' own word about a match pays nothing. */
export function decidePrize(claim: PrizeClaim, tickets: readonly (StoredTicket | null)[]): { kind: 'book'; profileId: string } | { kind: 'open' } | { kind: 'none' } {
  const accounts = new Set<string>();
  let wins = 0, open = false, profileId: string | null = null;
  claim.matches.forEach((m, i) => {
    const t = tickets[i];
    if (!t || t.rules.moves !== undefined || !podiumCounts(t.rules.custom)) return;   // a playtest match (#2982) counts for no tournament
    if (t.status === 'open') { open = true; return; }
    if (t.status !== 'settled' || t.result?.winner !== m.winner) return;
    // Only a match that the server has verified to the end counts, for the wins and for the accounts.
    if (t.result.ending && t.result.ending !== 'one-receipt') return;
    accounts.add(m.host); accounts.add(m.guest);
    if ((m.winner === 0 ? m.host : m.guest) !== claim.winner) return;
    wins++;
    profileId = m.winner === 0 ? t.profileId : t.opponentProfileId;
  });
  if (profileId !== null && accounts.size >= PRIZE_MIN_ACCOUNTS && podiumWinsEnough(wins, 0)) return { kind: 'book', profileId };
  return { kind: open ? 'open' : 'none' };
}

/** The gold for first place of a tournament between devices (#2892): the server's own tickets prove the matches, and the ledger pays an account once a day. */
export async function bookOnlinePrize(store: { matches: Pick<MatchStore, 'playedOnline'>; tournaments: Pick<TournamentStore, 'bookOnline'> }, claim: PrizeClaim): Promise<PrizeResult> {
  const tickets = await Promise.all(claim.matches.map(m => store.matches.playedOnline(m.host, m.guest, m.seed, claim.since)));
  const decision = decidePrize(claim, tickets);
  if (decision.kind !== 'book') return decision;
  return store.tournaments.bookOnline({ accountId: claim.winner, profileId: decision.profileId, since: claim.since, at: claim.at });
}
