import { seriesStart, utcDay } from './admin-store';
import type { AdminBotDay } from '@wobble/shared';
import { offRecordRules, type RunPlaceTicket } from '@wobble/shared/match';
import type { MemoryAccountGuard } from './memory-account-guard';
import { isMatchRejectReason, isMatchVoidReason, weekendBonusAt } from '@wobble/shared';
import type { AccountCollection, EventPlaylist, HeadToHead, MatchDeclared, MatchTicket, MatchRejectReason, MatchStoredRules, MatchTicketMode, MatchVerdict, MatchVoidReason, VerifiedResult } from '@wobble/shared';
import type { AccountProof } from './account-save-store';
import { holdsProfile } from './account-save-view';
import type { LedgerBooker } from './ledger';
import { careerAdmission, careerStepOf, careerWon, type CareerBooker, type TicketCareer } from './career';
import type { BracketBook } from './tournaments';
import type { ProgressCreditor, TicketGap } from './achievement-progress';
import { logRatingSkip, type RatingBooker } from './rating';
import type { EndingCounter } from './ending-counts';
import type { QuestCreditor } from './quest-ledger';
import { budgetProfiles, budgetSince, inBudget, playMs, type BookedMatch } from './offline-budget';
import { inRunOrder, needsRunPlace, runAdmission, runTicketsOf, type RunRow } from './run-order';
import { ticketClosing } from './ticket-closing';
import { isConnectionFault, isLockConflict } from './store-faults';
import {
  DEFAULT_ENDINGS, MARKERS_PER_SEAT, admitLog, allowedTicks, checkpointStep, contradictsOwn, decide, decideAgreedIdle, dueAt, hasEvidence, holdsEvidence, recordOf, wholeLog,
  type Checkpoint, type CheckpointInput, type CheckpointResult, type ClosingRecord, type Closing, type Diverged, type EndingLimits, type Marker, type Mutual, type SeatEnd,
} from './match-endings';

/** `void`: closed without penalty (no digest, no reject reason), today only after a canonical version change. */
export type TicketStatus = 'open' | 'settled' | 'rejected' | 'void';
export type RejectDetail = Record<string, number>;

/** A ticket as the stores keep it. Digests are SHA-256 of the decoded input log, one per seat. */
export interface StoredTicket {
  id: string;
  /** Null after this seat's account is deleted; the other seat retains the ticket. */
  accountId: string | null;
  /**
   * Checked at issue (and join for the opponent's) to be a live profile of the account's synced collection, so it is a
   * profile of that account; whether its balances and items are honest is slice 4's ledger. Loadout and quest period are
   * not bound before slice 4: the server holds no inventory or quest calendar of its own yet, and neither feeds the sim.
   */
  profileId: string | null;
  /** Null before joining or after seat 1's deletion; joinedAt preserves occupancy. */
  opponentAccountId: string | null;
  /** Issued by the server's ranked queue (#1330): only `ranked.ts` sets it, and only a ranked join may bind such a ticket. */
  ranked: boolean;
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
  /** Online: each seat's latest checkpoints (at most `CHECKPOINT_RING`), stamped with the server time they arrived (slice 3). */
  checkpoints: [Checkpoint[], Checkpoint[]];
  /** Online: each seat's verified log, kept so the ticket can be decided later without running a log again. */
  ends: [SeatEnd | null, SeatEnd | null];
  /** Online: the highest state both seats confirmed alike; only ever raised (`match-endings.ts`). */
  mutual: Mutual | null;
  /** Online: when an open ticket with evidence must be looked at again (the sweep); null otherwise. */
  dueAt: number | null;
  /** Online: server time of the join; retained after account deletion. The wall-clock bound of checkpoints and logs counts from it. */
  joinedAt: number | null;
  /** Online: each seat's last authenticated request on the ticket (checkpoint, log receipt, status read), refused ones too. */
  seen: [number | null, number | null];
  /** Online: each seat's receipt markers of logs in verification, one per request. */
  received: [Marker[], Marker[]];
  /** Online: when the ticket first held evidence (a log, a marker, a divergence); stored once, the cap counts from it. */
  evidenceAt: number | null;
  /** Online: the lowest tick at which the seats committed different links. */
  diverged: Diverged | null;
  /** A tournament ticket's server-issued bracket (#1497, `tournaments.ts`); null for every other ticket and for one issued before migration 034. */
  bracketId: string | null;
  /**
   * The weekly event the server admitted a bot or online ticket to at issue (#1586): the event running at server time, with its
   * rules exactly. Null for every other ticket and for one issued before migration 039; such a ticket counts for no event quest.
   */
  event: EventPlaylist | null;
  /**
   * The career opponent a bot ticket was admitted for (#1725), and whether it was the profile's next opponent at issue (only such
   * a ticket's verified win pays first-win gold). Null for every other ticket and for one issued before migration 045.
   */
  career: TicketCareer | null;
  /** Online: what closed the ticket (rule, tail, presence, divergence), for slice 4. */
  closing: ClosingRecord | null;
  /**
   * A local ticket's start mark (#2706): server time of the first report that its match started; null before it, for an online
   * ticket and for every ticket of a client from before #2706. A marked ticket can no longer be released (`ticketReleaseStep`).
   */
  startedAt: number | null;
}
/**
 * A local two-player or tournament ticket may name a second profile of the issuing account on side 1 (#1346): the store keeps it as
 * seat 1 of the same account (`opponentAccountId` = the issuer, `opponentProfileId`, `opponentDeclared`), so every per-seat reader
 * books side 1 as it books side 0. Absent or null: no seat 1, as every bot and online ticket.
 */
export interface LocalSeat { profileId: string; declared: MatchDeclared }
export type NewTicket = Pick<StoredTicket, 'id' | 'ranked' | 'profileId' | 'declared' | 'mode' | 'rules' | 'seed' | 'initialFrame' | 'version' | 'issuedAt' | 'expiresAt'> & { localSeat?: LocalSeat | null; /** Tournament only: an unpaid bracket of the issuing account, else `unknown-bracket`. */ bracketId?: string | null;
  /** Bot or online only (#1586): the event the issue route admitted, checked there against server time and the event's rules. */ event?: EventPlaylist | null;
  /** Bot only (#1725): the career opponent, its rules checked by the route; the store checks it against the profile's step, else `career-locked`. */ career?: string | null };

/**
 * Local (`bot`, `2p`, `tournament`) and online tickets count against separate open caps (#1346): a local ticket left open by an
 * abandoned match expires unused, and a day of those must never refuse an online or ranked ticket.
 */
export const sameCap = (a: MatchTicketMode, b: MatchTicketMode): boolean => (a === 'online') === (b === 'online');

export type IssueResult = { kind: 'ok'; ticket: StoredTicket } | { kind: 'run-order'; from: number | null } | { kind: 'too-many' | 'unknown-profile' | 'unknown-bracket' | 'career-locked' };
export interface JoinInput { now: number; /** Version the joiner names. */ version: string; /** Version of this server. */ serverVersion: string; profileId: string | null; declared: MatchDeclared;
  /** Only the server's ranked queue passes true: a ranked ticket binds only a ranked join, any other ticket only an ordinary one. */ ranked?: boolean;
  /** Read once under the locks: the join is judged and stamped by that time, never by `now` taken before the lock wait. Required, so no caller keeps the stale time. */ clock: () => number }
export type JoinResult =
  | { kind: 'ok'; ticket: StoredTicket }
  | { kind: 'not-found' | 'same-account' | 'taken' | 'expired' | 'version' | 'unknown-profile' | 'void' };

/** What the verifier found; `ok` carries the result a settlement stores. */
export type Outcome =
  | {
    ok: true; /** The finished result; null for an unfinished online log. */ result: VerifiedResult | null; /** Online: the seat's verified log. */ end: SeatEnd | null;
    /** Local two-player: the sides that never sent input (`idleSides`), which the ledger pays nothing. */ idle?: [boolean, boolean];
  }
  | { ok: false; reason: MatchRejectReason; detail: RejectDetail };
