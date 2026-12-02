import { randomInt } from 'node:crypto';
import { REFERRAL_CODE_ALPHABET, REFERRAL_CODE_LENGTH, type AccountCollection, type BoardEntry } from '@wobble/shared';
import { ECONOMY_VERSION } from '@wobble/shared/match';
import { DEFAULT_REFERRAL_CONFIG, type ReferralConfig } from './config';
import { EMPTY_BALANCE, UNPAID_SOURCES, type LedgerEntry, type LedgerPost } from './ledger';

/**
 * Invite friends (#1703). An account's invite code is minted on its first read. A guest device keeps the first unexpired code
 * it is sent (`setPending`); the one step that links a device to an account (`bind`, inside the account save's transaction)
 * turns that code into a referral when the account is new, and clears the device's code either way. After an invitee's
 * settlement has committed, `payoutIfDue` books `gold` to both sides once the invitee has `games` distinct `match` tickets
 * booked since the binding: a step of its own, never inside the settlement (the inviter holds no seat of the ticket).
 */
export interface ReferralStore {
  /** The account's invite code; minted on the first call, never changed or reused. */
  code(accountId: string): Promise<string>;
  /** The account that owns `code`; null for an unknown code. */
  ownerOf(code: string): Promise<string | null>;
  /**
   * The invite question of `code` (#1806): the owner's board-entry name (null without one) and the reward gold; null for an
   * unknown code. With the asking device: `not-a-guest` when it is linked, `kept` when it holds an unexpired code at `at` (the
   * `setPending` rule), so the question is not asked where accepting would bind nothing. An unknown device reads as none.
   */
  invitation(code: string, deviceId: string | null, at: number): Promise<Invitation | null>;
  /** Keeps `code` on a guest device unless it holds an unexpired one already (first code wins, server clock). */
  setPending(deviceId: string, code: string, at: number): Promise<PendingResult>;
  /** Books a due, unpaid referral only while the economy is live (switch and open epoch); true when this call booked it. */
  payoutIfDue(inviteeAccountId: string, at: number): Promise<boolean>;
  /** The inviter's referrals, oldest first. */
  list(inviterAccountId: string): Promise<ReferralView[]>;
  /** Marks every paid, unseen referral of the inviter as seen. */
  markSeen(inviterAccountId: string, at: number): Promise<void>;
}

/** What the invite question shows, or why the asking device is not asked. */
export type Invitation = { name: string | null; gold: number } | 'not-a-guest' | 'kept';

/** `stored`: the device now holds the code; `kept`: it holds another unexpired one; `not-a-guest`: it is linked to an account. */
export type PendingResult = 'stored' | 'kept' | 'not-a-guest' | 'unknown-code' | 'unknown-device';

/** One referral as the inviter sees it; `name` is the invitee's board-entry name, null when there is none or it was deleted. */
export interface ReferralView { name: string | null; invitedAt: number; games: number; needed: number; paid: boolean; seen: boolean }

/** A stored referral: `inviteeAccountId` is null once the invitee's account was deleted. */
export interface ReferralRecord { id: string; inviterAccountId: string; inviteeAccountId: string | null; boundAt: number; paidAt: number | null; seenAt: number | null }

/** Codes: 8 characters from an alphabet without 0/O/1/I (the wire check `isReferralCode` reads the same constants). */
export const REFERRAL_ALPHABET = REFERRAL_CODE_ALPHABET;
export const newReferralCode = (): string => Array.from({ length: REFERRAL_CODE_LENGTH }, () => REFERRAL_ALPHABET[randomInt(REFERRAL_ALPHABET.length)]).join('');
export const referralReceipt = (id: string): string => `referral:${id}`;
export const referralRequest = (id: string): string => `referral/${id}`;

/** The memory referral book's options: reward config, economy switch and code source (tests). */
export interface ReferralDeps {
  config?: ReferralConfig;
  newCode?: () => string;
  /** The economy switch from MatchConfig; payout also requires an open epoch. Defaults to off. */
  economyLive?: boolean;
}

