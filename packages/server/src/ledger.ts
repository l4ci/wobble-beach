import { weekendBonusAt, type AccountCollection, type VerifiedResult } from '@wobble/shared';
import { ECONOMY_VERSION, newProfileStats, settleVerified } from '@wobble/shared/match';
import type { HeldSeats } from './ending-counts';
import type { StoredTicket } from './match-store';
import type { CutoverEpoch, Opening, OpeningValues } from './economy-cutover';
import { issuedBeforeOpening } from './issued-before-opening';

/**
 * The shadow economy ledger (#1341 slice 1, #1343): every ticket the server settles as verified books its awards per
 * (account, profile), append-only, with the client's own settlement rules. Shadow: it books, nothing serves it, the client
 * stays authoritative until the cutover (slice 5) takes the client's balances as opening balances.
 */

/**
 * Why an entry was booked: the base award of the ticket's ending, the reward-streak and weekend extras, the gold of the levels reached,
 * a shop purchase (#1344, negative gold), a claimed quest (#1408; its `ticketId` is the quest receipt `quest:<instance id>`,
 * so the unique key pays it once, and its `requestId` the claim's; entries without one were booked at settlement by #1345), a claimed achievement tier (#1409; receipt `achievement:<id>:<tier>`) or a held ticket
 * (#1445: the gold and XP the seat would have been paid, never paid) or a tournament podium (#1346; receipt `tournament:<final ticket id>`)
 * or a ticket issued before the economy opened and settled after (`preopen`, #1347 T1: what the seat would have been paid; the
 * pre-cutover client already paid it, so it counts nowhere) or an invite reward (`referral`, #1703; receipt `referral:<id>`,
 * request id `referral/<id>`, booked on both accounts) or a career opponent's first-win gold (`career`, #1725; receipt
 * `career:<opponent id>`, so the unique key pays it once per profile; `career.ts`). The current source list is widened by additive
 * migrations of `ledger_entries_source_check` (037 added `preopen`, 042 added `weekend`, 043 `referral`, 045 added `career`, 048 adds `first-win`).
 */
/** `first-win` (#2165): flat profile bonus, constant receipt, also paid by guest/shadow settlement; imported receipts carry zero gold. */
export const LEDGER_SOURCES = ['match', 'afk', 'departure', 'streak', 'weekend', 'level', 'purchase', 'quest', 'achievement', 'tournament', 'held', 'preopen', 'referral', 'career', 'first-win'] as const;
export type LedgerSource = typeof LEDGER_SOURCES[number];
/** The sources whose rows are never paid: they count in no balance, no read and no revision. */
export const UNPAID_SOURCES: readonly LedgerSource[] = ['held', 'preopen'];
/**
 * The sources only the server books (#1703): no client pays them locally, so before the cutover the save never holds them. The
 * reconciliation report leaves them out of the server's change, and a rollback never lists them as late. `career` (#1725): a
 * signed-in client pays no first-win gold of its own; the server books it once the economy is live, also what waited before.
 */
export const SERVER_ONLY_SOURCES: readonly LedgerSource[] = ['referral', 'career'];
/** Imported first-win receipts carry no reward; they are metadata, like unpaid rows, for economy/referral reads. */
export const paidEntry = (e: Pick<LedgerEntry, 'source' | 'gold'>): boolean => !UNPAID_SOURCES.includes(e.source) && !(e.source === 'first-win' && e.gold === 0);
/** `paidEntry` as an SQL condition on a `ledger_entries` row's `source` and `gold` (#2220); the sources are the typed literals above. */
export const paidRowSql = (unpaid: readonly LedgerSource[]): string =>
  `source NOT IN (${unpaid.map(s => `'${s}'`).join(',')}) AND NOT (source='first-win' AND gold=0)`;
/** The one SQL filter of paid rows: every PostgreSQL read of paid rows uses it, so it follows `UNPAID_SOURCES` like the memory store. */
export const PAID_ROW_SQL = paidRowSql(UNPAID_SOURCES);