export interface CommitInput {
  /** Null on the first, cheap call: the store answers every state that needs no log, else asks for the digest (`digest`). */
  digest: Buffer | null;
  now: number;
  serverVersion: string;
  /** Absent until verified: the store answers from the ticket's state or asks for a verification (`verify`, with the ticket). */
  outcome: Outcome | null;
  /** Frames of the submitted log (the receipt marker's length). */
  length: number;
  /** The submission claims a give-up (#2410): only such a log of a bot ticket is still taken after the expiry (#2683). */
  giveUp?: boolean;
  /** The request's own id: its receipt marker is written with it and cleared only by it. */
  receipt?: string;
  /** Local log arrival, before any database or verifier wait; online logs use their locked receipt marker. */
  arrivedAt?: number;
  /** Read once the row lock is held; its time replaces `now` (an answer such as `expired` stays final for a request that waited). */
  clock?: () => number;
  endings: EndingLimits;
}
export type CommitResult =
  | { kind: 'not-found' | 'unjoined' | 'used' | 'expired' | 'receipt-lost' | /** The log comes again later: a run match whose match before is undecided (#3118), or a profile's offline budget is used up (#3168). */ 'waits' }
  | { kind: 'void'; reason: MatchVoidReason }
  /** `bots`: a ticket for two against two (#3327): its log has four places, and no input at those of the bots. */
  | { kind: 'digest'; bots?: readonly boolean[] }
  | { kind: 'verify'; ticket: StoredTicket }
  | { kind: 'verdict'; verdict: MatchVerdict };

/** One seat of a ranked ticket: who acts, and the claim that seat stores. */
export interface RankedSeat { proof: AccountProof; device: string; profileId: string | null; declared: MatchDeclared }

/** Facts read under the issuing account's lock; authentication stays with the adapter. */
export interface IssueFacts { profilesOwned: boolean; bracketUnpaid: boolean; careerStep: number; /** The profile's other run tickets (#3118), for a match of a run. */ runs: readonly RunPlaceTicket[]; open: number; maxOpen: number }
/** Production refusal precedence: both profiles, bracket, career, the order of a run, then the issuer's cap. */
export function admitIssue(facts: IssueFacts, t: NewTicket): Exclude<IssueResult, { kind: 'ok' }> | { kind: 'ok'; career: TicketCareer | null } {
  if (!facts.profilesOwned) return { kind: 'unknown-profile' };
  if (t.bracketId && (t.mode !== 'tournament' || !facts.bracketUnpaid)) return { kind: 'unknown-bracket' };
  let career: TicketCareer | null = null;
  if (t.career) {
    const admitted = careerAdmission(t.career, facts.careerStep);
    if (admitted.kind !== 'ok') return admitted;
    career = admitted.career;
  }
  const run = runAdmission(t, facts.runs);
  if (run.kind !== 'ok') return run;
  if (facts.open >= facts.maxOpen) return { kind: 'too-many' };
  return { kind: 'ok', career };
}

/** Ranked input binds the queue's host and never carries local-only admission claims. */
export const rankedIssueTicket = (t: NewTicket, host: RankedSeat): NewTicket => ({
  ...t, ranked: true, profileId: host.profileId, declared: host.declared, localSeat: null, bracketId: null, event: null, career: null,
});
export interface IssueGuest { accountId: string; profileId: string | null; declared: MatchDeclared; joinedAt: number }
/** The initial row for both issue paths, before any adapter stores it. */
export function issuedRow(accountId: string, t: NewTicket, career: TicketCareer | null, guest?: IssueGuest): StoredTicket {
  const { localSeat, bracketId, event, career: _careerId, ...base } = t;
  return {
    ...base, accountId, bracketId: bracketId ?? null, event: event ? { ...event } : null, career, declared: declaredCopy(t.declared),
    opponentAccountId: guest?.accountId ?? (localSeat ? accountId : null), opponentProfileId: guest ? guest.profileId : localSeat?.profileId ?? null,
    opponentDeclared: guest ? declaredCopy(guest.declared) : localSeat ? declaredCopy(localSeat.declared) : null, joinedAt: guest?.joinedAt ?? null,
    status: 'open', digest0: null, digest1: null, pending: null, reason: null, detail: null, closedAt: null, result: null,
    checkpoints: [[], []], ends: [null, null], mutual: null, dueAt: null, seen: [null, null], received: [[], []], diverged: null, closing: null, evidenceAt: null,
    startedAt: null,
  };
}

export interface MatchStore {
  /** Stores a ticket; `too-many` when the account holds `maxOpen` open unexpired tickets of the same cap (`sameCap`), `unknown-profile` when `profileId` or the `localSeat` profile is no live profile of its collection. */
  issue(proof: AccountProof, device: string, ticket: NewTicket, maxOpen: number): Promise<IssueResult>;
  /** Binds seat 1 of an online ticket atomically. */
  join(proof: AccountProof, device: string, id: string, input: JoinInput): Promise<JoinResult>;
  /**
   * The ranked queue's ticket (#1330): stores `ticket` as `host` and binds `guest` as seat 1 in one step, under both
   * accounts' session, device and fence checks. Anything that refuses either seat stores nothing, so a failed pairing
   * leaves no open ticket on either account. `too-many` counts the host's open tickets only, as `issue` does.
   */
  issueRanked(host: RankedSeat, guest: RankedSeat, ticket: NewTicket, joinedAt: number, maxOpen: number): Promise<IssueResult | { kind: 'same-account' }>;
  /**
   * Closes the open ticket `id` as void (`interrupted`, no penalty), without a session: the ranked queue calls it for a ticket whose pairing
   * broke while it was issued (#1363). A void ticket counts toward no open-ticket limit. False when no open ticket `id` exists.
   */
  voidOpen(id: string, now: number): Promise<boolean>;
  /** The online ticket of two accounts with this seed, issued at `since` or later, without a session: a tournament asks for the matches of its bracket (#2892). */
  playedOnline(host: string, guest: string, seed: number, since: number): Promise<StoredTicket | null>;
  /** The start mark of a local ticket the account issued (`startMarkStep`), under the ticket's row lock. */
  markStarted(proof: AccountProof, device: string, id: string, now: number, serverVersion: string): Promise<StartResult>;
  /** Releases a local ticket the account issued and never marked started (`ticketReleaseStep`), under the ticket's row lock. */
  release(proof: AccountProof, device: string, id: string, now: number): Promise<ReleaseResult>;
  /** Whether `profileId` is a live profile of the account's synced collection, read under its session and device check. */
  ownsProfile(proof: AccountProof, device: string, profileId: string): Promise<boolean>;
  /** One atomic step of a submit under the ticket's row lock; see `commitStep`. */
  commit(proof: AccountProof, device: string, id: string, input: CommitInput): Promise<CommitResult>;
  /** A ticket the account holds a seat of; null otherwise. */
  read(proof: AccountProof, device: string, id: string): Promise<StoredTicket | null>;
  /** Like `read`, but first voids an open ticket of another version and decides one whose deadline passed (`refreshStep`): a write. */
  status(proof: AccountProof, device: string, id: string, now: number, serverVersion: string, endings: EndingLimits, clock?: () => number): Promise<StoredTicket | null>;
  /** Stores a seat's checkpoint of an online ticket under the row lock (`checkpointStep`), after `refreshStep`. */
  checkpoint(proof: AccountProof, device: string, id: string, input: CheckpointInput, endings: EndingLimits): Promise<CheckpointResult>;
  /**
   * Decides (or voids, on another version) up to `max` open online tickets whose deadline passed; the number closed. Background
   * sweep, no session. A ticket with a seat inside a pending account deletion is left open and out of the count until the
   * deletion removes or anonymises the seat (#1665, #2106); a thrown settlement is judged by `sweepFault`.
   */
  settleDue(now: number, max: number, serverVersion: string, endings?: EndingLimits, clock?: () => number): Promise<number>;
  /** Inside the deletion transaction/fence: remove sole-account tickets; anonymise the deleted seat of shared tickets. */
  deleteAllForAccount(accountId: string): Promise<void>;
  /** The server's career step of (account, profile) (#1725, `careerStepOf`): its stored save's step and its verified career wins. */
  careerStep(accountId: string, profileId: string): Promise<number>;
}

