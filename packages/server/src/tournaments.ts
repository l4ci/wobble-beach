import type { MemoryAccountGuard } from './memory-account-guard';
import { issuedBeforeOpening } from './issued-before-opening';
import type { AccountCollection, TournamentFormat, TournamentMatchClaim } from '@wobble/shared';
import { winnerPathFits } from '@wobble/shared';
import { ECONOMY_VERSION, PODIUM_MIN_WINS, podiumCounts, podiumWinsEnough, tournamentAward } from '@wobble/shared/match';
import type { PrizeResult } from './online-podium';
import type { AccountProof } from './account-save-store';
import { economyOf, postEntries, type LedgerBalance, type LedgerEntry, type LedgerPost, type MemoryCutoverBook } from './ledger';
import { holdsProfile } from './account-save-view';
import { neverPlayable, type MatchStore, type StoredTicket } from './match-store';

/**
 * The tournament podium on the server (#1346 T6, AC-7; the bracket is #1497): a signed-in player opens a bracket (format and size)
 * before a local tournament, every tournament ticket names it, and the winner's profile registers its complete path. The server
 * books the podium award (`tournamentAward(1)`, source `tournament`) as one ledger entry, once per bracket. Shadow like every
 * booking until the cutover (#1347). The rules of what a registration must hold are `decideRegistration`.
 */
export interface RegisterInput { profileId: string; bracketId: string; matches: readonly TournamentMatchClaim[]; at: number }
/** `booked`: the award is in the ledger now; `already`: the same registration was booked before. Anything else books nothing. */
export type RegisterResult = { kind: 'booked' | 'already' | 'unknown-profile' | 'unsettled' | 'refused' };

/** A bracket as the stores keep it. `paid` is set once, by the booking of its podium. */
export interface StoredBracket {
  id: string;
  accountId: string;
  format: TournamentFormat;
  players: number;
  issuedAt: number;
  paid: { at: number; profileId: string; finalTicketId: string } | null;
}
export interface OpenBracketInput { id: string; format: TournamentFormat; players: number; at: number }

export interface TournamentStore {
  /** Stores a new unpaid bracket of the account; the ticket issue and the registration read it. */
  openBracket(proof: AccountProof, device: string, input: OpenBracketInput): Promise<{ kind: 'ok'; bracket: StoredBracket }>;
  /** Books the podium once per bracket (receipt `tournament:<bracket id>`); every refusal books nothing. */
  register(proof: AccountProof, device: string, input: RegisterInput): Promise<RegisterResult>;
  /** Books the first place of a tournament between devices, once per account and UTC day; only while the economy is live, because no client pays this gold. */
  bookOnline(input: OnlinePrizeInput): Promise<PrizeResult>;
  /** Called inside the account-deletion purge (memory only: on PostgreSQL the rows go with the account). */
  deleteAllForAccount(accountId: string): Promise<void>;
}

export interface OnlinePrizeInput { accountId: string; profileId: string; /** The start of the tournament. */ since: number; /** Its end, which names the day. */ at: number }

/** Won matches a winner's path needs before its podium pays (maintainer decision on #1497): one won match, after a bye, farms. */
export { PODIUM_MIN_WINS };

/** The ledger key of a bracket: the unique key (receipt, account, profile, source) pays it once. */
export const tournamentReceipt = (bracketId: string): string => `tournament:${bracketId}`;

/** What a registration decision reads, all under the account's lock. */
export interface RegistrationState {
  holdsProfile: boolean;
  /** The bracket of the registration; null when no bracket of that id exists. */
  bracket: StoredBracket | null;
  /** The listed tickets as stored, by id; absent or null: no ticket of that id belongs to the account. */
  tickets: ReadonlyMap<string, StoredTicket | null>;
  /** Every ticket issued for the bracket (the ticket issue records it): a path that leaves out one of the profile's is not complete. */
  bracketTickets: readonly StoredTicket[];
  /** When the start mark came to this store (`neverPlayable`). */
  startMarkSince: number;
}

/**
 * The decision, in this order: the profile; the bracket (a missing or foreign one is `refused`); a bracket already paid is
 * `already` for the same profile and the same final ticket, else `refused` (it never pays again). Then every listed ticket must be
 * a ticket of the account, mode `tournament`, under this server's economy, of this bracket, with rules whose podium counts
 * (`podiumCounts`, #1667 D1: Custom below 15 points pays none, so one such ticket refuses the path), with the profile on a seat, not
 * rejected or void; an open one is `unsettled` unless another ticket is already refused (that answer is final), a settled one's
 * stored winner must be the claimed `winnerSide`. The tickets must come in the order they were issued, and the profile's path
 * (a loss where it was not the winner) must be a complete winner's path of the bracket's format and size (`winnerPathFits`),
 * the last match won, with at least `PODIUM_MIN_WINS` won matches (fewer is `refused`, nothing booked). The path lists every ticket of the profile in the bracket (a loss left out, or a match never sent, refuses), except one released before its start (#2706) or open and never playable (`neverPlayable`, #2779).
 * Shared by both stores so they cannot disagree.
 */
