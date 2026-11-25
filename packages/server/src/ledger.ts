import type { VerifiedResult } from '@wobble/shared';
import { ECONOMY_VERSION, newProfileStats, settleVerified } from '@wobble/shared/match';
import type { HeldSeats } from './ending-counts';
import type { StoredTicket } from './match-store';

/**
 * The shadow economy ledger (#1341 slice 1, #1343): every ticket the server settles as verified books its awards per
 * (account, profile), append-only, with the client's own settlement rules. Shadow: it books, nothing serves it, the client
 * stays authoritative until the cutover (slice 5) takes the client's balances as opening balances.
 */

/**
 * Why an entry was booked: the base award of the ticket's ending, the reward-streak extra, the gold of the levels reached,
 * a shop purchase (#1344, negative gold), a completed quest (#1345; its `ticketId` is the quest receipt `quest:<instance id>`,
 * so the unique key pays it once), a claimed achievement tier (#1409; receipt `achievement:<id>:<tier>`) or a held ticket
 * (#1445: the gold and XP the seat would have been paid, never paid) or a tournament podium (#1346; receipt `tournament:<final ticket id>`). The full reserved list: every migration that
 * recreates `ledger_entries_source_check` (029 on) writes exactly these, so the migrations give the same check in any order.
 */
export const LEDGER_SOURCES = ['match', 'afk', 'departure', 'streak', 'level', 'purchase', 'quest', 'achievement', 'tournament', 'held'] as const;
export type LedgerSource = typeof LEDGER_SOURCES[number];

export interface LedgerEntry {
  /** The settled ticket, or the receipt of a quest or achievement claim; null for a purchase. */
  ticketId: string | null;
  /** The request id of a purchase or claim (unique per account) and the item a purchase bought; absent on ticket entries. */
  requestId?: string;
  itemId?: string;
  accountId: string;
  profileId: string;
  source: LedgerSource;
  gold: number;
  xp: number;
  /** The `ECONOMY_VERSION` the ticket pinned and the entry was computed under. */
  economyVersion: number;
  bookedAt: number;
}

/** The economy fields of one profile that a settlement reads and writes (`settleGame`), derived from its entries. */
export interface LedgerBalance { gold: number; xp: number; goldEarned: number; rewardStreak: number; rewardLevel: number }

export interface LedgerStore {
  /** The derived balance of (account, profile); null before its first booking. */
  balance(accountId: string, profileId: string): Promise<LedgerBalance | null>;
  /** The account's entries in booking order. */
  entries(accountId: string): Promise<LedgerEntry[]>;
  /** One profile's live view, from its rows alone in one read (#1346): sums, bought items in booking order, row count. */
  profileEconomy(accountId: string, profileId: string): Promise<ProfileEconomy>;
  /** Called inside the account-deletion purge: the account's entries and balances. */
  deleteAllForAccount(accountId: string): Promise<void>;
}

export interface ProfileEconomy { gold: number; xp: number; owned: string[]; revision: number }

/**
 * The live view of one profile from rows in booking order: the memory store's read, and the model the SQL read follows. A
 * `held` row (#1445) records gold that was never paid, so it counts nowhere: not in the sums, not in the revision.
 */
export function profileEconomyOf(entries: readonly LedgerEntry[], profileId: string): ProfileEconomy {
  let gold = 0, xp = 0, revision = 0;
  const owned: string[] = [];
  for (const e of entries) {
    if (e.profileId !== profileId || e.source === 'held') continue;
    gold += e.gold; xp += e.xp; revision++;
    if (e.source === 'purchase' && e.itemId !== undefined && !owned.includes(e.itemId)) owned.push(e.itemId);
  }
  return { gold, xp, owned, revision };
}

/** One profile's share of a settled ticket: its new entries and the balance they leave (null: a held ticket leaves it as it is). */
export interface SideBooking { accountId: string; profileId: string; entries: LedgerEntry[]; balance: LedgerBalance | null }

