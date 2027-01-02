import type { MemoryAccountGuard } from './memory-account-guard';
import { MATCH_TICKET_TTL_MS, type AccountCollection, type VerifiedResult } from '@wobble/shared';
import {
  activateQuests, atSetBreak, calendarAt, claimQuest, dailyBonus, decodeProfiles, decodeStats, parseQuestState, questClaimable, questEnded, questEventAt, questInventory, seatView, settleQuestMatch,
  type QuestInventory, type QuestMatchCapture, type QuestMatchResult, type QuestState,
} from '@wobble/shared/match';
import type { HeldSeats } from './ending-counts';
import { postEntries, priorUnder, seatHeld, type LedgerEntry, type LedgerPost } from './ledger';
import { holdsProfile } from './account-save-view';
import type { StoredTicket } from './match-store';
import type { AccountProof } from './account-save-store';

/**
 * Server quests (#1341 slice 3, #1345), shadow: per (account, profile) the server assigns the daily and weekly quests from server
 * time and the profile's stored zone, and credits them from verified tickets and the server's own visit event. A finished quest
 * waits for its claim (#1408 AC-5): the claim books its gold once in the ledger, and only for a quest of the current period that
 * the server's own state shows as finished. The rules are the client's reducers in claim mode (`activateQuests`,
 * `settleQuestMatch`, `claimQuest`); nothing here reads the client clock, a client quest flag or a match's declared loadout as
 * ownership. Nothing reads it yet.
 */

/** What the server takes from a profile's stored documents: the zone its quests run in and the inventory they draw from. */
export interface QuestDocs { zone: string | null; inventory: QuestInventory }

/** What a settlement or a visit leaves: the new state. A quest it finished stays without a receipt until its claim (#1408). */
export interface QuestCredit { state: QuestState }

/** The ledger key of a quest: `quest:<instance id>`, and the instance id names the profile, the period and the slot. */
export const questReceipt = (questId: string): string => `quest:${questId}`;

const EMPTY_INVENTORY: QuestInventory = { colors: [], items: [], balls: [] };

const validZone = (zone: unknown): zone is string => {
  if (typeof zone !== 'string' || !zone) return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone: zone }); return true; } catch { return false; }
};

/**
 * The zone and inventory of `profileId` in a stored account collection: the zone of the quest state in its `stats:<id>` document
 * (the client pins it at its first assignment) and the inventory of its `profile:<id>` document. A missing, deleted or unreadable
 * document gives no zone, or the inventory every profile starts with.
 */
export function questDocsOf(collection: AccountCollection | undefined, profileId: string): QuestDocs {
  const body = (key: string): unknown => collection?.find(d => d.key === key)?.body ?? null;
  const statsBody = body(`stats:${profileId}`), profileBody = body(`profile:${profileId}`);
  const zone = statsBody === null ? null : parseQuestState(decodeStats(JSON.stringify(statsBody)).quests)?.zone ?? null;
  const profile = profileBody === null ? null : decodeProfiles(JSON.stringify([profileBody]), null, () => profileId).profiles[0] ?? null;
  return { zone: validZone(zone) ? zone : null, inventory: profile ? questInventory(profile) : questInventory(null) };
}

const periodsOf = (s: QuestState) => [s.daily, s.weekly, ...s.archived];
/** Claim mode (#1408): the reducers move a quest to its target and never pay it; only `claimQuest` does. */
const CLAIM = { claim: true } as const;

/**
 * Instance ids of the periods a ticket before its expiry (`MATCH_TICKET_TTL_MS` after its issue) can still count towards at `at`: a
 * period that ended before `at - TTL` can host none. A late give-up of a bot match (#2683) settles an older ticket; it counts only
 * for start periods the state still holds, and nothing is kept for it. The client retains a past period while a match it started there is in
 * flight; the server cannot see those, so it keeps every period that could hold one.
 */
function retained(s: QuestState | null, at: number): string[] {
  if (!s) return [];
  const oldest = calendarAt(at - MATCH_TICKET_TTL_MS, s.zone);
  return periodsOf(s).filter(p => p.key >= (p.kind === 'daily' ? oldest.day : oldest.week)).flatMap(p => p.quests.map(q => q.id));
}