export function decideRegistration(accountId: string, input: Pick<RegisterInput, 'profileId' | 'bracketId' | 'matches'>, state: RegistrationState): RegisterResult | { kind: 'book' } {
  if (!state.holdsProfile) return { kind: 'unknown-profile' };
  const { profileId, bracketId, matches } = input, bracket = state.bracket;
  if (!bracket || bracket.id !== bracketId || bracket.accountId !== accountId) return { kind: 'refused' };
  if (bracket.paid) return bracket.paid.profileId === profileId && bracket.paid.finalTicketId === matches[matches.length - 1]!.ticketId ? { kind: 'already' } : { kind: 'refused' };
  let open = false, previous = -Infinity;
  const lost: boolean[] = [];
  let givenUpWins = 0;
  for (const claim of matches) {
    const t = state.tickets.get(claim.ticketId);
    if (!t || t.accountId !== accountId || t.mode !== 'tournament' || economyOf(t.version) !== ECONOMY_VERSION || t.bracketId !== bracket.id) return { kind: 'refused' };
    if (!podiumCounts(t.rules.custom)) return { kind: 'refused' };
    const side = t.profileId === profileId ? 0 : t.opponentAccountId === accountId && t.opponentProfileId === profileId ? 1 : null;
    if (side === null || t.status === 'rejected' || t.status === 'void') return { kind: 'refused' };
    if (t.issuedAt <= previous) return { kind: 'refused' };
    previous = t.issuedAt;
    if (t.status === 'open') { open = true; continue; }
    if (!t.result || t.result.winner !== claim.winnerSide) return { kind: 'refused' };
    lost.push(claim.winnerSide !== side);
    if (claim.winnerSide === side && t.result.ending === 'giveup') givenUpWins++;
  }
  // A complete path lists every ticket of the profile in this bracket: a lost match taken out, or one never sent, is no gap to skip.
  // A ticket released before its match started (#2706, `ticketReleaseStep`), or a spare lost with its page (#2779), was never a match of the path.
  const listed = new Set(matches.map(m => m.ticketId));
  if (state.bracketTickets.some(t => !listed.has(t.id) && !(t.status === 'void' && t.reason === 'released') && !neverPlayable(t, state.startMarkSince) && (t.profileId === profileId || (t.opponentAccountId === accountId && t.opponentProfileId === profileId)))) return { kind: 'refused' };
  if (open) return { kind: 'unsettled' };
  if (!winnerPathFits(bracket.format, bracket.players, lost)) return { kind: 'refused' };
  // Maintainer decision on #1497: a path of one won match (a bye is no match) pays no podium; two or more pay in full (`podiumWinsEnough`, the device's rule too, #2655).
  // A match won by the other player's give-up (#2410) lets the path go on but is no won match for the minimum.
  const wins = lost.filter(l => !l).length;
  return podiumWinsEnough(wins, givenUpWins) ? { kind: 'book' } : { kind: 'refused' };
}

/**
 * The ledger entry of a booked bracket: the podium gold, no XP, under the server's economy version. `preopen` (#1530): the path's
 * final ticket was issued before the open epoch's opening, so the client paid the podium before the switch and the opening holds
 * it; the row records it as `preopen` and moves no balance, like a ticket of the same age.
 */
export const registrationEntry = (accountId: string, profileId: string, bracketId: string, at: number, economyVersion: number, preopen = false): LedgerEntry =>
  ({ ticketId: tournamentReceipt(bracketId), accountId, profileId, source: preopen ? 'preopen' : 'tournament', gold: tournamentAward(1).gold, xp: 0, economyVersion, bookedAt: at });

/** The ledger key of an online first place: one per day, whatever tournament it was. */
export const onlinePrizeReceipt = (at: number): string => `online-tournament:${new Date(at).toISOString().slice(0, 10)}`;
export const onlinePrizeEntry = ({ accountId, profileId, at }: OnlinePrizeInput, economyVersion: number): LedgerEntry =>
  ({ ticketId: onlinePrizeReceipt(at), accountId, profileId, source: 'tournament', gold: tournamentAward(1).gold, xp: 0, economyVersion, bookedAt: at });
/** What the day's booking means for the tournament that ended at `at`: its own one is paid, also when the first answer got lost. */
export const priorPrize = (prior: { gold: number; bookedAt: number }, at: number): PrizeResult => (prior.bookedAt === at ? { kind: 'paid', gold: prior.gold } : { kind: 'none' });