export type StartResult = { kind: 'ok'; seed: number } | { kind: 'not-found' | 'online' | 'closed' };
export type ReleaseResult = { kind: 'released' | 'not-found' | 'online' | 'started' | 'closed' };

/**
 * The start mark (#2706, maintainer decisions of 2026-12-20 and 2026-12-21): the client reports that the match of a local ticket
 * it issued starts, and gets the match seed only here (`ticketOf` leaves it out of the issue answer), so no log can exist before
 * the mark. Only the issuing account marks (seat 1 of a local ticket is the same account); an online ticket has its join and
 * checkpoints instead. The first mark is kept; a repeat is `ok` with the same seed and writes nothing. A closed ticket (settled,
 * rejected, void) is `closed` and gives no seed. So is an open one of another canonical version, marked before or not: like every other
 * request (`versionStep`) the mark closes it void first, because its log could no longer count (#2787).
 * The mark binds the result (maintainer decision of 2026-12-21): a local log counts only from it (`matchStartOf`, `allowedTicks`),
 * so a log of an unmarked ticket, or one marked less than its play time before it arrived, is `too-fast`. Shared by both stores.
 */
export function startMarkStep(t: StoredTicket | null, accountId: string, now: number, serverVersion: string): { result: StartResult; patch: TicketPatch | null } {
  if (!t || t.accountId !== accountId) return { result: { kind: 'not-found' }, patch: null };
  if (t.mode === 'online') return { result: { kind: 'online' }, patch: null };
  if (t.status !== 'open') return { result: { kind: 'closed' }, patch: null };
  const version = versionStep(t, now, serverVersion);
  if (version) return { result: { kind: 'closed' }, patch: version };
  return { result: { kind: 'ok', seed: t.seed }, patch: t.startedAt === null ? { seat: 0, startedAt: now } : null };
}

/**
 * The release of a local ticket the client will not play (#2706): an open ticket without the start mark closes void
 * (`released`, no penalty), so neither the podium's complete path (`decideRegistration`) nor the streak gap (`breaksStreak`)
 * reads it as a hidden loss. A marked ticket is `started` and stays open: a player who lost a started match cannot take it back.
 * A repeat on a released ticket is `released` again and writes nothing; any other closed ticket is `closed`. Shared by both stores.
 */
export function ticketReleaseStep(t: StoredTicket | null, accountId: string, now: number): { result: ReleaseResult; patch: TicketPatch | null } {
  if (!t || t.accountId !== accountId) return { result: { kind: 'not-found' }, patch: null };
  if (t.mode === 'online') return { result: { kind: 'online' }, patch: null };
  if (t.status === 'void' && t.reason === 'released') return { result: { kind: 'released' }, patch: null };
  if (t.status !== 'open') return { result: { kind: 'closed' }, patch: null };
  if (t.startedAt !== null) return { result: { kind: 'started' }, patch: null };
  return { result: { kind: 'released' }, patch: { seat: 0, status: 'void', reason: 'released', closedAt: now, dueAt: null } };
}

/**
 * How long after migration 055 a missing start mark still says nothing (#2779): `deploy/deploy.sh` migrates while the old API serves
 * and recreates it afterwards, so tickets issued in between carry their seed. Too long only keeps the stricter rule for longer.
 */
export const START_MARK_MARGIN_MS = 60 * 60 * 1000;
/**
 * Whether `t` is a spare nobody can have played (#2779): an open local ticket without the start mark, whose seed therefore never left
 * the server. It hides no match, so neither the podium's complete path (`decideRegistration`) nor the streak gap (`breaksStreak`)
 * reads it as a loss, also when the page that held it is gone and never releases it. `startMarkSince`: the time the start mark came
 * to this store; a ticket issued before it, or within `START_MARK_MARGIN_MS` after it, can carry its seed from issue, so its missing
 * mark says nothing.
 */
export const neverPlayable = (t: Pick<StoredTicket, 'status' | 'mode' | 'startedAt' | 'issuedAt'>, startMarkSince: number): boolean =>
  t.status === 'open' && t.mode !== 'online' && t.startedAt === null && t.issuedAt >= startMarkSince + START_MARK_MARGIN_MS;

export const seatOf = (t: StoredTicket, accountId: string): 0 | 1 | null =>
  t.accountId === accountId ? 0 : t.opponentAccountId === accountId ? 1 : null;
const digestOf = (t: StoredTicket, seat: 0 | 1): Buffer | null => (seat === 0 ? t.digest0 : t.digest1);
/** The rules as a client knows them: one from before #3118 refuses a run with a field it does not know. */
function sentRules(rules: MatchStoredRules): MatchStoredRules {
  if (rules.run?.seed === undefined) return rules;
  const { seed: _, ...run } = rules.run;
  return { ...rules, run };
}
/** What a seat reads of its ticket. */
export const ticketOf = (t: StoredTicket, side: 0 | 1): MatchTicket => ({
  weekendFactor: weekendBonusAt(t.issuedAt).factor,
  // A local ticket's seed goes out only with its start mark (#2706, `startMarkStep`): no log can be played before it.
  id: t.id, side, mode: t.mode, ...(t.mode === 'online' ? { seed: t.seed } : {}), rules: sentRules(t.rules), initialFrame: t.initialFrame, version: t.version, expiresAt: t.expiresAt,
  // The seat's own claim exactly as stored at issue/join (a repeat never changes it).
  declared: side === 0 ? t.declared : t.opponentDeclared ?? t.declared,
  // Absent for a ticket without an event: older clients and servers never see the key.
  ...(t.event ? { event: { kind: t.event.kind, catalogVersion: t.event.catalogVersion, weekId: t.event.weekId, eventId: t.event.eventId } } : {}),
  ...(t.career ? { career: t.career.id } : {}),
});

/** The `careerStep` a stored collection holds for profile `id` (#1725); undefined without one. */
export const savedCareerStep = (collection: AccountCollection | undefined, id: string): unknown => {
  const body = collection?.find(d => d.key === `stats:${id}`)?.body;
  return typeof body === 'object' && body !== null ? (body as Record<string, unknown>).careerStep : undefined;
};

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
  if (!t || t.mode !== 'online' || t.ranked !== (input.ranked === true)) return { kind: 'not-found' };
  if (t.status === 'void') return { kind: 'void' };
  if (t.status === 'open' && t.version !== input.serverVersion) return { kind: 'void-now', ticket: t };
  if (t.accountId === accountId) return { kind: 'same-account' };
  if (t.opponentAccountId === accountId) return { kind: 'ok', ticket: t };
  if (t.opponentAccountId || t.joinedAt !== null) return { kind: 'taken' };
  if (t.status !== 'open' || t.expiresAt <= input.now) return { kind: 'expired' };
  if (input.version !== t.version) return { kind: 'version' };
  return { kind: 'bind', ticket: t };
}