/**
 * The zone is the server row's once it exists (#1385): the stored stats document only seeds the first assignment, and a zone the
 * client writes after that is never read, so a claim or a save upload cannot move the profile into another zone's period.
 */
function activate(previous: QuestState | null, profileId: string, docs: QuestDocs, now: number, intentional: boolean, keep: readonly string[] = []): QuestState | null {
  const zone = previous?.zone ?? docs.zone;
  if (!zone) return null;
  // A new weekly board names the event running at server time (#1586), as the client's draw does.
  return activateQuests(previous ?? undefined, {
    profileId, now, zone, inventory: docs.inventory ?? EMPTY_INVENTORY, intentional, inFlightInstanceIds: [...retained(previous, now), ...keep], event: questEventAt(now),
  }, CLAIM).state;
}

/** The receipt the economy opening writes (#1347 plan T5, #1531): the client paid the quest before the switch; no ledger row. */
export const OPENING_RECEIPT = 'opening';

/**
 * The quest instances and daily bonuses the stored save shows as claimed: every one with a receipt in the quest state of its `stats:<id>`
 * document, in any period that state holds. A missing, deleted or unreadable document claims nothing.
 */
export function snapshotClaims(collection: AccountCollection, profileId: string): string[] {
  const body = collection.find(d => d.key === `stats:${profileId}`)?.body ?? null;
  const s = body === null ? null : parseQuestState(decodeStats(JSON.stringify(body)).quests);
  if (!s) return [];
  // The day's bonus (#3256) is claimed on the list itself: its receipt `quest:<id>` names the id.
  return periodsOf(s).flatMap(p => [...p.quests.filter(q => q.receipt).map(q => q.id), ...(p.bonus ? [p.bonus.slice(questReceipt('').length)] : [])]);
}

/**
 * The opening's close of the quests the snapshot already paid (#1531, #1539): the profile's state activated at the opening's
 * server time `at` (assigned from `docs` when the server holds none yet), in which every instance without a receipt that
 * `claimed` names gets the receipt `opening`, whatever its server progress: the client paid it, and the server's progress can
 * lag (held seats, unverified matches, play the server never saw). Its claim then answers `claimed` and books nothing
 * (`decideQuestClaim`), and a settlement no longer counts it. A finished quest the snapshot shows as unclaimed stays claimable.
 * `closed` counts the instances it closed; with none, `state` is `previous` unchanged.
 */
export function closeAtOpening(previous: QuestState | null, profileId: string, docs: QuestDocs, claimed: readonly string[], at: number): { state: QuestState | null; closed: number } {
  const next = claimed.length ? activate(previous, profileId, docs, at, false) : null;
  let closed = 0;
  for (const q of next ? periodsOf(next).flatMap(p => p.quests) : []) {
    if (q.receipt || !claimed.includes(q.id)) continue;
    q.receipt = OPENING_RECEIPT;
    closed++;
  }
  for (const p of next ? periodsOf(next) : []) {
    const bonus = dailyBonus(p);
    if (!bonus || bonus.receipt || !claimed.includes(bonus.id)) continue;
    p.bonus = OPENING_RECEIPT;
    closed++;
  }
  return closed ? { state: next, closed } : { state: previous, closed };
}

/**
 * The client's quest result of a verified ending: a finished log (`one-receipt` included) is a normal end; AFK counts for no quest;
 * a give-up (#2410) and an online departure (#2411) count their points (the running set read as 0-0 during a set break), sets,
 * touches and smashes, for both seats, and no match played or won. A departure result carries no touches, so they count 0.
 */
export function questResultOf(result: VerifiedResult): QuestMatchResult {
  const endKind = result.ending === 'afk' ? 'afk' : result.ending === 'departure' || result.ending === 'giveup' ? 'giveup' : 'normal';
  const setScores = result.setScores.map(s => [s[0], s[1]] as [number, number]);
  const open: [number, number] = atSetBreak({ score: result.score, setScores }) ? [0, 0] : [result.score[0], result.score[1]];
  return {
    endKind, winner: result.winner, setScores, ...(endKind === 'giveup' ? { open } : {}),
    touches: result.touches ? [result.touches[0], result.touches[1]] : [0, 0], smashes: [result.smashes[0], result.smashes[1]],
  };
}