/** The brackets of the memory store: the ticket issue reads them too (`memoryMatchStore`), so they live outside the tournament store. */
export interface BracketBook {
  get(id: string): StoredBracket | undefined;
  set(bracket: StoredBracket): void;
  /** Records a ticket issued for the bracket (`memoryMatchStore.issue`). */
  addTicket(bracketId: string, ticketId: string): void;
  /** The ids of every ticket issued for the bracket, in issue order. */
  ticketsOf(bracketId: string): readonly string[];
  /** How many brackets a podium of the profile was registered for. */
  wonBy(accountId: string, profileId: string): number;
  deleteAllForAccount(accountId: string): void;
}
export function memoryBracketBook(): BracketBook {
  const rows = new Map<string, StoredBracket>(), issued = new Map<string, string[]>();
  return {
    get: id => rows.get(id),
    set: b => { rows.set(b.id, b); },
    addTicket: (bracketId, ticketId) => { issued.set(bracketId, [...(issued.get(bracketId) ?? []), ticketId]); },
    ticketsOf: bracketId => issued.get(bracketId) ?? [],
    wonBy: (accountId, profileId) => [...rows.values()].filter(b => b.accountId === accountId && b.paid?.profileId === profileId).length,
    deleteAllForAccount: accountId => { for (const [id, b] of rows) if (b.accountId === accountId) { rows.delete(id); issued.delete(id); } },
  };
}

/** In-memory twin of `pgTournamentStore`. The tickets are read first (they only ever settle, never change back); the decision and the write are one synchronous step over the ledger and the bracket. */
export function memoryTournamentStore(
  matches: Pick<MatchStore, 'read'>,
  guard: MemoryAccountGuard,
  collectionOf: (accountId: string) => AccountCollection | undefined,
  ledger: { post: LedgerPost; cutover: Pick<MemoryCutoverBook, 'epoch'> },
  economyVersion: number,
  brackets: BracketBook,
  /** The gold only the server books: whether the switch is on, and whether an account is being deleted. */
  online: { live(): boolean; fenced(accountId: string): boolean },
  startMarkSince = -Infinity,
): TournamentStore {
  return {
    async openBracket(proof, device, input) {
      return guard(proof, device, () => {
        const bracket: StoredBracket = { id: input.id, accountId: proof.accountId, format: input.format, players: input.players, issuedAt: input.at, paid: null };
        brackets.set(bracket);
        return { kind: 'ok', bracket: { ...bracket } };
      });
    },
    async register(proof, device, input) {
      const me = proof.accountId, ids = input.matches.map(m => m.ticketId);
      const read = await Promise.all(ids.map(async id => [id, await matches.read(proof, device, id)] as const));
      const inBracket = (await Promise.all(brackets.ticketsOf(input.bracketId).map(id => matches.read(proof, device, id)))).filter((t): t is StoredTicket => t !== null);
      return guard(proof, device, () => {
        return ledger.post(me, input.profileId, (entries, balance) => {
          const bracket = brackets.get(input.bracketId) ?? null;
          const decision = decideRegistration(me, input, { holdsProfile: holdsProfile(collectionOf(me), input.profileId), bracket, tickets: new Map(read), bracketTickets: inBracket, startMarkSince });
          if (decision.kind !== 'book') return { result: decision };
          const epoch = ledger.cutover.epoch(), final = read.find(([id]) => id === ids[ids.length - 1])![1]!;
          const entry = registrationEntry(me, input.profileId, input.bracketId, input.at, economyVersion, issuedBeforeOpening(final.issuedAt, epoch?.openedAt ?? null));
          brackets.set({ ...bracket!, paid: { at: input.at, profileId: input.profileId, finalTicketId: ids[ids.length - 1]! } });
          // A `preopen` row books and moves nothing (the posting step's unpaid rule).
          return postEntries({ kind: 'booked' as const }, entries, balance, [entry]);
        });
      });
    },
    async bookOnline(input) {
      const { accountId, profileId, since, at } = input, epoch = ledger.cutover.epoch();
      if (!online.live() || !epoch || issuedBeforeOpening(since, epoch.openedAt) || online.fenced(accountId) || !holdsProfile(collectionOf(accountId), profileId)) return { kind: 'none' };
      return ledger.post(accountId, profileId, (entries, balance): { result: PrizeResult; entries?: LedgerEntry[]; balance?: LedgerBalance } => {
        const prior = entries.find(e => e.source === 'tournament' && e.ticketId === onlinePrizeReceipt(at));
        if (prior) return { result: priorPrize(prior, at) };
        const entry = onlinePrizeEntry(input, economyVersion);
        return postEntries<PrizeResult>({ kind: 'paid', gold: entry.gold }, entries, balance, [entry]);
      });
    },
    async deleteAllForAccount(accountId) { brackets.deleteAllForAccount(accountId); },
  };
}