export const EMPTY_BALANCE: LedgerBalance = { gold: 0, xp: 0, goldEarned: 0, rewardStreak: 0, rewardLevel: 1 };

/** The economy version a canonical version string (`sim-N.economy-M`) pins; null when it names none. */
export function economyOf(version: string): number | null {
  const m = /(?:^|\.)economy-(\d+)$/.exec(version);
  return m ? Number(m[1]) : null;
}

/**
 * Whether seat `side` of a ticket settled under `held` (`heldSeats` in ending-counts.ts, #1480) has its match gold held (#1445):
 * the one rule the ledger booking and the quest credit (#1479) share, so a seat whose gold is held makes no quest progress
 * either, and a seat the counters do not blame is booked and credited as usual.
 */
export const seatHeld = (held: HeldSeats | null, side: 0 | 1): boolean => held?.[side] ?? false;

/**
 * What a ticket settled with `result` books, per seat that holds an (account, profile): the shared settlement
 * (`settleVerified`, the client's rules) run on the seat's current balance, split into the base award of the ending, the
 * streak extra and the level gold. `idle`: the local two-player rule from the re-simulation (null for online tickets and
 * whenever the caller did not re-simulate). Nothing for a ticket of another economy version: this server has only its own rules.
 * `held`: the seats the suspicious-pair rule holds (#1445, decision on #1480; `heldSeats` in ending-counts.ts), null for none:
 * a held seat books one `held` row with the gold and XP it would have been paid, and its balance (streak and level included)
 * stays as it is. The held row is never paid, not even when the pair's flag clears later. The other seat books as usual.
 */
export function bookingsOf(t: StoredTicket, result: VerifiedResult, balanceOf: (accountId: string, profileId: string) => LedgerBalance | null, at: number, idle: readonly [boolean, boolean] | null = null, held: HeldSeats | null = null): SideBooking[] {
  const economyVersion = economyOf(t.version);
  if (economyVersion !== ECONOMY_VERSION) return [];
  const seats = [[t.accountId, t.profileId], [t.opponentAccountId, t.opponentProfileId]] as const, out: SideBooking[] = [];
  for (const side of [0, 1] as const) {
    const [accountId, profileId] = seats[side];
    if (accountId === null || profileId === null) continue;
    const before = balanceOf(accountId, profileId) ?? EMPTY_BALANCE;
    const st = { ...newProfileStats(), gold: before.gold, xp: before.xp, goldEarned: before.goldEarned, rewardStreak: before.rewardStreak, rewardLevel: before.rewardLevel };
    // The hour feeds only a secret counter, the inventory only milestone items: neither is booked (gold and XP only).
    const s = settleVerified(st, result, t.rules, side, { hour: 12, inventory: [], ...(idle ? { idle } : {}) });
    if (!s?.award) continue;
    const view = s.view, extraGold = view?.streakExtraGold ?? 0, extraXp = view?.streakExtraXp ?? 0, levelGold = view?.levelGold ?? 0;
    const entry = (source: LedgerSource, gold: number, xp: number): LedgerEntry => ({ ticketId: t.id, accountId, profileId, source, gold, xp, economyVersion, bookedAt: at });
    if (seatHeld(held, side)) { out.push({ accountId, profileId, entries: [entry('held', s.award.gold + levelGold, s.award.xp)], balance: null }); continue; }
    const entries = [entry(result.ending === 'afk' || result.ending === 'departure' ? result.ending : 'match', s.award.gold - extraGold, s.award.xp - extraXp)];
    if (extraGold || extraXp) entries.push(entry('streak', extraGold, extraXp));
    if (levelGold) entries.push(entry('level', levelGold, 0));
    out.push({ accountId, profileId, entries, balance: { gold: st.gold, xp: st.xp, goldEarned: st.goldEarned ?? 0, rewardStreak: st.rewardStreak ?? 0, rewardLevel: st.rewardLevel ?? 1 } });
  }
  return out;
}