/** The change a step writes: the seat's digest (none for a void) plus any closing fields and slice 3's ending state. */
export interface TicketPatch {
  seat: 0 | 1;
  digest?: Buffer;
  status?: Exclude<TicketStatus, 'open'>;
  reason?: MatchRejectReason | MatchVoidReason;
  detail?: RejectDetail;
  pending?: VerifiedResult;
  result?: VerifiedResult;
  /** The digest stored with `result` when no seat submits in this step (a deadline settlement); else `digest`. */
  resultDigest?: Buffer;
  closedAt?: number;
  checkpoints?: StoredTicket['checkpoints'];
  ends?: StoredTicket['ends'];
  mutual?: Mutual | null;
  /** Undefined: unchanged (also for the fields below). */
  dueAt?: number | null;
  joinedAt?: number;
  seen?: StoredTicket['seen'];
  received?: StoredTicket['received'];
  diverged?: Diverged | null;
  closing?: ClosingRecord;
  evidenceAt?: number;
  /** The start mark (`startMarkStep`); set once. */
  startedAt?: number;
}
export type CommitStep = { act: 'reply'; result: CommitResult } | { act: 'write'; patch: TicketPatch; result: CommitResult };

/** The verdict a closed (or pending) ticket replays to a seat that submitted the same log. */
export function storedVerdict(t: StoredTicket): MatchVerdict {
  if (t.status === 'settled' && t.result) return { status: 'accepted', result: t.result };
  if (t.status === 'rejected' && isMatchRejectReason(t.reason)) return { status: 'rejected', reason: t.reason };
  return { status: 'pending' };
}
/** The reason a void ticket shows; `version` for a row written before slice 3 named others. */
export const voidReasonOf = (t: StoredTicket): MatchVoidReason => (isMatchVoidReason(t.reason) ? t.reason : 'version');
const verdict = (v: MatchVerdict): CommitResult => ({ kind: 'verdict', verdict: v });
const withSeat = <T>(pair: readonly [T, T], seat: 0 | 1, value: T): [T, T] => (seat === 0 ? [value, pair[1]] : [pair[0], value]);
/** Presence of `seat` at `at`; it only rises: an older request handled after a newer one keeps the newer time. */
const seenAt = (seen: StoredTicket['seen'], seat: 0 | 1, at: number): StoredTicket['seen'] => withSeat(seen, seat, Math.max(seen[seat] ?? at, at));
const digestFor = (t: StoredTicket, seat: 0 | 1): Buffer | undefined => digestOf(t, seat) ?? undefined;

/** The patch that closes an open ticket as `c` decides; `from` = the seat whose log the result was read from. */
export function closePatch(t: StoredTicket, c: Closing, now: number, record: ClosingRecord | null = null): TicketPatch {
  const closing = record ? { closing: record } : {};
  if (c.status === 'void') return { seat: 0, status: 'void', reason: c.reason, closedAt: now, dueAt: null, ...closing };
  return { seat: c.from, status: 'settled', result: c.result, resultDigest: digestFor(t, c.from), closedAt: now, dueAt: null, ...closing };
}
const closingResult = (c: Closing): CommitResult => (c.status === 'void' ? { kind: 'void', reason: c.reason } : verdict({ status: 'accepted', result: c.result }));

/** The ticket as a patch leaves it, in the fields the rules read. */
const patched = (t: StoredTicket, p: TicketPatch): StoredTicket => ({
  ...t,
  ...(p.digest ? (p.seat === 0 ? { digest0: p.digest } : { digest1: p.digest }) : {}),
  ...(p.pending ? { pending: p.pending } : {}),
  ...(p.checkpoints ? { checkpoints: p.checkpoints } : {}),
  ...(p.ends ? { ends: p.ends } : {}),
  ...(p.mutual !== undefined ? { mutual: p.mutual } : {}),
  ...(p.seen ? { seen: p.seen } : {}),
  ...(p.received ? { received: p.received } : {}),
  ...(p.diverged !== undefined ? { diverged: p.diverged } : {}),
  ...(p.evidenceAt !== undefined ? { evidenceAt: p.evidenceAt } : {}),
});

/**
 * Applies a request's own changes `p` (presence, marker, commitment) to an open online ticket, then evaluates the decision
 * table on the result (design 9.8, rule 20): a closing patch with its record, or `p` with the new `due_at`.
 */
export function evolve(t: StoredTicket, p0: TicketPatch, now: number, lim: EndingLimits): { patch: TicketPatch; closing: Closing | null } {
  // The first evidence anchors the cap and ends the expiry, once (rule 19, 9.7): nothing later moves or removes it.
  const first = t.evidenceAt === null && holdsEvidence(patched(t, p0)), p = first ? { ...p0, evidenceAt: now } : p0;
  const next = patched(t, p), d = decide(next, now, lim);
  if (d) return { patch: { ...p, ...closePatch(next, d.closing, now, d.record), seat: p.seat }, closing: d.closing };
  return { patch: { ...p, dueAt: dueAt(next, now, lim) }, closing: null };
}

/**
 * What every request applies first to the locked ticket (submit, checkpoint, status, start mark; join has its own version rule): an open
 * ticket of another canonical version becomes void (R0). Nothing else: the request's own presence and marker count from its
 * arrival (design 9.8, rule 20), so the decision table runs once, after them (`evolve`). Null when nothing changes.
 */
export function versionStep(t: StoredTicket, now: number, serverVersion: string): TicketPatch | null {
  if (t.status !== 'open' || t.version === serverVersion) return null;
  return { seat: 0, status: 'void', reason: 'version', closedAt: now, dueAt: null, ...(t.mode === 'online' ? { closing: recordOf(t, 0) } : {}) };
}

/**
 * The sweep's step on a due ticket (no request, so no presence): R0, then the decision table on the ticket as it stands. A
 * passed `due_at` that decides nothing moves on. Null when nothing changes.
 */
export function refreshStep(t: StoredTicket, now: number, serverVersion: string, lim: EndingLimits): TicketPatch | null {
  if (t.status !== 'open') return null;
  const version = versionStep(t, now, serverVersion);
  if (version) return version;
  if (t.mode !== 'online' || (!t.opponentAccountId && t.joinedAt === null)) return null;
  const d = decide(t, now, lim);
  if (d) return closePatch(t, d.closing, now, d.record);
  if (t.dueAt !== null && t.dueAt <= now) return { seat: 0, dueAt: dueAt(t, now, lim) };
  return null;
}

/** A status read: the reading seat's presence on an open, joined online ticket, then the decision table. Null: nothing to write. */
export function statusPatch(t: StoredTicket, seat: 0 | 1, now: number, lim: EndingLimits): TicketPatch | null {
  if (t.status !== 'open' || t.mode !== 'online' || (!t.opponentAccountId && t.joinedAt === null)) return null;
  return evolve(t, { seat, seen: seenAt(t.seen, seat, now) }, now, lim).patch;
}

/**
 * The one rule set of a submit, applied by both stores to the locked ticket row (after `versionStep`). Every state that
 * needs no log answers first, so a caller can ask with `digest: null` before it expands anything: a void ticket stays void;
 * an open ticket of another canonical version becomes void, joined or not (a deploy bumped the version: this server cannot
 * re-simulate the old sim, and the player did nothing wrong); an online ticket needs both seats; a closed ticket without this
 * seat's digest refuses; an open one past its expiry refuses while it never held evidence (rule 19), except for the give-up of a
 * bot match: the device kept the open match past its limit and ends it as a give-up (#2683), never as a finished log. On an open, joined
 * online ticket every call the store judges is presence (rule 9), and the first call of a new log writes the request's receipt marker
 * (rule 10). Then the digest decides: a seat's own stored digest replays or refuses; the other seat's equal digest settles a
 * finished log (R1), or an agreed unfinished one by the AFK rule (R2), unless it contradicts the seat's own commitments. Only
 * then the verification (`verify`), whose outcome a further call stores. An online log is never closed by its own fault (K):
 * a failed verification or a log that contradicts the seat's own commitments (`admitLog`) is refused unstored. An admitted
 * log is stored with its marker time; each call ends with the decision table (`evolve`).
 */
