import type { MatchRejectReason, MatchStoredRules, MatchTicketMode, MatchVerdict, VerifiedResult } from '@wobble/shared';
import type { AccountProof } from './account-save-store';

export type TicketStatus = 'open' | 'settled' | 'rejected';
export type RejectDetail = Record<string, number>;

/** A ticket as the stores keep it. Digests are SHA-256 of the decoded input log, one per seat. */
export interface StoredTicket {
  id: string;
  accountId: string;
  profileId: string | null;
  opponentAccountId: string | null;
  opponentProfileId: string | null;
  mode: MatchTicketMode;
  rules: MatchStoredRules;
  seed: number;
  initialFrame: number;
  version: string;
  status: TicketStatus;
  digest0: Buffer | null;
  digest1: Buffer | null;
  /** Online: the verified outcome of the seat that submitted first, until the other seat agrees. */
  pending: VerifiedResult | null;
  reason: MatchRejectReason | null;
  detail: RejectDetail | null;
  issuedAt: number;
  expiresAt: number;
  closedAt: number | null;
  /** The verified result once settled. */
  result: VerifiedResult | null;
}
export type NewTicket = Pick<StoredTicket, 'id' | 'profileId' | 'mode' | 'rules' | 'seed' | 'initialFrame' | 'version' | 'issuedAt' | 'expiresAt'>;

export interface JoinInput { now: number; /** Version the joiner names. */ version: string; /** Version of this server. */ serverVersion: string; profileId: string | null }
export type JoinResult =
  | { kind: 'ok'; ticket: StoredTicket }
  | { kind: 'not-found' | 'same-account' | 'taken' | 'expired' | 'version' };

/** What the verifier found; `ok` carries the result a settlement stores. */
export type Outcome = { ok: true; result: VerifiedResult } | { ok: false; reason: MatchRejectReason; detail: RejectDetail };
export interface CommitInput {
  digest: Buffer;
  now: number;
  serverVersion: string;
  /** Absent on the first call: the store answers from the ticket's state or asks for a verification (`verify`). */
  outcome: Outcome | null;
}
export type CommitResult =
  | { kind: 'not-found' | 'unjoined' | 'used' | 'expired' | 'version-closed' | 'verify' }
  | { kind: 'verdict'; verdict: MatchVerdict };

export interface MatchStore {
  /** Stores a ticket; null when the account holds `maxOpen` open unexpired tickets already. */
  issue(proof: AccountProof, device: string, ticket: NewTicket, maxOpen: number): Promise<StoredTicket | null>;
  /** Binds seat 1 of an online ticket atomically. */
  join(proof: AccountProof, device: string, id: string, input: JoinInput): Promise<JoinResult>;
  /** One atomic step of a submit under the ticket's row lock; see `commitStep`. */
  commit(proof: AccountProof, device: string, id: string, input: CommitInput): Promise<CommitResult>;
  /** A ticket the account holds a seat of; null otherwise. */
  read(proof: AccountProof, device: string, id: string): Promise<StoredTicket | null>;
  /** Called inside the account-deletion transaction/fence: the account's tickets, those it is the opponent of, and their results. */
  deleteAllForAccount(accountId: string): Promise<void>;
}

export const seatOf = (t: StoredTicket, accountId: string): 0 | 1 | null =>
  t.accountId === accountId ? 0 : t.opponentAccountId === accountId ? 1 : null;
const digestOf = (t: StoredTicket, seat: 0 | 1): Buffer | null => (seat === 0 ? t.digest0 : t.digest1);

/** Decides a join from the (locked) ticket. `bind` means: store the joiner as seat 1. */
export function joinStep(t: StoredTicket | null, accountId: string, input: JoinInput): JoinResult | { kind: 'bind'; ticket: StoredTicket } {
  if (!t || t.mode !== 'online') return { kind: 'not-found' };
  if (t.accountId === accountId) return { kind: 'same-account' };
  if (t.opponentAccountId === accountId) return { kind: 'ok', ticket: t };
  if (t.opponentAccountId) return { kind: 'taken' };
  if (t.status !== 'open' || t.expiresAt <= input.now) return { kind: 'expired' };
  if (input.version !== t.version || t.version !== input.serverVersion) return { kind: 'version' };
  return { kind: 'bind', ticket: t };
}

/** The change a commit step writes: the seat's digest plus any closing fields. */
export interface TicketPatch {
  seat: 0 | 1;
  digest: Buffer;
  status?: Exclude<TicketStatus, 'open'>;
  reason?: MatchRejectReason;
  detail?: RejectDetail;
  pending?: VerifiedResult;
  result?: VerifiedResult;
  closedAt?: number;
}
export type CommitStep = { act: 'reply'; result: CommitResult } | { act: 'write'; patch: TicketPatch; result: CommitResult };

/** The verdict a closed (or pending) ticket replays to a seat that submitted the same log. */
export function storedVerdict(t: StoredTicket): MatchVerdict {
  if (t.status === 'settled' && t.result) return { status: 'accepted', result: t.result };
  if (t.status === 'rejected' && t.reason) return { status: 'rejected', reason: t.reason };
  return { status: 'pending' };
}
const verdict = (v: MatchVerdict): CommitResult => ({ kind: 'verdict', verdict: v });