/** What the memory referral book reads and writes of the memory stores beside it; every call is synchronous. */
export interface ReferralWiring {
  /** Whether the device exists and is linked to an account. */
  deviceState(deviceId: string): 'unknown' | 'guest' | 'linked';
  /** The account's ledger entries in booking order. */
  entriesOf(accountId: string): readonly LedgerEntry[];
  /** The ledger's synchronous step over one (account, profile). */
  post: LedgerPost;
  /** The ledger has an open economy epoch. */
  epochOpen(): boolean;
  collectionOf(accountId: string): AccountCollection | undefined;
  boardEntryOf(accountId: string): BoardEntry | null;
  /** The deletion fence (#1665): the account's deletion is pending. The invitation reads it, and the payout refuses on it. */
  fenced(accountId: string): boolean;
}

/** Memory only: the steps the memory doc store runs inside its own synchronous writes. */
export interface MemoryReferralBook extends ReferralStore {
  /** The device's pending code, if any. */
  pending(deviceId: string): { code: string; at: number } | null;
  /**
   * Inside the linking step, before the device joins: binds the device's unexpired code when the account is new (`firstLink`:
   * no device of the account was linked before; no paid ledger row; no referral as invitee) and the code is not its own.
   * The device's code is cleared either way.
   */
  bind(deviceId: string, accountId: string, at: number, firstLink: boolean): void;
  /** The synchronous body of `payoutIfDue`, run right after a ledger booking. */
  payoutNow(inviteeAccountId: string, at: number): boolean;
  /** The device left the store (expiry or purge): its pending code goes. */
  dropDevice(deviceId: string): void;
  /** Inside the deletion purge: the account's code and its rows as inviter go; its rows as invitee stay, without the account. */
  deleteAllForAccount(accountId: string): Promise<void>;
}

/**
 * The profile that receives the inviter's gold: its most recent paid ledger row's profile, else the first live profile of
 * the account's saved collection, else its board-entry profile; null (the payout waits) with none of these.
 */
export function inviterProfileOf(collection: AccountCollection | undefined, entries: readonly LedgerEntry[], board: BoardEntry | null): string | null {
  const last = [...entries].reverse().find(e => !UNPAID_SOURCES.includes(e.source));
  if (last) return last.profileId;
  const doc = collection?.find(d => d.key.startsWith('profile:') && d.body !== null);
  return doc ? doc.key.slice('profile:'.length) : board?.profileId ?? null;
}

/** The invitee's `match` rows that count: booked at or after the binding, in booking order. */
export const countedMatches = (entries: readonly LedgerEntry[], boundAt: number): LedgerEntry[] =>
  entries.filter(e => e.source === 'match' && e.ticketId !== null && e.bookedAt >= boundAt);
const gamesOf = (rows: readonly LedgerEntry[]): number => new Set(rows.map(e => e.ticketId)).size;