export function commitStep(t: StoredTicket, seat: 0 | 1, input: CommitInput): CommitStep {
  const { digest, now, serverVersion, outcome, endings: lim } = input;
  const online = t.mode === 'online', receipt = input.receipt ?? '';
  if (t.status === 'void') return { act: 'reply', result: { kind: 'void', reason: voidReasonOf(t) } };
  if (t.status === 'open' && t.version !== serverVersion) return { act: 'write', patch: { ...versionStep(t, now, serverVersion)!, seat }, result: { kind: 'void', reason: 'version' } };
  if (online && (!t.opponentAccountId && t.joinedAt === null)) return { act: 'reply', result: { kind: 'unjoined' } };
  const otherSeat = seat === 0 ? 1 : 0;
  const own = digestOf(t, seat), other = digestOf(t, otherSeat), otherEnd = t.ends[otherSeat];
  if (t.status !== 'open' && !own) return { act: 'reply', result: { kind: 'used' } };
  const markers = t.received[seat], mine = markers.find(m => m.id === receipt);
  /** Presence (and `extra`) on an open online ticket, then the table; the reply stands unless the table closes the ticket. */
  const contact = (result: CommitResult, extra: Partial<TicketPatch> = {}): CommitStep => {
    if (!online || t.status !== 'open') return { act: 'reply', result };
    const { patch, closing } = evolve(t, { seat, seen: seenAt(t.seen, seat, now), ...extra }, now, lim);
    return { act: 'write', patch, result: !closing ? result : closing.status === 'void' ? { kind: 'void', reason: closing.reason } : own ? closingResult(closing) : { kind: 'used' } };
  };
  const expired = t.status === 'open' && !own && t.expiresAt <= now && !hasEvidence(t);
  if (expired && !(t.mode === 'bot' && input.giveUp)) return contact({ kind: 'expired' });
  if (!digest) {
    if (!own) {
      const allowed = allowedTicks(t, online ? mine?.at ?? now : input.arrivedAt ?? now, lim);
      if (input.length > allowed) {
        const result = verdict({ status: 'rejected', reason: 'too-fast' });
        if (online) return contact(result, { received: withSeat(t.received, seat, markers.filter(m => m.id !== receipt)) });
        // No digest was expanded: the closed ticket answers later submits as used.
        return { act: 'write', patch: { seat, status: 'rejected', reason: 'too-fast', detail: { length: input.length, allowed }, closedAt: now, dueAt: null }, result };
      }
    }
    const wanted: CommitResult = { kind: 'digest', ...(t.rules.team && { bots: t.rules.team.bots }) };
    if (own || !online || mine) return contact(wanted);
    // A new log: its own marker, never refreshed, kept beside the markers of other requests of this seat.
    return contact(wanted, { received: withSeat(t.received, seat, [...markers, { id: receipt, at: now, length: input.length }].slice(-MARKERS_PER_SEAT)) });
  }
  if (own) return contact(own.equals(digest) ? verdict(storedVerdict(t)) : { kind: 'used' });
  // A concurrent submit can evict this marker while we wait or verify. Never replace its time with a later one.
  if (online && input.receipt !== undefined && !mine) return contact({ kind: 'receipt-lost' });
  // Leaving verification: this request's marker goes, the presence stays, other requests' markers stay.
  const done: TicketPatch = online ? { seat, seen: seenAt(t.seen, seat, now), received: withSeat(t.received, seat, markers.filter(m => m.id !== receipt)) } : { seat };
  const at = mine?.at ?? now;
  if (other?.equals(digest) && otherEnd && contradictsOwn(t, seat, otherEnd)) {
    // The other seat's log, but this seat committed otherwise before: refused like any contradicting log (rule 6); the divergence is already stored.
    return { act: 'write', patch: evolve(t, done, now, lim).patch, result: verdict({ status: 'rejected', reason: 'contradicts' }) };
  }
  if (other?.equals(digest)) {
    if (t.pending && (!otherEnd || otherEnd.finished)) {
      return { act: 'write', patch: { ...done, digest, status: 'settled', result: t.pending, closedAt: now, dueAt: null, ...(online ? { closing: recordOf(t, 1) } : {}) }, result: verdict({ status: 'accepted', result: t.pending }) };
    }
    if (otherEnd) {
      // The same unfinished log from both seats: agreed in full (R2). An AFK end settles now; else the table decides later.
      const ends = withSeat(t.ends, seat, { ...otherEnd, at }), mutual = wholeLog(t.mutual, otherEnd);
      const idle = decideAgreedIdle(t, otherEnd.end, lim, otherSeat);
      if (idle) return { act: 'write', patch: { ...done, ...closePatch(t, idle, now, recordOf(patched(t, { ...done, ends, mutual }), 2)), seat, digest, ends, mutual }, result: closingResult(idle) };
      const { patch, closing } = evolve(t, { ...done, digest, ends, mutual }, now, lim);
      return { act: 'write', patch, result: closing ? closingResult(closing) : verdict({ status: 'pending' }) };
    }
  }
  if (!outcome) return { act: 'reply', result: { kind: 'verify', ticket: t } };
  if (!outcome.ok) {
    const refused = verdict({ status: 'rejected', reason: outcome.reason });
    if (online) return { act: 'write', patch: evolve(t, done, now, lim).patch, result: refused };
    return { act: 'write', patch: { seat, digest, status: 'rejected', reason: outcome.reason, detail: outcome.detail, closedAt: now, dueAt: null }, result: refused };
  }
  if (online) {
    if (!outcome.end) throw new Error('an online log needs its end');
    const end = { ...outcome.end, at };
    const admitted = admitLog(t, seat, end, now);
    if (!admitted) return { act: 'write', patch: evolve(t, done, now, lim).patch, result: verdict({ status: 'rejected', reason: 'contradicts' }) };
    const ends = withSeat(t.ends, seat, end);
    const pending = outcome.result && !t.pending ? { pending: outcome.result } : {};
    const { patch, closing } = evolve(t, { ...done, digest, ends, mutual: admitted.mutual, diverged: admitted.diverged, ...pending }, now, lim);
    return { act: 'write', patch, result: closing ? closingResult(closing) : verdict({ status: 'pending' }) };
  }
  if (!outcome.result) throw new Error('a local ticket settles only a finished log');
  // The flag is only a claim: a log that reached its game over had to arrive before the expiry.
  if (expired && outcome.result.ending !== 'giveup') return { act: 'reply', result: { kind: 'expired' } };
  return { act: 'write', patch: { seat, digest, status: 'settled', result: outcome.result, closedAt: now }, result: verdict({ status: 'accepted', result: outcome.result }) };
}

/** Applies a step's patch to an in-memory ticket (the memory store's write; the pg store writes the same fields). */
export function applyPatch(t: StoredTicket, p: TicketPatch): void {
  if (p.digest) { if (p.seat === 0) t.digest0 = Buffer.from(p.digest); else t.digest1 = Buffer.from(p.digest); }
  if (p.status) { t.status = p.status; t.closedAt = p.closedAt ?? null; }
  if (p.reason) t.reason = p.reason;
  if (p.detail) t.detail = { ...p.detail };
  if (p.pending) t.pending = structuredClone(p.pending);
  if (p.result) t.result = structuredClone(p.result);
  if (p.checkpoints) t.checkpoints = structuredClone(p.checkpoints);
  if (p.ends) t.ends = structuredClone(p.ends);
  if (p.mutual !== undefined) t.mutual = p.mutual && { ...p.mutual };
  if (p.dueAt !== undefined) t.dueAt = p.dueAt;
  if (p.joinedAt !== undefined) t.joinedAt = p.joinedAt;
  if (p.seen) t.seen = [p.seen[0], p.seen[1]];
  if (p.received) t.received = structuredClone(p.received);
  if (p.diverged !== undefined) t.diverged = p.diverged && { ...p.diverged };
  if (p.closing) t.closing = structuredClone(p.closing);
  if (p.evidenceAt !== undefined) t.evidenceAt = p.evidenceAt;
  if (p.startedAt !== undefined) t.startedAt = p.startedAt;
}