/**
 * What the verified `result` of ticket `t` credits the profile on seat `side`, settled at server time `at`. The quests it counts
 * towards are those of the period the ticket was issued in (server time), as the client reserves its quests at match start. The
 * declared loadout says what the seat wore; a colour, item or ball counts only when the stored inventory owns it. Null when the
 * profile has no stored zone and no server state yet: there is nothing to assign from.
 */
export function questCreditOf(previous: QuestState | null, t: StoredTicket, side: 0 | 1, result: VerifiedResult, docs: QuestDocs, at: number): QuestCredit | null {
  const profileId = side === 0 ? t.profileId : t.opponentProfileId;
  const declared = side === 0 ? t.declared : t.opponentDeclared;
  if (profileId === null || !declared) return null;
  const started = activate(previous, profileId, docs, t.issuedAt, false);
  if (!started) return null;
  const startDay = calendarAt(t.issuedAt, started.zone);
  const instanceIds = periodsOf(started).filter(p => p.key === (p.kind === 'daily' ? startDay.day : startDay.week)).flatMap(p => p.quests.map(q => q.id));
  const state = activate(started, profileId, docs, Math.max(at, t.issuedAt), false, instanceIds)!;
  const inv = docs.inventory, { loadout } = declared;
  const own = seatView(result, t.rules, side);
  const capture: QuestMatchCapture = {
    matchId: t.id, profileId, side: own.side,
    rules: { mode: t.rules.mode, custom: { ...t.rules.custom }, turbo: t.rules.turbo, setsMode: t.rules.setsMode, ...(t.rules.run && { run: t.rules.run }) },
    loadout: {
      color: inv.colors.includes(loadout.color) ? loadout.color : '',
      items: [loadout.skin, ...loadout.parts].filter(id => inv.items.includes(id)),
      ball: inv.balls.includes(loadout.ball) ? loadout.ball : '',
    },
    ...(t.rules.mode === 'bot' ? { botLevel: t.rules.level } : {}),
    // The event the server admitted the ticket to at issue (#1586); a ticket without one counts for no event quest.
    ...(t.event ? { event: { weekId: t.event.weekId, eventId: t.event.eventId } } : {}),
    sequence: state.settlementSequence + 1, instanceIds,
  };
  return { state: settleQuestMatch(state, capture, questResultOf(own.result), CLAIM).state };
}

/**
 * The server's visit event at server time `at`: an intentional activation of the profile, the only thing that counts a day for
 * the W01 quest. Null when the profile has no stored zone and no server state yet.
 */
export function questVisitOf(previous: QuestState | null, profileId: string, docs: QuestDocs, at: number): QuestCredit | null {
  const state = activate(previous, profileId, docs, at, true);
  return state ? { state } : null;
}

/** What a claim decision reads, all under the profile's locks. */
export interface QuestClaimState {
  /** The claim booked under the request id, if any; `taken` when another command (a purchase, an achievement) booked it. */
  prior: QuestClaim | 'taken' | null;
  holdsProfile: boolean;
  /** The profile's server quest state; null before its first assignment. */
  state: QuestState | null;
  /** Whether the ledger booked the quest's receipt before (under any request id, or at a settlement before #1408). */
  booked: boolean;
}

/**
 * The decision, in this order: a repeat of a booked request id answers the booking (or `request-reused` for another profile or
 * quest, or a request id another command booked); then the profile; the quest, which must be one of the current daily or weekly
 * period, or today's bonus for all daily quests (#3256), at server time `at` in the state's pinned zone (a quest of a past period
 * is lost at its reset, #1408 AC-4; an event quest at its event's end, #1586); a quest
 * claimed before; a quest the server's state does not show at its target. `state` is the state with the quest's receipt set.
 * Shared by both stores so they cannot disagree.
 */
