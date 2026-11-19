import type { AccountCollection, MatchDeclared, MatchRejectReason, MatchStoredRules, MatchTicketMode, MatchVerdict, MatchVoidReason, VerifiedResult } from '@wobble/shared';
import type { AccountProof } from './account-save-store';

/** `void`: closed without penalty (no digest, no reject reason), today only after a canonical version change. */
export type TicketStatus = 'open' | 'settled' | 'rejected' | 'void';
export type RejectDetail = Record<string, number>;

/** A ticket as the stores keep it. Digests are SHA-256 of the decoded input log, one per seat. */
export interface StoredTicket {
  id: string;
  accountId: string;
  /**
   * Checked at issue (and join for the opponent's) to be a live profile of the account's synced collection, so it is a
   * profile of that account; whether its balances and items are honest is slice 4's ledger. Loadout and quest period are
   * not bound before slice 4: the server holds no inventory or quest calendar of its own yet, and neither feeds the sim.
   */
  profileId: string | null;
  opponentAccountId: string | null;
  opponentProfileId: string | null;
  /**
   * Each seat's claim at match start (loadout, quest period): DECLARED, shape-checked only, never verified or changed
   * here. Slice 4 compares it with the server inventory and quest calendar at settlement and must not assume it is true.
   */
  declared: MatchDeclared;
  opponentDeclared: MatchDeclared | null;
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
  /** A reject reason (`rejected`) or a void reason (`void`). */
  reason: MatchRejectReason | MatchVoidReason | null;
  detail: RejectDetail | null;
  issuedAt: number;
  expiresAt: number;
  closedAt: number | null;
  /** The verified result once settled. */
  result: VerifiedResult | null;
}
export type NewTicket = Pick<StoredTicket, 'id' | 'profileId' | 'declared' | 'mode' | 'rules' | 'seed' | 'initialFrame' | 'version' | 'issuedAt' | 'expiresAt'>;

export type IssueResult = { kind: 'ok'; ticket: StoredTicket } | { kind: 'too-many' | 'unknown-profile' };
export interface JoinInput { now: number; /** Version the joiner names. */ version: string; /** Version of this server. */ serverVersion: string; profileId: string | null; declared: MatchDeclared }
export type JoinResult =
  | { kind: 'ok'; ticket: StoredTicket }
  | { kind: 'not-found' | 'same-account' | 'taken' | 'expired' | 'version' | 'unknown-profile' | 'void' };

/** What the verifier found; `ok` carries the result a settlement stores. */
export type Outcome = { ok: true; result: VerifiedResult } | { ok: false; reason: MatchRejectReason; detail: RejectDetail };
export interface CommitInput {
  /** Null on the first, cheap call: the store answers every state that needs no log, else asks for the digest (`digest`). */
  digest: Buffer | null;
  now: number;
  serverVersion: string;
  /** Absent until verified: the store answers from the ticket's state or asks for a verification (`verify`, with the ticket). */
  outcome: Outcome | null;
}
export type CommitResult =
  | { kind: 'not-found' | 'unjoined' | 'used' | 'expired' | 'void' | 'digest' }
  | { kind: 'verify'; ticket: StoredTicket }
  | { kind: 'verdict'; verdict: MatchVerdict };