/**
 * A checkpoint step as a patch (or a reply), shared by both stores. Every checkpoint on an open, joined online ticket is
 * presence, a refused one too (design 9.2, rule 9); a stored one may raise the mutual state or record a divergence. Then the
 * decision table runs.
 */
export function checkpointPatch(t: StoredTicket, seat: 0 | 1, input: CheckpointInput, lim: EndingLimits): { patch: TicketPatch | null; result: CheckpointResult } {
  const step = checkpointStep(t, seat, input, lim);
  switch (step.kind) {
    case 'void': case 'not-online': case 'unjoined': case 'closed': case 'expired': case 'not-found': case 'ok': return { patch: null, result: step };
    default: break;
  }
  const seen = seenAt(t.seen, seat, input.now);
  const own: TicketPatch = step.kind === 'write'
    ? { seat, seen, checkpoints: withSeat(t.checkpoints, seat, step.checkpoints), mutual: step.mutual, diverged: step.diverged }
    : { seat, seen };
  return { patch: evolve(t, own, input.now, lim).patch, result: step.kind === 'write' || step.kind === 'repeat' ? { kind: 'ok' } : step };
}

const copyTicket = (t: StoredTicket): StoredTicket => ({
  ...t, rules: structuredClone(t.rules), declared: declaredCopy(t.declared), opponentDeclared: t.opponentDeclared && declaredCopy(t.opponentDeclared), digest0: t.digest0 && Buffer.from(t.digest0), digest1: t.digest1 && Buffer.from(t.digest1),
  pending: t.pending && structuredClone(t.pending), detail: t.detail && { ...t.detail }, result: t.result && structuredClone(t.result),
  checkpoints: structuredClone(t.checkpoints), ends: structuredClone(t.ends), mutual: t.mutual && { ...t.mutual },
  seen: [t.seen[0], t.seen[1]], received: structuredClone(t.received), diverged: t.diverged && { ...t.diverged }, closing: t.closing && structuredClone(t.closing), career: t.career && { ...t.career },
});

/**
 * One line for a due ticket the sweep could not decide this run (#1331): its settlement failed and was rolled back, the ticket
 * stays open, and the run goes on with the next ticket. `retry`: a lock conflict, decided by a later run or request. Otherwise a
 * persistent fault (a rating that cannot be written, say) that needs a look. The ticket id and the error code only.
 */
export const sweepFaultCode = (e: unknown): string =>
  typeof e === 'object' && e !== null && typeof (e as { code?: unknown }).code === 'string' ? (e as { code: string }).code : e instanceof Error ? e.name : 'unknown';
export const logSweepSkip = (ticket: string, e: unknown, retry: boolean, log: (line: string) => void = line => console.error(line)): void => {
  log(JSON.stringify({ event: 'sweep-skipped', ticket, why: retry ? 'lock-conflict' : 'error', code: sweepFaultCode(e) }));
};

/**
 * What an error thrown by one due ticket's settlement (rolled back, the ticket stays open) means for the sweep (#1339, #2106):
 * `retry`: a lock conflict (`isLockConflict`, a 57014 included), decided by a later run or request, not counted. `fail`: a
 * connection or shutdown fault (`isConnectionFault`), not the ticket's: the run fails and the caller logs it once. `count`:
 * every other error, whatever its class, is the ticket's: logged and counted, so an unknown error on the oldest due ticket
 * never holds back the tickets due after it. PostgreSQL persists the count after rollback; memory uses `sweepFailures`.
 */
export type SweepFault = 'retry' | 'count' | 'fail';
export const sweepFault = (e: unknown): SweepFault => (isLockConflict(e) ? 'retry' : isConnectionFault(e) ? 'fail' : 'count');

/** Ticket faults after which settlement is parked. Ten sweep runs 30 s apart take 5 minutes; requests share PostgreSQL's count. */
export const SWEEP_MAX_FAILURES = 10;
/** Tickets the failure count is kept for at once; the oldest goes first, so a burst of faulty tickets cannot grow it. */
const SWEEP_TRACKED = 1000;

/**
 * The order the sweep takes due tickets in (#2222): the earliest due time first, equal due times by ticket id in code-unit order.
 * PostgreSQL's `settleDue` selects with `ORDER BY t.due_at, t.id COLLATE "C"`, the same order (ids are ASCII), so a `max` cut
 * picks the same tickets in both stores.
 */
const sweepOrder = (a: StoredTicket, b: StoredTicket): number => (a.dueAt! - b.dueAt!) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * The memory sweep's failure count per ticket (#1339, review of #1387). Every error of the ticket's settlement adds one, except a lock
 * conflict (a later run settles it) and a connection fault (it fails the whole run); a settlement clears it. At `max` failures
 * before a settlement the ticket is given up: one `sweep-gave-up` line, and the sweep
 * leaves it out from then on, so it no longer takes one of every run's slots. Kept in memory: a restart tries each ticket again,
 * and a request on the ticket still settles it.
 */
export function sweepFailures(max = SWEEP_MAX_FAILURES, log: (line: string) => void = line => console.error(line)) {
  const failures = new Map<string, number>();
  const failed = (ticket: string): void => {
    const n = (failures.get(ticket) ?? 0) + 1;
    failures.delete(ticket);
    failures.set(ticket, n);
    if (failures.size > SWEEP_TRACKED) failures.delete(failures.keys().next().value!);
    if (n === max) log(JSON.stringify({ event: 'sweep-gave-up', ticket, failures: n }));
  };
  return {
    /** The tickets given up, for the sweep to leave out. */
    givenUp(): string[] { return [...failures].filter(([, n]) => n >= max).map(([id]) => id); },
    failed,
    /** The ticket's settlement threw `e`: by `sweepFault`, rethrown (`fail`), or logged and, for `count`, counted. */
    skipped(ticket: string, e: unknown): void {
      const fault = sweepFault(e);
      if (fault === 'fail') throw e;
      logSweepSkip(ticket, e, fault === 'retry', log);
      if (fault === 'count') failed(ticket);
    },
    /** The ticket settled: its count goes. */
    settled(ticket: string): void { failures.delete(ticket); },
  };
}

/** The local two-player idle sides a commit's verified outcome carries; null otherwise. */
export const idleOf = (input: Pick<CommitInput, 'outcome'>): [boolean, boolean] | null => (input.outcome?.ok && input.outcome.idle) || null;

/** A request's input with the time read under the lock (`clock`), when it carries one. */
export const underLock = <T extends { now: number; clock?: () => number }>(input: T): T => (input.clock ? { ...input, now: input.clock() } : input);

/**
 * Whether a ticket counts in the score of its two accounts (#2329): a settled online ticket, whose result names the winning seat
 * (an early ending too, as the server settled it), with both seats still set. Ranked, quick, room and challenge matches are all
 * online; bot, local, tournament and playtest (#2982) tickets never count, nor open, rejected, void or parked ones. The SQL twin is `scores` (pg-friends.ts).
 */
export const countsInScore = (t: StoredTicket): t is StoredTicket & { accountId: string; opponentAccountId: string; result: VerifiedResult } =>
  t.mode === 'online' && !offRecordRules(t.rules) && !t.rules.team && t.status === 'settled' && t.result !== null && t.accountId !== null && t.opponentAccountId !== null;

/** The memory match store with its memory-only reads. */
export interface MemoryMatches extends MatchStore {
  botMatchesPerDay(now: number): Promise<AdminBotDay[]>;
  /** The score of `accountId` against each of `others` (#2329, `countsInScore`); a pair that never played is absent. */
  headToHead(accountId: string, others: readonly string[]): Map<string, HeadToHead>;
  /** Whether the account settled two online matches with one other account (`countsInScore`). */
  rematched(accountId: string): boolean;
  /** Test seed, as the PostgreSQL tests insert rows: stores a copy of `ticket` as given, past every rule. */
  seed(ticket: StoredTicket): void;
}

