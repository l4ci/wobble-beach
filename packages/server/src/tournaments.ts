import type { AccountCollection, TournamentMatchClaim } from '@wobble/shared';
import { ECONOMY_VERSION, tournamentAward } from '@wobble/shared/match';
import type { AccountProof } from './account-save-store';
import { EMPTY_BALANCE, economyOf, type LedgerEntry, type LedgerPost } from './ledger';
import { holdsProfile, type MatchStore, type StoredTicket } from './match-store';

/**
 * The tournament podium on the server (#1346 T6, AC-7): the winner of a local tournament registers the matches its profile played,
 * and the server books the podium award (`tournamentAward(1)`, source `tournament`) as one ledger entry, once per bracket. Shadow
 * like every booking until the cutover (#1347). The rules of what a registration must hold are `decideRegistration`.
 */
export interface RegisterInput { profileId: string; matches: readonly TournamentMatchClaim[]; at: number }
/** `booked`: the award is in the ledger now; `already`: the same registration was booked before. Anything else books nothing. */
export type RegisterResult = { kind: 'booked' | 'already' | 'unknown-profile' | 'unsettled' | 'refused' };

export interface TournamentStore {
  /** Books the podium once per bracket (receipt `tournament:<final ticket id>`); every refusal books nothing. */
  register(proof: AccountProof, device: string, input: RegisterInput): Promise<RegisterResult>;
  /** Called inside the account-deletion purge (memory only: on PostgreSQL the rows go with their ticket and account). */
  deleteAllForAccount(accountId: string): Promise<void>;
}

/** The ledger key of a bracket: the unique key (receipt, account, profile, source) pays it once. */
export const tournamentReceipt = (finalTicketId: string): string => `tournament:${finalTicketId}`;

/** What a registration decision reads, all under the account's lock. */
export interface RegistrationState {
  holdsProfile: boolean;
  /** The listed tickets as stored, by id; absent or null: no ticket of that id belongs to the account. */
  tickets: ReadonlyMap<string, StoredTicket | null>;
  /** The receipt each listed ticket was registered under before (the account's rows); absent: not registered. */
  registered: ReadonlyMap<string, string>;
}

/**
 * The decision, in this order: the profile; then every listed ticket must be a settled `tournament` ticket of the account (an
 * open one is `unsettled` unless another ticket is already refused: that answer is final), under this server's economy, with the
 * profile on a seat, and its stored winner must be the claimed `winnerSide`; the profile must have won the last match. Then the
 * rows: all listed tickets registered under this bracket's receipt is `already`, none is `book`, a mix or another receipt is
 * `refused` (a ticket counts towards one registration only). Shared by both stores so they cannot disagree.
 */
export function decideRegistration(accountId: string, input: Pick<RegisterInput, 'profileId' | 'matches'>, state: RegistrationState): RegisterResult | { kind: 'book' } {
  if (!state.holdsProfile) return { kind: 'unknown-profile' };
  const { profileId, matches } = input;
  let open = false;
  for (const [i, claim] of matches.entries()) {
    const t = state.tickets.get(claim.ticketId);
    if (!t || t.accountId !== accountId || t.mode !== 'tournament' || economyOf(t.version) !== ECONOMY_VERSION) return { kind: 'refused' };
    const side = t.profileId === profileId ? 0 : t.opponentAccountId === accountId && t.opponentProfileId === profileId ? 1 : null;
    if (side === null || t.status === 'rejected' || t.status === 'void') return { kind: 'refused' };
    if (t.status === 'open') { open = true; continue; }
    if (!t.result || t.result.winner !== claim.winnerSide) return { kind: 'refused' };
    if (i === matches.length - 1 && claim.winnerSide !== side) return { kind: 'refused' };
  }
  if (open) return { kind: 'unsettled' };
  const receipt = tournamentReceipt(matches[matches.length - 1]!.ticketId);
  const used = matches.filter(m => state.registered.has(m.ticketId));
  if (used.length === 0) return { kind: 'book' };
  return used.length === matches.length && used.every(m => state.registered.get(m.ticketId) === receipt) ? { kind: 'already' } : { kind: 'refused' };
}

/** The ledger entry of a booked bracket: the podium gold, no XP, under the server's economy version. */
export const registrationEntry = (accountId: string, profileId: string, finalTicketId: string, at: number, economyVersion: number): LedgerEntry =>
  ({ ticketId: tournamentReceipt(finalTicketId), accountId, profileId, source: 'tournament', gold: tournamentAward(1).gold, xp: 0, economyVersion, bookedAt: at });

/** In-memory twin of `pgTournamentStore`. The tickets are read first (they only ever settle, never change back); the decision and the write are one synchronous step over the ledger. */
export function memoryTournamentStore(
  matches: Pick<MatchStore, 'read'>,
  wait: () => Promise<void> | undefined,
  collectionOf: (accountId: string) => AccountCollection | undefined,
  ledger: { post: LedgerPost },
  economyVersion: number,
): TournamentStore {
  /** The account's registered tickets with their receipt. */
  const rows = new Map<string, Map<string, string>>();
  return {
    async register(proof, device, input) {
      const pending = wait();
      if (pending) await pending;
      const me = proof.accountId, ids = input.matches.map(m => m.ticketId);
      const read = await Promise.all(ids.map(async id => [id, await matches.read(proof, device, id)] as const));
      return ledger.post(me, input.profileId, (_entries, balance) => {
        const mine = rows.get(me) ?? new Map<string, string>();
        const decision = decideRegistration(me, input, {
          holdsProfile: holdsProfile(collectionOf(me), input.profileId),
          tickets: new Map(read),
          registered: new Map(ids.flatMap(id => (mine.has(id) ? [[id, mine.get(id)!] as const] : []))),
        });
        if (decision.kind !== 'book') return { result: decision };
        const last = ids[ids.length - 1]!, receipt = tournamentReceipt(last), entry = registrationEntry(me, input.profileId, last, input.at, economyVersion);
        for (const id of ids) mine.set(id, receipt);
        rows.set(me, mine);
        const b = balance ?? EMPTY_BALANCE;
        return { result: { kind: 'booked' as const }, entries: [entry], balance: { ...b, gold: b.gold + entry.gold, goldEarned: b.goldEarned + entry.gold } };
      });
    },
    async deleteAllForAccount(accountId) { rows.delete(accountId); },
  };
}