/**
 * The one rule set of a submit, applied by both stores to the locked ticket row. Order: an online ticket needs both seats;
 * a closed ticket or a seat's own stored digest replays or refuses; then expiry, version, the other seat's digest, and
 * only then the verification (`verify`), whose outcome a second call stores.
 */
export function commitStep(t: StoredTicket, seat: 0 | 1, input: CommitInput): CommitStep {
  const { digest, now, serverVersion, outcome } = input;
  if (t.mode === 'online' && !t.opponentAccountId) return { act: 'reply', result: { kind: 'unjoined' } };
  const own = digestOf(t, seat), other = digestOf(t, seat === 0 ? 1 : 0);
  if (t.status !== 'open' || own) return { act: 'reply', result: own?.equals(digest) ? verdict(storedVerdict(t)) : { kind: 'used' } };
  if (t.expiresAt <= now) return { act: 'reply', result: { kind: 'expired' } };
  if (t.version !== serverVersion) return { act: 'write', patch: { seat, digest, status: 'rejected', reason: 'version', closedAt: now }, result: { kind: 'version-closed' } };
  if (other) {
    if (t.pending && other.equals(digest)) return { act: 'write', patch: { seat, digest, status: 'settled', result: t.pending, closedAt: now }, result: verdict({ status: 'accepted', result: t.pending }) };
    return { act: 'write', patch: { seat, digest, status: 'rejected', reason: 'disagree', closedAt: now }, result: verdict({ status: 'rejected', reason: 'disagree' }) };
  }
  if (!outcome) return { act: 'reply', result: { kind: 'verify' } };
  if (!outcome.ok) return { act: 'write', patch: { seat, digest, status: 'rejected', reason: outcome.reason, detail: outcome.detail, closedAt: now }, result: verdict({ status: 'rejected', reason: outcome.reason }) };
  if (t.mode === 'online') return { act: 'write', patch: { seat, digest, pending: outcome.result }, result: verdict({ status: 'pending' }) };
  return { act: 'write', patch: { seat, digest, status: 'settled', result: outcome.result, closedAt: now }, result: verdict({ status: 'accepted', result: outcome.result }) };
}

const copyTicket = (t: StoredTicket): StoredTicket => ({
  ...t, rules: structuredClone(t.rules), digest0: t.digest0 && Buffer.from(t.digest0), digest1: t.digest1 && Buffer.from(t.digest1),
  pending: t.pending && structuredClone(t.pending), detail: t.detail && { ...t.detail }, result: t.result && structuredClone(t.result),
});

/** In-memory twin of `pgMatchStore`; `authorize` is the account-save store's session, device and fence check. */
export function memoryMatchStore(authorize: (proof: AccountProof, device: string) => void, wait: () => Promise<void> | undefined = () => undefined): MatchStore {
  const tickets = new Map<string, StoredTicket>();
  const guard = async (proof: AccountProof, device: string): Promise<void> => { const pending = wait(); if (pending) await pending; authorize(proof, device); };
  return {
    async issue(proof, device, t, maxOpen) {
      await guard(proof, device);
      let open = 0;
      for (const row of tickets.values()) if (row.accountId === proof.accountId && row.status === 'open' && row.expiresAt > t.issuedAt) open++;
      if (open >= maxOpen) return null;
      const row: StoredTicket = { ...t, accountId: proof.accountId, opponentAccountId: null, opponentProfileId: null, status: 'open', digest0: null, digest1: null, pending: null, reason: null, detail: null, closedAt: null, result: null };
      tickets.set(row.id, copyTicket(row));
      return copyTicket(row);
    },
    async join(proof, device, id, input) {
      await guard(proof, device);
      const t = tickets.get(id) ?? null, step = joinStep(t, proof.accountId, input);
      if (step.kind !== 'bind') return step.kind === 'ok' ? { kind: 'ok', ticket: copyTicket(step.ticket) } : step;
      step.ticket.opponentAccountId = proof.accountId;
      step.ticket.opponentProfileId = input.profileId;
      return { kind: 'ok', ticket: copyTicket(step.ticket) };
    },
    async commit(proof, device, id, input) {
      await guard(proof, device);
      const t = tickets.get(id), seat = t ? seatOf(t, proof.accountId) : null;
      if (!t || seat === null) return { kind: 'not-found' };
      const step = commitStep(t, seat, input);
      if (step.act === 'write') {
        const p = step.patch;
        if (p.seat === 0) t.digest0 = Buffer.from(p.digest); else t.digest1 = Buffer.from(p.digest);
        if (p.status) { t.status = p.status; t.closedAt = p.closedAt ?? null; }
        if (p.reason) t.reason = p.reason;
        if (p.detail) t.detail = { ...p.detail };
        if (p.pending) t.pending = structuredClone(p.pending);
        if (p.result) t.result = structuredClone(p.result);
      }
      return step.result;
    },
    async read(proof, device, id) {
      await guard(proof, device);
      const t = tickets.get(id);
      return t && seatOf(t, proof.accountId) !== null ? copyTicket(t) : null;
    },
    async deleteAllForAccount(accountId) {
      for (const [id, t] of tickets) if (t.accountId === accountId || t.opponentAccountId === accountId) tickets.delete(id);
    },
  };
}