export interface LedgerEntry {
  /** The settled ticket, or a reward receipt (including the constant first-win receipt); null for a purchase. */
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
  /**
   * One profile's live view in one read (#1346): sums, bought items in booking order, row count. With an open epoch (#1347 T1)
   * it is the profile's opening (none: the fresh economy) plus its rows after the epoch's boundary; without one, all its rows.
   */
  profileEconomy(accountId: string, profileId: string): Promise<ProfileEconomy>;
  /** Whether this profile's one-time first-win bonus was paid locally or by the ledger. */
  firstWinPaid(accountId: string, profileId: string): Promise<boolean>;
  /** Called inside the account-deletion purge: the account's entries and balances. */
  deleteAllForAccount(accountId: string): Promise<void>;
}

export interface ProfileEconomy { gold: number; xp: number; owned: string[]; revision: number }

/**
 * The live view of one profile from rows in booking order: the memory store's read, and the model the SQL read follows. A
 * `held` row (#1445) records gold that was never paid, and a `preopen` row (#1347 T1) gold the client paid before the opening,
 * so neither counts: not in the sums, not in the revision. `opening`: the profile's opening when the rows are those after an
 * open epoch's boundary (`onOpening`).
 */
export function profileEconomyOf(entries: readonly LedgerEntry[], profileId: string, opening: OpeningView | null = null): ProfileEconomy {
  let gold = 0, xp = 0, revision = 0;
  const owned: string[] = [];
  for (const e of entries) {
    if (e.profileId !== profileId || !paidEntry(e)) continue;
    gold += e.gold; xp += e.xp; revision++;
    if (e.source === 'purchase' && e.itemId !== undefined && !owned.includes(e.itemId)) owned.push(e.itemId);
  }
  return onOpening({ gold, xp, owned, revision }, opening);
}

/** What the read takes of an opening. */
export type OpeningView = Pick<Opening, 'gold' | 'xp' | 'owned'>;
/**
 * The read after an opening: its gold, XP and items plus the rows booked after the boundary (`rows`); the revision counts those
 * rows only. Without an opening (a profile first seen after the switch, or no epoch) the rows alone: the fresh economy.
 */