/** What the memory store applies on a closing, one per `ClosingEffect` of `ticketClosing`; all required, as PostgreSQL applies all of them. */
export interface MemoryClosingEffects {
  ledger: LedgerBooker; ratings: RatingBooker; endings: EndingCounter; quests: QuestCreditor; progress: ProgressCreditor; career: CareerBooker;
  referral: (accountIds: readonly string[], at: number) => void;
}

/** In-memory twin of `pgMatchStore`; `guard` runs the account-save store's session, device and fence checks before the operation. */
export function memoryMatchStore(
  guard: MemoryAccountGuard,
  collectionOf: (accountId: string) => AccountCollection | undefined,
  effects: MemoryClosingEffects,
  brackets: Pick<BracketBook, 'get' | 'addTicket'>,
  /** The deletion fence (#1665): the account is inside a pending deletion; the sweep leaves its tickets open. */
  fenced: (accountId: string) => boolean,
): MemoryMatches {
  const tickets = new Map<string, StoredTicket>(), failures = sweepFailures();
  /** The opponents of (account, profile)'s verified career wins; `earned`: only those that were the next opponent at issue (#1725). */
  const careerWins = (accountId: string, profileId: string, earned = false): string[] => [...tickets.values()]
    .filter(u => u.accountId === accountId && u.profileId === profileId && u.career && (!earned || u.career.next) && u.status === 'settled' && u.result && careerWon(u.result))
    .map(u => u.career!.id);
  /** The tickets of (account, profile) on either seat, for the streak gap of the achievement counters (#1481). */
  const gaps = (accountId: string, profileId: string): TicketGap[] => [...tickets.values()]
    .filter(u => (u.accountId === accountId && u.profileId === profileId) || (u.opponentAccountId === accountId && u.opponentProfileId === profileId))
    .map(u => ({ id: u.id, issuedAt: u.issuedAt, status: u.status, reason: u.reason, mode: u.mode, startedAt: u.startedAt, playtest: offRecordRules(u.rules) }));
  /** The run tickets of (account, profile) but `except` (#3118). */
  const runsOf = (accountId: string | null, profileId: string | null, except?: string): RunRow[] => [...tickets.values()]
    .filter(u => u.id !== except && u.accountId === accountId && u.profileId === profileId && u.rules.run);
  /**
   * Applies a patch; a closing of a two-seat online ticket is counted (#1339), and one that settles the ticket rates a ranked
   * one (#1331) unless the counted pair is suspicious under `lim`'s rule, and books it (the ledger, #1343) in the same step; the
   * same rule holds the gold of any online ticket it settles (#1445), ranked or not: of each seat it finds suspicious (#1480).
   * The count is stored and the rating made first: a rating that throws leaves the ticket and the counts as they were, like
   * the rolled-back PostgreSQL transaction. A settlement also counts its seats' achievement progress (#1481), except a held
   * seat's (#1496).
   */
  const write = (t: StoredTicket, patch: TicketPatch, now: number, lim: EndingLimits, idle: [boolean, boolean] | null = null): void => {
    const closing = ticketClosing(t, patch, lim, effects.ledger.openedAt()), at = patch.closedAt ?? now;
    const count = closing.ending ? effects.endings.count(t, closing.ending) : null;
    for (const effect of closing.effects(count?.pair ?? null)) {
      switch (effect.kind) {
        case 'rate': effects.ratings.rate(t, effect.result, at); break;
        case 'hold': effects.ratings.hold(t, at); break;
        case 'write-ticket': count?.commit(); applyPatch(t, patch); break;
        case 'log': logRatingSkip(t, effect.why); break;
        case 'book': effects.ledger.book(t, effect.result, at, idle, effect.held, effect.preopen); break;
        case 'quests': effects.quests.credit(t, effect.result, at, effect.held); break;
        case 'progress': effects.progress.credit(t, effect.result, at, idle, gaps, effect.held); break;
        case 'career': if (t.accountId !== null && t.profileId !== null) effects.career.book(t.accountId, t.profileId, careerWins(t.accountId, t.profileId, true), at); break;
        // After the settlement, never part of it: a fault leaves the closing as it is (PostgreSQL's after-commit step).
        case 'referral': try { effects.referral(effect.accounts, at); } catch (e) { console.error(`referral payout failed: ${e instanceof Error ? e.name : 'unknown'}`); } break;
      }
    }
  };
  /** `versionStep` before a request. */
  const version = (t: StoredTicket, now: number, serverVersion: string, lim: EndingLimits): void => {
    const patch = versionStep(t, now, serverVersion);
    if (patch) write(t, patch, now, lim);
  };
  /** The booked offline matches of (account, profile) that started at `since` or later, on either seat (#3168). */
  const bookedOf = (accountId: string, profileId: string, since: number): BookedMatch[] => [...tickets.values()].flatMap(u =>
    u.mode !== 'online' && u.status === 'settled' && u.result && u.startedAt !== null && u.startedAt >= since
      && ((u.accountId === accountId && u.profileId === profileId) || (u.opponentAccountId === accountId && u.opponentProfileId === profileId))
      ? [{ startedAt: u.startedAt, ms: playMs(u.result.ticks, u.rules) }] : []);
  const issueIn = (accountId: string, t: NewTicket, maxOpen: number, guest?: IssueGuest): IssueResult => {
    const collection = collectionOf(accountId), bracket = t.bracketId ? brackets.get(t.bracketId) : undefined;
    let open = 0;
    for (const row of tickets.values()) if (row.accountId === accountId && row.status === 'open' && row.expiresAt > t.issuedAt && sameCap(row.mode, t.mode)) open++;
    const profiles: readonly (readonly [string, string | null])[] = [[accountId, t.profileId], guest ? [guest.accountId, guest.profileId] : [accountId, t.localSeat?.profileId ?? null]];
    const admitted = admitIssue({
      profilesOwned: profiles.every(([owner, id]) => id === null || holdsProfile(collectionOf(owner), id)),
      bracketUnpaid: !!bracket && bracket.accountId === accountId && !bracket.paid,
      careerStep: t.career && t.profileId !== null ? careerStepOf(savedCareerStep(collection, t.profileId), careerWins(accountId, t.profileId)) : 0,
      runs: t.rules.run ? runTicketsOf(runsOf(accountId, t.profileId), t.issuedAt) : [], open, maxOpen,
    }, t);
    if (admitted.kind !== 'ok') return admitted;
    const row = issuedRow(accountId, t, admitted.career, guest);
    tickets.set(row.id, copyTicket(row));
    if (t.bracketId) brackets.addTicket(t.bracketId, row.id);
    return { kind: 'ok', ticket: copyTicket(row) };
  };
  return {
    async botMatchesPerDay(now) {
      const days = new Map<string, AdminBotDay>();
      const start = seriesStart(now);
      for (const t of tickets.values()) {
        // Local bot verification stores its result and closedAt together, matching match_results.verified_at.
        if (t.mode !== 'bot' || offRecordRules(t.rules) || t.rules.team || t.status !== 'settled' || !t.result || t.accountId === null || fenced(t.accountId)
          || t.closedAt === null || t.closedAt < start || t.closedAt > now) continue;
        const day = utcDay(t.closedAt), personality = t.rules.personality?.[1] ?? 'classic', level = t.rules.level;
        const key = `${day}:${personality}:${level}`, row = days.get(key) ?? { day, personality, level, matches: 0, playerWins: 0 };
        row.matches++; if (t.result.winner === 0) row.playerWins++;
        days.set(key, row);
      }
      return [...days.values()];
    },
    seed(ticket) { tickets.set(ticket.id, copyTicket(ticket)); },
    headToHead(accountId, others) {
      const wanted = new Set(others), out = new Map<string, HeadToHead>();
      for (const t of tickets.values()) {
        if (!countsInScore(t)) continue;
        const seat = t.accountId === accountId ? 0 : t.opponentAccountId === accountId ? 1 : null;
        const other = seat === 0 ? t.opponentAccountId : t.accountId;
        if (seat === null || !wanted.has(other)) continue;
        const score = out.get(other) ?? { won: 0, lost: 0 };
        if (t.result.winner === seat) score.won++; else score.lost++;
        out.set(other, score);
      }
      return out;
    },
    rematched(accountId) {
      const met = new Set<string>();
      for (const t of tickets.values()) {
        if (!countsInScore(t) || (t.accountId !== accountId && t.opponentAccountId !== accountId)) continue;
        const other = t.accountId === accountId ? t.opponentAccountId : t.accountId;
        if (met.has(other)) return true;
        met.add(other);
      }
      return false;
    },
    async careerStep(accountId, profileId) { return careerStepOf(savedCareerStep(collectionOf(accountId), profileId), careerWins(accountId, profileId)); },
    async issue(proof, device, t, maxOpen) {
      return guard(proof, device, () => {
        return issueIn(proof.accountId, t, maxOpen);
      });
    },
    async join(proof, device, id, input0) {
      return guard(proof, device, () => {
        const input = underLock(input0);
        const t = tickets.get(id) ?? null, step = joinStep(t, proof.accountId, input);
        // A void (R0): it counts, but rates nothing, so the rule's thresholds are never read.
        if (step.kind === 'void-now') { write(step.ticket, versionStep(step.ticket, input.now, input.serverVersion)!, input.now, DEFAULT_ENDINGS); return { kind: 'void' }; }
        if (step.kind !== 'bind') return step.kind === 'ok' ? { kind: 'ok', ticket: copyTicket(step.ticket) } : step;
        if (input.profileId !== null && !holdsProfile(collectionOf(proof.accountId), input.profileId)) return { kind: 'unknown-profile' };
        step.ticket.opponentAccountId = proof.accountId;
        step.ticket.opponentProfileId = input.profileId;
        step.ticket.opponentDeclared = declaredCopy(input.declared);
        step.ticket.joinedAt = input.now;
        return { kind: 'ok', ticket: copyTicket(step.ticket) };
      });
    },
    async issueRanked(host, guest, t, joinedAt, maxOpen) {
      if (host.proof.accountId === guest.proof.accountId) return { kind: 'same-account' };
      return guard(host.proof, host.device, () => guard(guest.proof, guest.device, () => {
        return issueIn(host.proof.accountId, rankedIssueTicket(t, host), maxOpen, { accountId: guest.proof.accountId, profileId: guest.profileId, declared: guest.declared, joinedAt });
      }));
    },
    async playedOnline(host, guest, seed, since) {
      const t = [...tickets.values()].find(x => x.mode === 'online' && x.accountId === host && x.opponentAccountId === guest && x.seed === seed && x.issuedAt >= since);
      return t ? copyTicket(t) : null;
    },
    async voidOpen(id, now) {
      const t = tickets.get(id);
      if (!t || t.status !== 'open') return false;
      write(t, { seat: 0, status: 'void', reason: 'interrupted', closedAt: now, dueAt: null }, now, DEFAULT_ENDINGS);
      return true;
    },
    async markStarted(proof, device, id, now, serverVersion) {
      return guard(proof, device, () => {
        const t = tickets.get(id), step = startMarkStep(t ?? null, proof.accountId, now, serverVersion);
        if (t && step.patch) write(t, step.patch, now, DEFAULT_ENDINGS);
        return step.result;
      });
    },
    async release(proof, device, id, now) {
      return guard(proof, device, () => {
        const t = tickets.get(id), step = ticketReleaseStep(t ?? null, proof.accountId, now);
        if (t && step.patch) write(t, step.patch, now, DEFAULT_ENDINGS);
        return step.result;
      });
    },
    async ownsProfile(proof, device, profileId) {
      return guard(proof, device, () => {
        return holdsProfile(collectionOf(proof.accountId), profileId);
      });
    },
    async commit(proof, device, id, input0) {
      return guard(proof, device, () => {
        const input = underLock(input0);
        const t = tickets.get(id), seat = t ? seatOf(t, proof.accountId) : null;
        if (!t || seat === null) return { kind: 'not-found' };
        version(t, input.now, input.serverVersion, input.endings);
        const plain = commitStep(t, seat, input);
        const placed = needsRunPlace(t, plain) ? inRunOrder(plain, t, runsOf(t.accountId, t.profileId, t.id), seat, input) : plain;
        const since = budgetSince(t.startedAt ?? t.issuedAt, input.now, input.endings);
        const step = inBudget(placed, t, budgetProfiles(t, placed).map(p => bookedOf(proof.accountId, p, since)), input.now, input.endings);
        if (step.result.kind === 'verify') return { kind: 'verify', ticket: copyTicket(t) };
        if (step.act === 'write') write(t, step.patch, input.now, input.endings, idleOf(input));
        return step.result;
      });
    },
    async read(proof, device, id) {
      return guard(proof, device, () => {
        const t = tickets.get(id);
        return t && seatOf(t, proof.accountId) !== null ? copyTicket(t) : null;
      });
    },
    async status(proof, device, id, now0, serverVersion, endings, clock) {
      return guard(proof, device, () => {
        const now = clock?.() ?? now0;
        const t = tickets.get(id), seat = t ? seatOf(t, proof.accountId) : null;
        if (!t || seat === null) return null;
        version(t, now, serverVersion, endings);
        const patch = statusPatch(t, seat, now, endings);
        if (patch) write(t, patch, now, endings);
        return copyTicket(t);
      });
    },
    async checkpoint(proof, device, id, input0, endings) {
      return guard(proof, device, () => {
        const input = underLock(input0);
        const t = tickets.get(id), seat = t ? seatOf(t, proof.accountId) : null;
        if (!t || seat === null) return { kind: 'not-found' };
        version(t, input.now, input.serverVersion, endings);
        const { patch, result } = checkpointPatch(t, seat, input, endings);
        if (patch) write(t, patch, input.now, endings);
        return result;
      });
    },
    async settleDue(now, max, serverVersion, endings = DEFAULT_ENDINGS, clock) {
      let n = 0;
      const givenUp = new Set(failures.givenUp());
      const due = [...tickets.values()]
        .filter(t => t.status === 'open' && t.dueAt !== null && t.dueAt <= now && !givenUp.has(t.id)
          && ![t.accountId, t.opponentAccountId].some(id => id !== null && fenced(id)))
        .sort(sweepOrder).slice(0, max);
      for (const t of due) {
        const at = clock?.() ?? now;
        try {
          const patch = refreshStep(t, at, serverVersion, endings);
          if (patch) write(t, patch, at, endings);
          if (patch?.status) { failures.settled(t.id); n++; }
        } catch (e) { failures.skipped(t.id, e); }
      }
      return n;
    },
    async deleteAllForAccount(accountId) {
      for (const [id, t] of tickets) {
        if (t.accountId !== accountId && t.opponentAccountId !== accountId) continue;
        const other = t.accountId === accountId ? t.opponentAccountId : t.accountId;
        if (other === null || other === accountId) { tickets.delete(id); continue; }
        // Older joined rows may predate joinedAt; their wall-clock bound already falls back to issuedAt.
        t.joinedAt ??= t.issuedAt;
        if (t.accountId === accountId) { t.accountId = null; t.profileId = null; t.declared = anonymousDeclared(); }
        else { t.opponentAccountId = null; t.opponentProfileId = null; t.opponentDeclared = null; }
      }
    },
  };
}

/** No identifying claim is kept for a deleted issuer; the DB's issuer declaration columns remain non-null. */
export const anonymousDeclared = (): MatchDeclared => ({
  loadout: { skin: 'plain', parts: [], color: '', ball: '' }, questPeriod: { daily: '', weekly: '' },
});
