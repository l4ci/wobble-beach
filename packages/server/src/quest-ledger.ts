import { MATCH_TICKET_TTL_MS, type AccountCollection, type VerifiedResult } from '@wobble/shared';
import {
  activateQuests, calendarAt, decodeProfiles, decodeStats, parseQuestState, questInventory, settleQuestMatch,
  type QuestInventory, type QuestMatchCapture, type QuestMatchResult, type QuestState,
} from '@wobble/shared/match';
import type { HeldSeats } from './ending-counts';
import { seatHeld, type QuestBooker } from './ledger';
import { holdsProfile, type StoredTicket } from './match-store';
import type { AccountProof } from './account-save-store';

/**
 * Server quests (#1341 slice 3, #1345), shadow: per (account, profile) the server assigns the daily and weekly quests from server
 * time and the profile's stored zone, credits them from verified tickets and the server's own visit event, and books the gold of
 * each completed quest once in the ledger. The rules are the client's reducers (`activateQuests`, `settleQuestMatch`); nothing
 * here reads the client clock, a client quest flag or a match's declared loadout as ownership. Nothing reads it yet.
 */

/** What the server takes from a profile's stored documents: the zone its quests run in and the inventory they draw from. */
export interface QuestDocs { zone: string | null; inventory: QuestInventory }

/** A quest the reduction completed: its receipt (`quest:<instance id>`, the ledger key that pays it once) and its gold. */
export interface QuestReceipt { receipt: string; gold: number }
export interface QuestCredit { state: QuestState; receipts: QuestReceipt[] }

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
const receiptsOf = (s: QuestState): Set<string> => new Set(periodsOf(s).flatMap(p => p.quests.flatMap(q => (q.receipt ? [q.receipt] : []))));

/**
 * Instance ids of the periods an open ticket can still count towards at `at`: a ticket lives at most `MATCH_TICKET_TTL_MS`, so a
 * period that ended before `at - TTL` can host none. The client retains a past period while a match it started there is in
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
  return activateQuests(previous ?? undefined, {
    profileId, now, zone, inventory: docs.inventory ?? EMPTY_INVENTORY, intentional, inFlightInstanceIds: [...retained(previous, now), ...keep],
  }).state;
}

function credited(before: QuestState | null, after: QuestState): QuestReceipt[] {
  const had = before ? receiptsOf(before) : new Set<string>();
  return periodsOf(after).flatMap(p => p.quests.flatMap(q => (q.receipt && !had.has(q.receipt) ? [{ receipt: q.receipt, gold: q.gold }] : [])));
}

/** The client's quest result of a verified ending: a finished log (`one-receipt` included) is a normal end; AFK and departure count for no quest. */
export function questResultOf(result: VerifiedResult): QuestMatchResult {
  const endKind = result.ending === 'afk' ? 'afk' : result.ending === 'departure' ? 'abandoned' : 'normal';
  return {
    endKind, winner: result.winner, setScores: result.setScores.map(s => [s[0], s[1]] as [number, number]),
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
  const capture: QuestMatchCapture = {
    matchId: t.id, profileId, side,
    rules: { mode: t.rules.mode, custom: { ...t.rules.custom }, turbo: t.rules.turbo, setsMode: t.rules.setsMode },
    loadout: {
      color: inv.colors.includes(loadout.color) ? loadout.color : '',
      items: [loadout.skin, ...loadout.parts].filter(id => inv.items.includes(id)),
      ball: inv.balls.includes(loadout.ball) ? loadout.ball : '',
    },
    ...(t.rules.mode === 'bot' ? { botLevel: t.rules.level } : {}),
    sequence: state.settlementSequence + 1, instanceIds,
  };
  const settled = settleQuestMatch(state, capture, questResultOf(result)).state;
  return { state: settled, receipts: credited(previous, settled) };
}

/**
 * The server's visit event at server time `at`: an intentional activation of the profile, the only thing that counts a day for
 * the W01 quest. Null when the profile has no stored zone and no server state yet.
 */
export function questVisitOf(previous: QuestState | null, profileId: string, docs: QuestDocs, at: number): QuestCredit | null {
  const state = activate(previous, profileId, docs, at, true);
  return state ? { state, receipts: credited(previous, state) } : null;
}

export interface QuestStore {
  /** The server quest state of (account, profile); null before its first assignment. */
  state(accountId: string, profileId: string): Promise<QuestState | null>;
  /**
   * The visit event (`questVisitOf`) of a profile of the requesting account at server time `at`, in its own account transaction;
   * `unknown-profile` when `profileId` is no live profile of the account's stored collection.
   */
  visit(proof: AccountProof, device: string, profileId: string, at: number): Promise<'ok' | 'unknown-profile'>;
}

/**
 * Credits a ticket's seats inside the store's write (the ticket's settlement); a fault is reported, never thrown (shadow). A seat
 * whose match gold `held` holds (`seatHeld`, #1479) is not credited: no quest progress, no quest gold.
 */
export interface QuestCreditor { credit(t: StoredTicket, result: VerifiedResult, at: number, held?: HeldSeats | null): void }

/** In-memory twin of the Postgres quest store; `credit` runs in the memory match store's settling write, after the ledger's `book`. */
export function memoryQuestStore(
  ledger: QuestBooker, collectionOf: (accountId: string) => AccountCollection | undefined,
  authorize: (proof: AccountProof, device: string) => void = () => {}, wait: () => Promise<void> | undefined = () => undefined,
  onError: (error: unknown) => void = e => console.error(`ledger booking failed: ${e instanceof Error ? e.name : 'unknown'}`),
): QuestStore & QuestCreditor & { deleteAllForAccount(accountId: string): Promise<void> } {
  const states = new Map<string, QuestState>();
  const key = (a: string, p: string): string => `${a}\u0000${p}`;
  const copy = (s: QuestState): QuestState => JSON.parse(JSON.stringify(s)) as QuestState;
  const apply = (accountId: string, profileId: string, credit: QuestCredit | null, at: number): void => {
    if (!credit) return;
    states.set(key(accountId, profileId), copy(credit.state));
    for (const r of credit.receipts) ledger.bookQuest(accountId, profileId, r.receipt, r.gold, at);
  };
  return {
    credit(t, result, at, held = null) {
      try {
        // Computed for every seat before anything is written, so a fault leaves no half credit.
        const seats = ([[t.accountId, t.profileId, 0], [t.opponentAccountId, t.opponentProfileId, 1]] as const)
          .filter((s): s is readonly [string, string, 0 | 1] => s[0] !== null && s[1] !== null && !seatHeld(held, s[2]));
        const credits = seats.map(([a, p, side]) => [a, p, questCreditOf(states.get(key(a, p)) ?? null, t, side, result, questDocsOf(collectionOf(a), p), at)] as const);
        for (const [a, p, c] of credits) apply(a, p, c, at);
      } catch (e) { onError(e); }
    },
    async state(accountId, profileId) { const s = states.get(key(accountId, profileId)); return s ? copy(s) : null; },
    async visit(proof, device, profileId, at) {
      const pending = wait();
      if (pending) await pending;
      authorize(proof, device);
      const collection = collectionOf(proof.accountId);
      if (!holdsProfile(collection, profileId)) return 'unknown-profile';
      apply(proof.accountId, profileId, questVisitOf(states.get(key(proof.accountId, profileId)) ?? null, profileId, questDocsOf(collection, profileId), at), at);
      return 'ok';
    },
    async deleteAllForAccount(accountId) { for (const k of states.keys()) if (k.startsWith(`${accountId}\u0000`)) states.delete(k); },
  };
}