export interface MatchStore {
  /** Stores a ticket; `too-many` when the account holds `maxOpen` open unexpired tickets, `unknown-profile` when `profileId` is no live profile of its collection. */
  issue(proof: AccountProof, device: string, ticket: NewTicket, maxOpen: number): Promise<IssueResult>;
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
/** Whether a stored account collection holds a live (not tombstoned) profile document `id`. */
export const holdsProfile = (collection: AccountCollection | undefined, id: string): boolean =>
  !!collection?.some(d => d.key === `profile:${id}` && d.body !== null);

/** A declared claim rebuilt field by field, so nothing but the schema's fields is ever stored. */
export const declaredCopy = (d: MatchDeclared): MatchDeclared => ({
  loadout: { skin: d.loadout.skin, parts: [...d.loadout.parts], color: d.loadout.color, ball: d.loadout.ball },
  questPeriod: { daily: d.questPeriod.daily, weekly: d.questPeriod.weekly },
});

/**
 * Decides a join from the (locked) ticket. `bind` means: store the joiner as seat 1; `void-now`: close the open ticket as
 * void first, because its version is no longer this server's (the same rule as a submit, before any seat question).
 */
export function joinStep(t: StoredTicket | null, accountId: string, input: JoinInput): JoinResult | { kind: 'bind'; ticket: StoredTicket } | { kind: 'void-now'; ticket: StoredTicket } {
  if (!t || t.mode !== 'online') return { kind: 'not-found' };
  if (t.status === 'void') return { kind: 'void' };
  if (t.status === 'open' && t.version !== input.serverVersion) return { kind: 'void-now', ticket: t };
  if (t.accountId === accountId) return { kind: 'same-account' };
  if (t.opponentAccountId === accountId) return { kind: 'ok', ticket: t };
  if (t.opponentAccountId) return { kind: 'taken' };
  if (t.status !== 'open' || t.expiresAt <= input.now) return { kind: 'expired' };
  if (input.version !== t.version) return { kind: 'version' };
  return { kind: 'bind', ticket: t };
}

/** The change a commit step writes: the seat's digest (none for a void) plus any closing fields. */
export interface TicketPatch {
  seat: 0 | 1;
  digest?: Buffer;
  status?: Exclude<TicketStatus, 'open'>;
  reason?: MatchRejectReason | MatchVoidReason;
  detail?: RejectDetail;
  pending?: VerifiedResult;
  result?: VerifiedResult;
  closedAt?: number;
}
export type CommitStep = { act: 'reply'; result: CommitResult } | { act: 'write'; patch: TicketPatch; result: CommitResult };

/** The verdict a closed (or pending) ticket replays to a seat that submitted the same log. */
export function storedVerdict(t: StoredTicket): MatchVerdict {
  if (t.status === 'settled' && t.result) return { status: 'accepted', result: t.result };
  if (t.status === 'rejected' && t.reason && t.reason !== 'version') return { status: 'rejected', reason: t.reason };
  return { status: 'pending' };
}
const verdict = (v: MatchVerdict): CommitResult => ({ kind: 'verdict', verdict: v });

/**
 * The one rule set of a submit, applied by both stores to the locked ticket row. Every state that needs no log answers
 * first, so a caller can ask with `digest: null` before it expands anything: a void ticket stays void; an open ticket of
 * another canonical version becomes void, joined or not (a deploy bumped the version: this server
 * cannot re-simulate the old sim, and the player did nothing wrong, so no digest, no reason to hold against them); an
 * online ticket needs both seats; a closed ticket without this seat's digest refuses; an open one past its expiry refuses. Then the digest decides: a seat's
 * own stored digest replays or refuses, the other seat's digest settles or disagrees, and only then the verification
 * (`verify`), whose outcome a further call stores.
 */
export function commitStep(t: StoredTicket, seat: 0 | 1, input: CommitInput): CommitStep {
  const { digest, now, serverVersion, outcome } = input;
  if (t.status === 'void') return { act: 'reply', result: { kind: 'void' } };
  if (t.status === 'open' && t.version !== serverVersion) return { act: 'write', patch: { seat, status: 'void', reason: 'version', closedAt: now }, result: { kind: 'void' } };
  if (t.mode === 'online' && !t.opponentAccountId) return { act: 'reply', result: { kind: 'unjoined' } };
  const own = digestOf(t, seat), other = digestOf(t, seat === 0 ? 1 : 0);
  if (t.status !== 'open' && !own) return { act: 'reply', result: { kind: 'used' } };
  if (t.status === 'open' && !own && t.expiresAt <= now) return { act: 'reply', result: { kind: 'expired' } };
  if (!digest) return { act: 'reply', result: { kind: 'digest' } };
  if (own) return { act: 'reply', result: own.equals(digest) ? verdict(storedVerdict(t)) : { kind: 'used' } };
  if (other) {
    if (t.pending && other.equals(digest)) return { act: 'write', patch: { seat, digest, status: 'settled', result: t.pending, closedAt: now }, result: verdict({ status: 'accepted', result: t.pending }) };
    return { act: 'write', patch: { seat, digest, status: 'rejected', reason: 'disagree', closedAt: now }, result: verdict({ status: 'rejected', reason: 'disagree' }) };
  }
  if (!outcome) return { act: 'reply', result: { kind: 'verify', ticket: t } };
  if (!outcome.ok) return { act: 'write', patch: { seat, digest, status: 'rejected', reason: outcome.reason, detail: outcome.detail, closedAt: now }, result: verdict({ status: 'rejected', reason: outcome.reason }) };
  if (t.mode === 'online') return { act: 'write', patch: { seat, digest, pending: outcome.result }, result: verdict({ status: 'pending' }) };
  return { act: 'write', patch: { seat, digest, status: 'settled', result: outcome.result, closedAt: now }, result: verdict({ status: 'accepted', result: outcome.result }) };
}

const copyTicket = (t: StoredTicket): StoredTicket => ({
  ...t, rules: structuredClone(t.rules), declared: declaredCopy(t.declared), opponentDeclared: t.opponentDeclared && declaredCopy(t.opponentDeclared), digest0: t.digest0 && Buffer.from(t.digest0), digest1: t.digest1 && Buffer.from(t.digest1),
  pending: t.pending && structuredClone(t.pending), detail: t.detail && { ...t.detail }, result: t.result && structuredClone(t.result),
});

/** In-memory twin of `pgMatchStore`; `authorize` is the account-save store's session, device and fence check. */
export function memoryMatchStore(
  authorize: (proof: AccountProof, device: string) => void,
  wait: () => Promise<void> | undefined = () => undefined,
  collectionOf: (accountId: string) => AccountCollection | undefined = () => undefined,
): MatchStore {
  const tickets = new Map<string, StoredTicket>();
  const guard = async (proof: AccountProof, device: string): Promise<void> => { const pending = wait(); if (pending) await pending; authorize(proof, device); };
  return {
    async issue(proof, device, t, maxOpen) {
      await guard(proof, device);
      if (t.profileId !== null && !holdsProfile(collectionOf(proof.accountId), t.profileId)) return { kind: 'unknown-profile' };
      let open = 0;
      for (const row of tickets.values()) if (row.accountId === proof.accountId && row.status === 'open' && row.expiresAt > t.issuedAt) open++;
      if (open >= maxOpen) return { kind: 'too-many' };
      const row: StoredTicket = { ...t, declared: declaredCopy(t.declared), accountId: proof.accountId, opponentAccountId: null, opponentProfileId: null, opponentDeclared: null, status: 'open', digest0: null, digest1: null, pending: null, reason: null, detail: null, closedAt: null, result: null };
      tickets.set(row.id, copyTicket(row));
      return { kind: 'ok', ticket: copyTicket(row) };
    },
    async join(proof, device, id, input) {
      await guard(proof, device);
      const t = tickets.get(id) ?? null, step = joinStep(t, proof.accountId, input);
      if (step.kind === 'void-now') { Object.assign(step.ticket, { status: 'void', reason: 'version', closedAt: input.now }); return { kind: 'void' }; }
      if (step.kind !== 'bind') return step.kind === 'ok' ? { kind: 'ok', ticket: copyTicket(step.ticket) } : step;
      if (input.profileId !== null && !holdsProfile(collectionOf(proof.accountId), input.profileId)) return { kind: 'unknown-profile' };
      step.ticket.opponentAccountId = proof.accountId;
      step.ticket.opponentProfileId = input.profileId;
      step.ticket.opponentDeclared = declaredCopy(input.declared);
      return { kind: 'ok', ticket: copyTicket(step.ticket) };
    },
    async commit(proof, device, id, input) {
      await guard(proof, device);
      const t = tickets.get(id), seat = t ? seatOf(t, proof.accountId) : null;
      if (!t || seat === null) return { kind: 'not-found' };
      const step = commitStep(t, seat, input);
      if (step.result.kind === 'verify') return { kind: 'verify', ticket: copyTicket(t) };
      if (step.act === 'write') {
        const p = step.patch;
        if (p.digest) { if (p.seat === 0) t.digest0 = Buffer.from(p.digest); else t.digest1 = Buffer.from(p.digest); }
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