export function decideQuestClaim(input: QuestClaimInput, s: QuestClaimState): { result: QuestClaimResult; state?: QuestState } {
  const { prior } = s;
  if (prior === 'taken') return { result: { kind: 'request-reused' } };
  if (prior) return { result: prior.profileId === input.profileId && prior.questId === input.questId ? { kind: 'ok', claim: prior } : { kind: 'request-reused' } };
  if (!s.holdsProfile) return { result: { kind: 'unknown-profile' } };
  if (!s.state) return { result: { kind: 'unknown-quest' } };
  const day = calendarAt(input.at, s.state.zone);
  const current = [...(s.state.daily.key === day.day ? s.state.daily.quests : []), ...(s.state.weekly.key === day.week ? s.state.weekly.quests : [])];
  const bonus = s.state.daily.key === day.day ? dailyBonus(s.state.daily) : null;
  const q = bonus?.id === input.questId
    ? { ...bonus, finished: bonus.claimable }
    : current.filter(x => x.id === input.questId && !questEnded(x, input.at)).map(x => ({ id: x.id, receipt: x.receipt, finished: questClaimable(x, input.at) }))[0];
  // A W15 quest ends with its event (#1586), before its period may: like a quest of a past period, it is not one to claim.
  if (!q) return { result: { kind: 'unknown-quest' } };
  if (s.booked || q.receipt) return { result: { kind: 'claimed' } };
  if (!q.finished) return { result: { kind: 'unfinished' } };
  const paid = claimQuest(s.state, q.id, input.at);
  return { result: { kind: 'ok', claim: { requestId: input.requestId, profileId: input.profileId, questId: q.id, gold: paid.gold, bookedAt: input.at } }, state: paid.state };
}

/** The ledger entry of a quest claim: the quest's gold, no XP, under the server's economy version. */
export const questClaimEntry = (accountId: string, c: QuestClaim, economyVersion: number): LedgerEntry =>
  ({ ticketId: questReceipt(c.questId), requestId: c.requestId, accountId, profileId: c.profileId, source: 'quest', gold: c.gold, xp: 0, economyVersion, bookedAt: c.bookedAt });

/** The claim a `quest` entry booked; null for an entry without a request id (a settlement's booking before #1408). */
export function questClaimOf(e: Pick<LedgerEntry, 'ticketId' | 'requestId' | 'profileId' | 'gold' | 'bookedAt'>): QuestClaim | null {
  const questId = e.ticketId?.startsWith('quest:') ? e.ticketId.slice('quest:'.length) : null;
  return questId && e.requestId ? { requestId: e.requestId, profileId: e.profileId, questId, gold: e.gold, bookedAt: e.bookedAt } : null;
}

/** A quest claim (#1408 AC-5): the profile, the quest's instance id, the client's request id and the server time of the claim. */
export interface QuestClaimInput { profileId: string; questId: string; requestId: string; at: number }
export interface QuestClaim { requestId: string; profileId: string; questId: string; gold: number; bookedAt: number }
export type QuestClaimResult =
  | { kind: 'ok'; claim: QuestClaim }
  | { kind: 'unknown-profile' | 'unknown-quest' | 'unfinished' | 'claimed' | 'request-reused' };

export interface QuestStore {
  /** The server quest state of (account, profile); null before its first assignment. */
  state(accountId: string, profileId: string): Promise<QuestState | null>;
  /** The server quest states of all profiles of these accounts, in one read (#3211). */
  statesOf(accountIds: readonly string[]): Promise<{ accountId: string; state: QuestState }[]>;
  /**
   * The visit event (`questVisitOf`) of a profile of the requesting account at server time `at`, in its own account transaction;
   * `unknown-profile` when `profileId` is no live profile of the account's stored collection.
   */
  visit(proof: AccountProof, device: string, profileId: string, at: number): Promise<'ok' | 'unknown-profile'>;
  /** Books a finished quest once per (account, request id) and once per receipt; every refusal books nothing. */
  claim(proof: AccountProof, device: string, input: QuestClaimInput): Promise<QuestClaimResult>;
}

/**
 * Credits a ticket's seats inside the store's write (the ticket's settlement); a fault is reported, never thrown (shadow). A seat
 * whose match gold `held` holds (`seatHeld`, #1479) is not credited: no quest progress, so nothing it could claim.
 */
export interface QuestCreditor { credit(t: StoredTicket, result: VerifiedResult, at: number, held?: HeldSeats | null): void }