export function memoryReferralBook(wiring: ReferralWiring, deps: ReferralDeps = {}): MemoryReferralBook {
  const config = deps.config ?? DEFAULT_REFERRAL_CONFIG, newCode = deps.newCode ?? newReferralCode, ttlMs = config.ttlDays * 86_400_000;
  const codes = new Map<string, string>(), owners = new Map<string, string>(), retired = new Set<string>();
  const pending = new Map<string, { code: string; at: number }>();
  const records: ReferralRecord[] = [];
  let serial = 0;
  const live = (p: { at: number } | undefined, at: number): boolean => p !== undefined && at < p.at + ttlMs;
  /** Books one side's reward once: the request id makes a repeat a no-op, as the unique `(account_id, request_id)` does. */
  const credit = (r: ReferralRecord, accountId: string, profileId: string, at: number): void => {
    wiring.post(accountId, profileId, (entries, balance) => {
      if (entries.some(e => e.requestId === referralRequest(r.id))) return { result: undefined };
      const b = balance ?? EMPTY_BALANCE, gold = config.gold;
      const entry: LedgerEntry = { ticketId: referralReceipt(r.id), requestId: referralRequest(r.id), accountId, profileId, source: 'referral', gold, xp: 0, economyVersion: ECONOMY_VERSION, bookedAt: at };
      return { result: undefined, entries: [entry], balance: { ...b, gold: b.gold + gold, goldEarned: b.goldEarned + gold } };
    });
  };
  const payoutNow = (invitee: string, at: number): boolean => {
    if (deps.economyLive !== true || !wiring.epochOpen()) return false;
    const r = records.find(x => x.inviteeAccountId === invitee && x.paidAt === null);
    // PostgreSQL's rule: no payout while either side's deletion is pending (#1665, #1820).
    if (!r || wiring.fenced(r.inviterAccountId) || wiring.fenced(invitee)) return false;
    const counted = countedMatches(wiring.entriesOf(invitee), r.boundAt);
    if (gamesOf(counted) < config.games) return false;
    const inviterProfile = inviterProfileOf(wiring.collectionOf(r.inviterAccountId), wiring.entriesOf(r.inviterAccountId), wiring.boardEntryOf(r.inviterAccountId));
    if (inviterProfile === null) return false;
    credit(r, r.inviterAccountId, inviterProfile, at);
    credit(r, invitee, counted[counted.length - 1]!.profileId, at);
    r.paidAt = at;
    return true;
  };
  return {
    async code(accountId) {
      let code = codes.get(accountId);
      if (code === undefined) {
        do code = newCode(); while (owners.has(code) || retired.has(code));
        codes.set(accountId, code); owners.set(code, accountId);
      }
      return code;
    },
    async ownerOf(code) { return owners.get(code) ?? null; },
    async invitation(code, deviceId, at) {
      const owner = owners.get(code);
      if (owner === undefined) return null;
      if (deviceId !== null) {
        const state = wiring.deviceState(deviceId);
        if (state === 'linked') return 'not-a-guest';
        if (state === 'guest' && live(pending.get(deviceId), at)) return 'kept';
      }
      // The leaderboard's rule: no name for a hidden entry or an account whose deletion is pending.
      const entry = wiring.fenced(owner) ? null : wiring.boardEntryOf(owner);
      return { name: entry && !entry.hidden ? entry.name : null, gold: config.gold };
    },
    async setPending(deviceId, code, at) {
      const state = wiring.deviceState(deviceId);
      if (state === 'unknown') return 'unknown-device';
      if (state === 'linked') return 'not-a-guest';
      if (!owners.has(code)) return 'unknown-code';
      if (live(pending.get(deviceId), at)) return 'kept';
      pending.set(deviceId, { code, at });
      return 'stored';
    },
    async payoutIfDue(invitee, at) { return payoutNow(invitee, at); },
    async list(inviter) {
      return records.filter(r => r.inviterAccountId === inviter).map(r => ({
        name: r.inviteeAccountId === null ? null : wiring.boardEntryOf(r.inviteeAccountId)?.name ?? null,
        invitedAt: r.boundAt,
        games: r.paidAt !== null ? config.games : r.inviteeAccountId === null ? 0 : Math.min(config.games, gamesOf(countedMatches(wiring.entriesOf(r.inviteeAccountId), r.boundAt))),
        needed: config.games, paid: r.paidAt !== null, seen: r.seenAt !== null,
      }));
    },
    async markSeen(inviter, at) { for (const r of records) if (r.inviterAccountId === inviter && r.paidAt !== null && r.seenAt === null) r.seenAt = at; },
    pending: deviceId => { const p = pending.get(deviceId); return p ? { ...p } : null; },
    bind(deviceId, accountId, at, firstLink) {
      const p = pending.get(deviceId);
      pending.delete(deviceId);
      if (!p || !live(p, at) || !firstLink) return;
      const owner = owners.get(p.code);
      if (owner === undefined || owner === accountId) return;
      if (records.some(r => r.inviteeAccountId === accountId) || wiring.entriesOf(accountId).some(e => !UNPAID_SOURCES.includes(e.source))) return;
      records.push({ id: `ref-${++serial}`, inviterAccountId: owner, inviteeAccountId: accountId, boundAt: at, paidAt: null, seenAt: null });
    },
    payoutNow,
    dropDevice(deviceId) { pending.delete(deviceId); },
    async deleteAllForAccount(accountId) {
      const code = codes.get(accountId);
      if (code !== undefined) { codes.delete(accountId); owners.delete(code); retired.add(code); }
      for (let i = records.length - 1; i >= 0; i--) {
        const r = records[i]!;
        if (r.inviterAccountId === accountId) records.splice(i, 1);
        else if (r.inviteeAccountId === accountId) r.inviteeAccountId = null;
      }
    },
  };
}