export const onOpening = (rows: ProfileEconomy, opening: OpeningView | null): ProfileEconomy => (opening
  ? { gold: opening.gold + rows.gold, xp: opening.xp + rows.xp, owned: [...new Set([...opening.owned, ...rows.owned])], revision: rows.revision }
  : rows);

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
 * streak and weekend extras, the level gold and the first-win bonus. `idle`: the local two-player rule from the re-simulation (null for online tickets and
 * whenever the caller did not re-simulate). Nothing for a ticket of another economy version: this server has only its own rules.
 * `held`: the seats the suspicious-pair rule holds (#1445, decision on #1480; `heldSeats` in ending-counts.ts), null for none:
 * a held seat books one `held` row with the gold and XP it would have been paid, and its balance (streak and level included)
 * stays as it is. The held row is never paid, not even when the pair's flag clears later. The other seat books as usual.
 * `preopen` (#1347 T1): the ticket was issued before the open epoch's opening. Each seat that is not held books one `preopen`
 * row with what it would have been paid, and its balance stays as it is: the pre-cutover client paid the ticket itself, and
 * the opening took the client's numbers. A held seat books `held` as before. Both unpaid rows include a hypothetical
 * first-win bonus but never consume its receipt. `firstWinPaid` reads trusted receipts under the caller's existing locks.
 */
export function bookingsOf(t: StoredTicket, result: VerifiedResult, balanceOf: (accountId: string, profileId: string) => LedgerBalance | null, at: number, idle: readonly [boolean, boolean] | null = null, held: HeldSeats | null = null, preopen = false, firstWinPaid: (accountId: string, profileId: string) => boolean = () => false): SideBooking[] {
  const economyVersion = economyOf(t.version);
  if (economyVersion !== ECONOMY_VERSION) return [];
  const seats = [[t.accountId, t.profileId], [t.opponentAccountId, t.opponentProfileId]] as const, out: SideBooking[] = [];
  const bonusAt = t.mode === 'bot' ? Math.min(at, t.expiresAt) : at;
  for (const side of [0, 1] as const) {
    const [accountId, profileId] = seats[side];
    if (accountId === null || profileId === null) continue;
    const before = balanceOf(accountId, profileId) ?? EMPTY_BALANCE;
    const st = { ...newProfileStats(), gold: before.gold, xp: before.xp, goldEarned: before.goldEarned, rewardStreak: before.rewardStreak, rewardLevel: before.rewardLevel };
    // The hour feeds only a secret counter, the inventory only milestone items: neither is booked (gold and XP only).
    // The server's trusted ticket close/booking time decides the bonus, including online grace periods (#1865). A bot ticket books
    // after its expiry only as a late give-up (#2683), whose sender picks the moment: there the expiry decides. No other bonus
    // of a late give-up reads a clock: it is a loss, so it gets no streak extra and no first-win gold.
    const s = settleVerified(st, result, t.rules, side, { hour: 12, inventory: [], firstWinGold: !firstWinPaid(accountId, profileId), weekendFactor: weekendBonusAt(bonusAt).factor, ...(idle ? { idle } : {}) });
    if (!s?.award) continue;
    const view = s.view, extraGold = view?.streakExtraGold ?? 0, extraXp = view?.streakExtraXp ?? 0, levelGold = view?.levelGold ?? 0;
    const weekendGold = view?.weekendExtraGold ?? 0, weekendXp = view?.weekendExtraXp ?? 0, firstWinGold = view?.firstWinGold ?? 0;
    const entry = (source: LedgerSource, gold: number, xp: number): LedgerEntry => ({ ticketId: t.id, accountId, profileId, source, gold, xp, economyVersion, bookedAt: at });
    if (seatHeld(held, side) || preopen) { out.push({ accountId, profileId, entries: [entry(seatHeld(held, side) ? 'held' : 'preopen', s.award.gold + levelGold + firstWinGold, s.award.xp)], balance: null }); continue; }
    const entries = [entry(result.ending === 'afk' || result.ending === 'departure' ? result.ending : 'match', s.award.gold - extraGold - weekendGold, s.award.xp - extraXp - weekendXp)];
    if (extraGold || extraXp) entries.push(entry('streak', extraGold, extraXp));
    if (weekendGold || weekendXp) entries.push(entry('weekend', weekendGold, weekendXp));
    if (levelGold) entries.push(entry('level', levelGold, 0));
    if (firstWinGold) entries.push({ ...entry('first-win', firstWinGold, 0), ticketId: FIRST_WIN_RECEIPT });
    out.push({ accountId, profileId, entries, balance: { gold: st.gold, xp: st.xp, goldEarned: st.goldEarned ?? 0, rewardStreak: st.rewardStreak ?? 0, rewardLevel: st.rewardLevel ?? 1 } });
  }
  return out;
}

/** Books a settled ticket inside the store's write (the ticket's transaction); a fault is reported, never thrown (shadow). */
export interface LedgerBooker {
  /** The open epoch for closing policy; absent when the booker has no cutover. */
  openedAt?(): number | null;
  book(t: StoredTicket, result: VerifiedResult, at: number, idle: readonly [boolean, boolean] | null, held?: HeldSeats | null, preopen?: boolean): void;
}

export const FIRST_WIN_RECEIPT = 'first-win';

/** Zero-value receipt metadata from an authorized local save selection, never an ordinary account write. */
export function firstWinImports(accountId: string, collection: AccountCollection, at: number): LedgerEntry[] {
  const profiles = collection.flatMap(d => {
    const b = d.body;
    return d.key.startsWith('stats:') && typeof b === 'object' && b !== null && 'firstWinGold' in b && b.firstWinGold === true ? [d.key.slice(6)] : [];
  });
  return [...new Set(profiles)].map(profileId => ({ ticketId: FIRST_WIN_RECEIPT, accountId, profileId, source: 'first-win', gold: 0, xp: 0, economyVersion: ECONOMY_VERSION, bookedAt: at }));
}

const key = (accountId: string, profileId: string): string => `${accountId}\u0000${profileId}`;

/**
 * Memory only: one synchronous step over an (account, profile): `run` reads the account's entries and the profile's balance and
 * returns what to append and the new balance (nothing to write: leave both out). The memory shop's transaction (#1344).
 */
export type LedgerPost = <T>(accountId: string, profileId: string, run: (entries: readonly LedgerEntry[], balance: LedgerBalance | null) => { result: T; entries?: LedgerEntry[]; balance?: LedgerBalance }) => T;

/**
 * The one balance step of a posting (#1821, #2094), shared by both stores: what `rows` leave of `balance` (null: none yet, the
 * empty one). A row whose receipt (ticket, account, profile, source) or request id (per account) `booked` or an earlier row already
 * holds goes in nowhere and moves nothing, as PostgreSQL's unique keys under ON CONFLICT DO NOTHING. Every other row goes in
 * (`added`); a paid row's gold counts in `gold`, and only gold earned (a positive amount) in `goldEarned`, so a spend (a purchase)
 * lowers `gold` alone; an unpaid row (`held`, `preopen`) moves nothing. XP, streak and level are never moved by a posted row: the
 * settlement (`bookingsOf`) alone writes them.
 */
export function applyEntries(balance: LedgerBalance | null, booked: readonly LedgerEntry[], rows: readonly LedgerEntry[]): { added: LedgerEntry[]; balance: LedgerBalance } {
  const receipt = (e: LedgerEntry): string => `${e.ticketId}\u0000${e.accountId}\u0000${e.profileId}\u0000${e.source}`;
  const request = (e: LedgerEntry): string | null => (e.requestId === undefined ? null : `${e.accountId}\u0000${e.requestId}`);
  const receipts = new Set(booked.filter(e => e.ticketId !== null).map(receipt)), requests = new Set(booked.map(request));
  const added: LedgerEntry[] = [];
  let b = { ...(balance ?? EMPTY_BALANCE) };
  for (const e of rows) {
    const r = e.ticketId === null ? null : receipt(e), q = request(e);
    if ((r !== null && receipts.has(r)) || (q !== null && requests.has(q))) continue;
    if (r !== null) receipts.add(r);
    if (q !== null) requests.add(q);
    added.push(e);
    if (paidEntry(e)) b = { ...b, gold: b.gold + e.gold, goldEarned: b.goldEarned + Math.max(0, e.gold) };
  }
  return { added, balance: b };
}

/**
 * The one request-id rule (#2094): what an earlier entry under a command's request id (`entry`, any source: the id is unique per
 * account across commands, migration 025) means for a command of `source`. None: null. One of `source` that `read` takes as that
 * command's booking: it. Anything else (another source, or a booking `read` refuses): `taken`, the id was spent elsewhere.
 */
export function priorUnder<T>(entry: LedgerEntry | null, source: LedgerSource, read: (e: LedgerEntry) => T | null): T | 'taken' | null {
  if (!entry) return null;
  return (entry.source === source ? read(entry) : null) ?? 'taken';
}

/**
 * The one posting step of a reward (#1821), memory side: the write a `LedgerPost` step returns for `rows` of its (account, profile),
 * by `applyEntries` over the account's `entries`. When no row goes in, the balance is not written either.
 */
export function postEntries<T>(result: T, entries: readonly LedgerEntry[], balance: LedgerBalance | null, rows: readonly LedgerEntry[]): { result: T; entries?: LedgerEntry[]; balance?: LedgerBalance } {
  const out = applyEntries(balance, entries, rows);
  return out.added.length ? { result, entries: out.added, balance: out.balance } : { result };
}

/**
 * Memory only: the epochs and openings of the cutover (#1347 T1), kept beside the entries they bound, as `economy_epochs` and
 * `economy_openings` sit beside `ledger_entries`. `open` writes epoch 1, the openings and their balance rows in one step (every
 * other balance row goes: a profile without an opening has the fresh economy); the boundary is the last entry's id.
 */
export interface MemoryCutoverBook {
  /** The open epoch; null when none is open. */
  epoch(): CutoverEpoch | null;
  /** The latest epoch, open or closed. */
  last(): CutoverEpoch | null;
  open(at: number, openings: readonly { accountId: string; profileId: string; values: OpeningValues }[]): number;
  /** The profile's opening in the open epoch. */
  opening(accountId: string, profileId: string): Opening | null;
}

/** In-memory twin of `pgLedgerStore`; `book` is the memory match store's write, `post` the memory shop's and the claims'. */
export function memoryLedgerStore(onError: (error: unknown) => void = e => console.error(`ledger booking failed: ${e instanceof Error ? e.name : 'unknown'}`)): LedgerStore & LedgerBooker & { post: LedgerPost; cutover: MemoryCutoverBook; bindFirstWinReceipt(reader: (accountId: string, profileId: string) => boolean): void } {
  // Each entry keeps the id PostgreSQL's bigserial would give it, so an epoch's boundary means the same on both stores.
  const balances = new Map<string, LedgerBalance>(), rows: { id: number; e: LedgerEntry }[] = [];
  const epochs: CutoverEpoch[] = [], openings = new Map<string, Opening>();
  let trustedFirstWin = (_accountId: string, _profileId: string): boolean => false;
  const firstWinPaid = (a: string, p: string): boolean => trustedFirstWin(a, p) || rows.some(r => r.e.accountId === a && r.e.profileId === p && r.e.source === 'first-win');
  let lastId = 0;
  const append = (list: readonly LedgerEntry[]): void => { for (const e of list) rows.push({ id: ++lastId, e: { ...e } }); };
  const all = (): LedgerEntry[] => rows.map(r => r.e);
  const open = (): CutoverEpoch | null => epochs.find(e => e.closedAt === null) ?? null;
  const cutover: MemoryCutoverBook = {
    epoch: () => { const e = open(); return e ? { ...e } : null; },
    last: () => { const e = epochs[epochs.length - 1]; return e ? { ...e } : null; },
    open(at, list) {
      const epoch = epochs.length + 1;
      epochs.push({ epoch, openedAt: at, closedAt: null, boundaryId: lastId });
      balances.clear();
      for (const o of list) {
        openings.set(`${key(o.accountId, o.profileId)}\u0000${epoch}`, { ...o.values, owned: [...o.values.owned], provenance: 'unverified', epoch, openedAt: at });
        balances.set(key(o.accountId, o.profileId), { gold: o.values.gold, xp: o.values.xp, goldEarned: o.values.goldEarned, rewardStreak: o.values.rewardStreak, rewardLevel: o.values.rewardLevel });
      }
      return epoch;
    },
    opening(accountId, profileId) {
      const e = open(), o = e ? openings.get(`${key(accountId, profileId)}\u0000${e.epoch}`) : undefined;
      return o ? { ...o, owned: [...o.owned] } : null;
    },
  };
  return {
    cutover,
    bindFirstWinReceipt(reader) { trustedFirstWin = reader; },
    async firstWinPaid(a, p) { return firstWinPaid(a, p); },
    openedAt: () => open()?.openedAt ?? null,
    book(t, result, at, idle, held = null, preopen = issuedBeforeOpening(t.issuedAt, open()?.openedAt ?? null)) {
      try {
        // Computed in full before anything is written, so a fault leaves no half booking.
        const booked = bookingsOf(t, result, (a, p) => balances.get(key(a, p)) ?? null, at, idle, held, preopen, firstWinPaid)
          .filter(b => !rows.some(r => r.e.ticketId === t.id && r.e.accountId === b.accountId && r.e.profileId === b.profileId));
        for (const b of booked) { append(b.entries); if (b.balance) balances.set(key(b.accountId, b.profileId), { ...b.balance }); }
      } catch (e) { onError(e); }
    },
    post(accountId, profileId, run) {
      const out = run(all().filter(e => e.accountId === accountId).map(e => ({ ...e })), balances.has(key(accountId, profileId)) ? { ...balances.get(key(accountId, profileId))! } : null);
      if (out.entries) append(out.entries);
      if (out.balance) balances.set(key(accountId, profileId), { ...out.balance });
      return out.result;
    },
    async balance(accountId, profileId) { const b = balances.get(key(accountId, profileId)); return b ? { ...b } : null; },
    async entries(accountId) { return all().filter(e => e.accountId === accountId).map(e => ({ ...e })); },
    async profileEconomy(accountId, profileId) {
      const e = open(), after = rows.filter(r => r.e.accountId === accountId && r.id > (e?.boundaryId ?? 0)).map(r => r.e);
      return profileEconomyOf(after, profileId, e ? cutover.opening(accountId, profileId) : null);
    },
    async deleteAllForAccount(accountId) {
      for (let i = rows.length - 1; i >= 0; i--) if (rows[i]!.e.accountId === accountId) rows.splice(i, 1);
      for (const k of balances.keys()) if (k.startsWith(`${accountId}\u0000`)) balances.delete(k);
      // The openings go with the account too (`economy_openings` cascades on PostgreSQL).
      for (const k of openings.keys()) if (k.startsWith(`${accountId}\u0000`)) openings.delete(k);
    },
  };
}