/**
 * In-memory twin of the Postgres quest store; `credit` runs in the memory match store's settling write, after the ledger's `book`.
 * A claim is one synchronous step over the ledger (`post`), so two claims cannot interleave.
 */
export function memoryQuestStore(
  ledger: { post: LedgerPost }, collectionOf: (accountId: string) => AccountCollection | undefined, economyVersion: number,
  guard: MemoryAccountGuard,
  onError: (error: unknown) => void = e => console.error(`ledger booking failed: ${e instanceof Error ? e.name : 'unknown'}`),
): QuestStore & QuestCreditor & {
  deleteAllForAccount(accountId: string): Promise<void>;
  /** The opening's close (`closeAtOpening`) of the profile's server state at `at`; the opening's write, so it waits for nothing. */
  closeAtOpening(accountId: string, profileId: string, claimed: readonly string[], at: number): number;
} {
  const states = new Map<string, QuestState>();
  const key = (a: string, p: string): string => `${a}\u0000${p}`;
  const copy = (s: QuestState): QuestState => JSON.parse(JSON.stringify(s)) as QuestState;
  const apply = (accountId: string, profileId: string, credit: QuestCredit | null): void => {
    if (credit) states.set(key(accountId, profileId), copy(credit.state));
  };
  return {
    credit(t, result, at, held = null) {
      try {
        // Computed for every seat before anything is written, so a fault leaves no half credit.
        const seats = ([[t.accountId, t.profileId, 0], [t.opponentAccountId, t.opponentProfileId, 1]] as const)
          .filter((s): s is readonly [string, string, 0 | 1] => s[0] !== null && s[1] !== null && !seatHeld(held, s[2]));
        const credits = seats.map(([a, p, side]) => [a, p, questCreditOf(states.get(key(a, p)) ?? null, t, side, result, questDocsOf(collectionOf(a), p), at)] as const);
        for (const [a, p, c] of credits) apply(a, p, c);
      } catch (e) { onError(e); }
    },
    async statesOf(accountIds) {
      const wanted = new Set(accountIds);
      return [...states].map(([k, s]) => ({ accountId: k.slice(0, k.indexOf('\u0000')), state: copy(s) })).filter(r => wanted.has(r.accountId));
    },
    async state(accountId, profileId) { const s = states.get(key(accountId, profileId)); return s ? copy(s) : null; },
    async visit(proof, device, profileId, at) {
      return guard(proof, device, () => {
        const collection = collectionOf(proof.accountId);
        if (!holdsProfile(collection, profileId)) return 'unknown-profile';
        apply(proof.accountId, profileId, questVisitOf(states.get(key(proof.accountId, profileId)) ?? null, profileId, questDocsOf(collection, profileId), at));
        return 'ok';
      });
    },
    async claim(proof, device, input) {
      return guard(proof, device, () => {
        const me = proof.accountId, receipt = questReceipt(input.questId), k = key(me, input.profileId);
        const holds = holdsProfile(collectionOf(me), input.profileId);
        return ledger.post(me, input.profileId, (entries, balance) => {
          const priorEntry = entries.find(e => e.requestId === input.requestId) ?? null;
          const { result, state } = decideQuestClaim(input, {
            prior: priorUnder(priorEntry, 'quest', questClaimOf),
            holdsProfile: holds, state: states.get(k) ?? null,
            booked: entries.some(e => e.source === 'quest' && e.profileId === input.profileId && e.ticketId === receipt),
          });
          if (result.kind !== 'ok' || priorEntry || !state) return { result };
          states.set(k, copy(state));
          return postEntries(result, entries, balance, [questClaimEntry(me, result.claim, economyVersion)]);
        });
      });
    },
    closeAtOpening(accountId, profileId, claimed, at) {
      const { state, closed } = closeAtOpening(states.get(key(accountId, profileId)) ?? null, profileId, questDocsOf(collectionOf(accountId), profileId), claimed, at);
      if (closed) states.set(key(accountId, profileId), state!);
      return closed;
    },
    async deleteAllForAccount(accountId) { for (const k of states.keys()) if (k.startsWith(`${accountId}\u0000`)) states.delete(k); },
  };
}