/** Books a settled ticket inside the store's write (the ticket's transaction); a fault is reported, never thrown (shadow). */
export interface LedgerBooker { book(t: StoredTicket, result: VerifiedResult, at: number, idle: readonly [boolean, boolean] | null, held?: HeldSeats | null): void }

const key = (accountId: string, profileId: string): string => `${accountId}\u0000${profileId}`;

/** Books a completed quest's gold once per receipt (#1345); false when the receipt was booked before. */
export interface QuestBooker { bookQuest(accountId: string, profileId: string, receipt: string, gold: number, at: number): boolean }

/**
 * Memory only: one synchronous step over an (account, profile): `run` reads the account's entries and the profile's balance and
 * returns what to append and the new balance (nothing to write: leave both out). The memory shop's transaction (#1344).
 */
export type LedgerPost = <T>(accountId: string, profileId: string, run: (entries: readonly LedgerEntry[], balance: LedgerBalance | null) => { result: T; entries?: LedgerEntry[]; balance?: LedgerBalance }) => T;

/** In-memory twin of `pgLedgerStore`; `book` is the memory match store's write, `bookQuest` the memory quest store's, `post` the memory shop's. */
export function memoryLedgerStore(onError: (error: unknown) => void = e => console.error(`ledger booking failed: ${e instanceof Error ? e.name : 'unknown'}`)): LedgerStore & LedgerBooker & QuestBooker & { post: LedgerPost } {
  const balances = new Map<string, LedgerBalance>(), entries: LedgerEntry[] = [];
  return {
    book(t, result, at, idle, held = null) {
      try {
        // Computed in full before anything is written, so a fault leaves no half booking.
        const booked = bookingsOf(t, result, (a, p) => balances.get(key(a, p)) ?? null, at, idle, held)
          .filter(b => !entries.some(e => e.ticketId === t.id && e.accountId === b.accountId && e.profileId === b.profileId));
        for (const b of booked) { entries.push(...b.entries.map(e => ({ ...e }))); if (b.balance) balances.set(key(b.accountId, b.profileId), { ...b.balance }); }
      } catch (e) { onError(e); }
    },
    bookQuest(accountId, profileId, receipt, gold, at) {
      if (entries.some(e => e.ticketId === receipt && e.accountId === accountId && e.profileId === profileId && e.source === 'quest')) return false;
      entries.push({ ticketId: receipt, accountId, profileId, source: 'quest', gold, xp: 0, economyVersion: ECONOMY_VERSION, bookedAt: at });
      const b = balances.get(key(accountId, profileId)) ?? EMPTY_BALANCE;
      balances.set(key(accountId, profileId), { ...b, gold: b.gold + gold, goldEarned: b.goldEarned + Math.max(0, gold) });
      return true;
    },
    post(accountId, profileId, run) {
      const out = run(entries.filter(e => e.accountId === accountId).map(e => ({ ...e })), balances.has(key(accountId, profileId)) ? { ...balances.get(key(accountId, profileId))! } : null);
      if (out.entries) entries.push(...out.entries.map(e => ({ ...e })));
      if (out.balance) balances.set(key(accountId, profileId), { ...out.balance });
      return out.result;
    },
    async balance(accountId, profileId) { const b = balances.get(key(accountId, profileId)); return b ? { ...b } : null; },
    async entries(accountId) { return entries.filter(e => e.accountId === accountId).map(e => ({ ...e })); },
    async profileEconomy(accountId, profileId) { return profileEconomyOf(entries.filter(e => e.accountId === accountId), profileId); },
    async deleteAllForAccount(accountId) {
      for (let i = entries.length - 1; i >= 0; i--) if (entries[i]!.accountId === accountId) entries.splice(i, 1);
      for (const k of balances.keys()) if (k.startsWith(`${accountId}\u0000`)) balances.delete(k);
    },
  };
}
