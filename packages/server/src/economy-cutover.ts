import type { MatchConfig } from './config';
import { decodeStats, type AccountCollection, type GrowthBase } from '@wobble/shared';
import { baselineOf, type AchievementBaseline } from './achievement-progress';
import type { AccountBases } from './account-save-store';
import { fenceCollection, profileIdsOf, viewsOf, type ProfileView } from './economy-fence';
import { describeError } from './error-log';
import { SERVER_ONLY_SOURCES, UNPAID_SOURCES, type LedgerEntry, type MemoryCutoverBook } from './ledger';
import { snapshotClaims } from './quest-ledger';

/**
 * The economy cutover (#1347 plan T1, #1518). When the maintainer sets `ECONOMY_LIVE=1`, the API opens epoch 1 at boot: each live
 * profile of every stored account save opens once with the save's gold, XP, items and reward counters, unchanged and marked
 * `unverified`. The opening resets `ledger_balances` to those values (a profile without one has the fresh economy), records the
 * ledger's highest entry id as the boundary and freezes the profile's achievement baseline. From then on there is one balance:
 * the read is the opening plus the rows after the boundary, except `held` and `preopen`, and the shop and settlement read
 * `ledger_balances`, which the same rows move.
 *
 * Live means an open epoch AND the env set (`economyLive`): the read, the save fence and the 426 of later tasks use that one
 * predicate. A failed opening leaves no epoch, so everything stays closed (fail closed).
 *
 * One epoch now (Q7, maintainer decision on #1347, 2026-11-25: "Per-epoch, built later"): `freezeBaseline` stores the
 * achievement baseline once and it never moves, so a second epoch on it would pay again for tiers claimed between the two.
 * `open` therefore opens no second epoch; the per-epoch baseline is built only if a rollback (T6) really occurs.
 */
export interface CutoverEpoch { epoch: number; openedAt: number; closedAt: number | null; boundaryId: number }
export interface Opening { gold: number; xp: number; owned: string[]; goldEarned: number; rewardStreak: number; rewardLevel: number; provenance: 'unverified'; epoch: number; openedAt: number }
/** What an opening takes from the save. */
export type OpeningValues = Omit<Opening, 'provenance' | 'epoch' | 'openedAt'>;

export interface EconomyCutoverStore {
  /** The open epoch; null when none is open. */
  epoch(): Promise<CutoverEpoch | null>;
  /**
   * Opens epoch 1 at `at` unless an epoch exists (then `opened: 0` with that epoch's number): idempotent across boots and
   * replicas. All or nothing: a fault leaves no epoch, no opening, the balances and baselines as they were.
   */
  open(at: number): Promise<{ epoch: number; opened: number }>;
  /** The profile's opening in the open epoch; null without one (a profile first seen later, or no open epoch). */
  opening(accountId: string, profileId: string): Promise<Opening | null>;
  /**
   * The rollback (#1347 T6, #1532): closes the open epoch at `at` and writes the server's view of every profile into its account
   * save (`fenceCollection`, the live fence's values), one revision bump per save, and records the ledger's highest entry id as
   * each opening's `written_through_id`. Null without an open epoch, so a second boot writes nothing. All or nothing.
   */
  close(at: number): Promise<{ epoch: number; written: number } | null>;
  /** The late rows of the last epoch once it is closed, per profile and label (`lateLabelOf`); empty while it is open. */
  late(): Promise<LateRow[]>;
  /**
   * The late write-back (#1347 Q6): adds the gold and XP of each profile's `late` rows to its save's stats document and moves the
   * opening's `written_through_id` past them, so a second run writes nothing. Run by the operator only (`economy-report
   * --write-late`), never at boot. Refuses while an epoch is open. A profile the save no longer holds is skipped and stays `late`.
   */
  writeLate(at: number): Promise<LateWrite>;
}

/**
 * A late row (#1532): booked after the close for a ticket issued while the epoch was open (`[openedAt, closedAt)`). The client
 * of the rollback keeps sending stored results for 24 h (D6), and the server books them as usual, but the write-back at the
 * close came before them. `late`: not yet in the save; `late-written`: the late write-back added it; `late-unopened`: the profile
 * had no opening (first seen while live), so no `written_through_id` can record a write-back: listed, never written.
 */
export type LateLabel = 'late' | 'late-written' | 'late-unopened';
export interface LateRow { accountId: string; profileId: string; label: LateLabel; count: number; gold: number; xp: number }
export interface LateWrite { written: number; skipped: number; gold: number; xp: number }
/** A ledger row as the late check reads it: its id, its ticket's `issued_at` (null: no match ticket) and its opening. */
export interface LateCandidate { id: number; entry: LedgerEntry; issuedAt: number | null; opened: boolean; writtenThrough: number | null }

/**
 * The label of one row after the closed epoch `e`; null when it is not late. A row of an opening is late when its id is past the
 * opening's `written_through_id` (exact: the close and the write-back take the balance lock, so no booking commits across them),
 * and also when it was booked after `closedAt` (then the write-back covered it: `late-written`).
 */
export function lateLabelOf(c: LateCandidate, e: { openedAt: number; closedAt: number }): LateLabel | null {
  // A server-only row (`referral`, #1703) is no client result sent after the close: never late.
  if (UNPAID_SOURCES.includes(c.entry.source) || SERVER_ONLY_SOURCES.includes(c.entry.source) || c.issuedAt === null || c.issuedAt < e.openedAt || c.issuedAt >= e.closedAt) return null;
  const after = c.entry.bookedAt >= e.closedAt;
  if (!c.opened || c.writtenThrough === null) return after ? (c.opened ? 'late' : 'late-unopened') : null;
  return c.id > c.writtenThrough ? 'late' : after ? 'late-written' : null;
}

/** The late rows of `candidates`, summed per (account, profile, label), in that order; `maxId` is the highest row id of each. */
export function lateRowsOf(candidates: readonly LateCandidate[], e: { openedAt: number; closedAt: number }): (LateRow & { maxId: number })[] {
  const out = new Map<string, LateRow & { maxId: number }>();
  for (const c of candidates) {
    const label = lateLabelOf(c, e);
    if (!label) continue;
    const k = `${c.entry.accountId}\u0000${c.entry.profileId}\u0000${label}`;
    const row = out.get(k) ?? { accountId: c.entry.accountId, profileId: c.entry.profileId, label, count: 0, gold: 0, xp: 0, maxId: 0 };
    row.count++; row.gold += c.entry.gold; row.xp += c.entry.xp; row.maxId = Math.max(row.maxId, c.id);
    out.set(k, row);
  }
  const order = (r: LateRow) => `${r.accountId}\u0000${r.profileId}\u0000${r.label}`;
  return [...out.values()].sort((a, b) => (order(a) < order(b) ? -1 : order(a) > order(b) ? 1 : 0));
}
/** The listing's rows without the internal `maxId`. */
export const lateListing = (rows: readonly (LateRow & { maxId: number })[]): LateRow[] => rows.map(({ maxId: _, ...r }) => r);

/**
 * The stored save with `gold` and `xp` added to the stats document of `profileId`; null when the save holds no live profile
 * document or no stats document for it. Every other document and field stays as stored.
 */
export function addLate(collection: AccountCollection, profileId: string, gold: number, xp: number): AccountCollection | null {
  if (!liveProfiles(collection).includes(profileId)) return null;
  const at = collection.findIndex(d => d.key === `stats:${profileId}` && d.body !== null);
  if (at < 0) return null;
  const d = collection[at]!, body = d.body as Record<string, unknown>;
  const next = [...collection];
  next[at] = { ...d, body: { ...body, gold: Number(body.gold ?? 0) + gold, xp: Number(body.xp ?? 0) + xp } };
  return next;
}

/**
 * The growth bases after a server write (the close or the late write-back): each stats document in `keys` starts a new base at
 * its written values, so the client's next write is judged from what the server wrote, not from before the live period.
 */
export function serverWrittenBases(bases: AccountBases, collection: AccountCollection, keys: readonly string[], at: number): AccountBases {
  const out: AccountBases = { ...bases };
  for (const d of collection) {
    if (!keys.includes(d.key) || d.body === null) continue;
    const st = decodeStats(JSON.stringify(d.body));
    out[d.key] = { at, gold: st.gold, xp: st.xp, earned: st.goldEarned ?? 0 } satisfies GrowthBase;
  }
  return out;
}
/** The `economy-report --late` text: one line per profile and label, then the totals of what is still `late`. */
export function formatLate(rows: readonly LateRow[]): string {
  const due = rows.filter(r => r.label === 'late');
  return [
    ...rows.map(r => [r.accountId, r.profileId, r.label, `count ${r.count}`, `gold ${r.gold}`, `xp ${r.xp}`].join('  ')),
    `economy-report --late: ${due.length} profiles with late rows not yet written back (gold ${due.reduce((n, r) => n + r.gold, 0)}, xp ${due.reduce((n, r) => n + r.xp, 0)}); `
      + `write them back with --write-late. late-unopened rows have no opening and are never written back.`,
  ].join('\n');
}

/** The stats document keys of a collection. */
export const statsKeysOf = (collection: AccountCollection): string[] => collection.flatMap(d => (d.key.startsWith('stats:') && d.body !== null ? [d.key] : []));

/** The save the close writes: the stored save fenced to the server's views; null when it holds no profile. */
export function closedSave(collection: AccountCollection, views: ReadonlyMap<string, ProfileView>): AccountCollection | null {
  return profileIdsOf(collection).length ? fenceCollection(collection, viewsOf(views)) : null;
}

/** The profiles a save holds: every `profile:<id>` document that is not a tombstone (`holdsProfile`). */
export const liveProfiles = (collection: AccountCollection): string[] =>
  collection.flatMap(d => (d.key.startsWith('profile:') && d.body !== null ? [d.key.slice('profile:'.length)] : []));

/**
 * One profile's opening from the stored save, read as the client reads it (`baselineOf`: the stats through the client's codec,
 * the inventory from the profile document). Absent fields read as their documented defaults: gold, XP, `goldEarned` and
 * `rewardStreak` 0, `rewardLevel` 1. The baseline is what `freezeBaseline` stores for the same moment.
 */
export function openingOf(collection: AccountCollection, profileId: string, at: number): { values: OpeningValues; baseline: AchievementBaseline } {
  const baseline = baselineOf(collection, profileId, at), st = baseline.stats;
  return {
    values: { gold: st.gold, xp: st.xp, owned: [...baseline.inventory], goldEarned: st.goldEarned ?? 0, rewardStreak: st.rewardStreak ?? 0, rewardLevel: st.rewardLevel ?? 1 },
    baseline,
  };
}

/**
 * The economy-live rule (#1347 T1, #1822): the switch (`ECONOMY_LIVE=1`) AND an open epoch. The epoch is asked only with the switch
 * on, and a synchronous ask answers synchronously, so the routes (`economyLive`), the career gold and the referral payout of both
 * adapters ask this one rule.
 */
export const liveEconomy = <T extends boolean | Promise<boolean>>(on: boolean | undefined, epochOpen: () => T): T | false => (on === true ? epochOpen() : false);

/** The store-bound switch reader; PostgreSQL supplies its caller's epoch query to retain transaction visibility. */
export type EconomyReader = (epochOpen: () => Promise<boolean>) => Promise<boolean>;

/**
 * Live (`liveEconomy`) for a request. A read fault is not swallowed: the caller fails its request, so the fence of a later task can
 * never fail open on a database error.
 */
export async function economyLive(deps: { store: { readonly economy: Pick<MatchConfig, 'economyLive'>; cutover: Pick<EconomyCutoverStore, 'epoch'> } }): Promise<boolean> {
  return liveEconomy(deps.store.economy.economyLive, async () => (await deps.store.cutover.epoch()) !== null);
}

const iso = (ms: number): string => new Date(ms).toISOString();

/**
 * The boot step (`main.ts`, between `prepareCloud` and `buildApp`). Env unset: an open epoch closes now (the rollback, #1532)
 * and the saves get the server's view; without one nothing is written. Env set: an open epoch is logged; otherwise epoch 1
 * opens now. The late write-back never runs here: it is the operator's step (`economy-report --write-late`).
 *
 * Returns whether the API may serve. A failed opening is logged and the API serves with the economy closed (live: false). A
 * failed close returns false: with the epoch open and the env unset, clients would write their own economy while the server
 * still counts the epoch, the retry would overwrite those writes and `--write-late` could pay the gap twice. So the process
 * exits and the container restarts until the close succeeds (review findings on #1543 at 92d1cc67).
 */
export async function economyAtBoot(cutover: EconomyCutoverStore, envLive: boolean, at: number, log: (line: string) => void): Promise<boolean> {
  if (!envLive) {
    try {
      const closed = await cutover.close(at);
      if (closed) log(`economy closed: epoch ${closed.epoch}, ${closed.written} saves written back`);
      return true;
    } catch (e) {
      log(`economy closing failed: ${describeError(e)}; the epoch stays open and the API does not start until a boot closes it`);
      return false;
    }
  }
  try {
    const before = await cutover.epoch();
    if (before) { log(`economy live: epoch ${before.epoch}, opened at ${iso(before.openedAt)}`); return true; }
    const { epoch, opened } = await cutover.open(at), now = await cutover.epoch();
    if (!now) log(`economy stays closed (live: false): epoch ${epoch} is closed, and a second cutover needs a per-epoch achievement baseline (#1347 Q7)`);
    else if (now.openedAt === at) log(`economy opened: epoch ${now.epoch}, ${opened} profiles`);
    else log(`economy live: epoch ${now.epoch}, opened at ${iso(now.openedAt)}`);
  } catch (e) {
    log(`economy opening failed: ${describeError(e)}; the economy stays closed (live: false)`);
  }
  return true;
}

/** What the memory twin's close and late write-back read and write beside the book (`memory-store.ts`). */
export interface MemoryCutoverIo {
  /** Every stored account save as stored (not normalised), so a write changes only the fenced fields. */
  stored(): (readonly [string, AccountCollection])[];
  /** The server's view of each profile (`profileViews`). */
  views(accountId: string, ids: readonly string[]): Promise<Map<string, ProfileView>>;
  /** The match ticket's `issuedAt`; null when no such ticket exists. */
  issuedAt(ticketId: string): number | null;
  /** Stores `collection` as the account's save with the next revision and the server-written bases of `statsKeys`. */
  write(accountId: string, collection: AccountCollection, statsKeys: readonly string[], at: number): void;
}

/**
 * In-memory twin of `pgEconomyCutover`: `book` holds the epochs and openings beside the ledger rows, `saves` lists every stored
 * account save, `freeze` is the achievement progress store's freeze, `closeQuests` the quest store's close of the quests the
 * snapshot already paid (#1531), `io` the saves the close and the late write-back read and write (#1532). Everything is computed
 * before the first write, so a fault (an unreadable save) leaves nothing behind.
 */
export function memoryEconomyCutover(
  book: MemoryCutoverBook, saves: () => (readonly [string, AccountCollection])[], freeze: (accountId: string, profileId: string, baseline: AchievementBaseline) => boolean,
  closeQuests: (accountId: string, profileId: string, claimed: readonly string[], at: number) => number, io: MemoryCutoverIo,
): EconomyCutoverStore {
  const lateOf = (): (LateRow & { maxId: number })[] => {
    const e = book.last();
    if (!e || e.closedAt === null) return [];
    const candidates = book.rowsAfter(e.boundaryId).map(({ id, entry }) => {
      const through = book.writtenThrough(entry.accountId, entry.profileId, e.epoch);
      return { id, entry, issuedAt: io.issuedAt(entry.ticketId ?? ''), opened: through !== undefined, writtenThrough: through ?? null };
    });
    return lateRowsOf(candidates, { openedAt: e.openedAt, closedAt: e.closedAt });
  };
  return {
    async epoch() { return book.epoch(); },
    async opening(accountId, profileId) { return book.opening(accountId, profileId); },
    async open(at) {
      const last = book.last();
      if (last) return { epoch: last.epoch, opened: 0 };
      const list = saves().flatMap(([accountId, collection]) =>
        liveProfiles(collection).map(profileId => ({ accountId, profileId, ...openingOf(collection, profileId, at), claimed: snapshotClaims(collection, profileId) })));
      const epoch = book.open(at, list);
      for (const o of list) { freeze(o.accountId, o.profileId, o.baseline); closeQuests(o.accountId, o.profileId, o.claimed, at); }
      return { epoch, opened: list.length };
    },
    async close(at) {
      const e = book.epoch();
      if (!e) return null;
      const list: [string, AccountCollection][] = [];
      for (const [accountId, collection] of io.stored()) {
        const next = closedSave(collection, await io.views(accountId, profileIdsOf(collection)));
        if (next) list.push([accountId, next]);
      }
      book.close(at);
      for (const [accountId, next] of list) io.write(accountId, next, statsKeysOf(next), at);
      return { epoch: e.epoch, written: list.length };
    },
    async late() { return lateListing(lateOf()); },
    async writeLate(at) {
      const e = book.last();
      if (e && e.closedAt === null) throw new Error(`epoch ${e.epoch} is open: late rows exist only after the rollback closed it`);
      const out: LateWrite = { written: 0, skipped: 0, gold: 0, xp: 0 };
      if (!e) return out;
      const saves = new Map(io.stored()), writes = new Map<string, { collection: AccountCollection; keys: string[]; marks: [string, number][] }>();
      for (const row of lateOf().filter(r => r.label === 'late')) {
        const w = writes.get(row.accountId), from = w?.collection ?? saves.get(row.accountId);
        const next = from ? addLate(from, row.profileId, row.gold, row.xp) : null;
        if (!next) { out.skipped++; continue; }
        writes.set(row.accountId, { collection: next, keys: [...(w?.keys ?? []), `stats:${row.profileId}`], marks: [...(w?.marks ?? []), [row.profileId, row.maxId]] });
        out.written++; out.gold += row.gold; out.xp += row.xp;
      }
      for (const [accountId, w] of writes) {
        io.write(accountId, w.collection, w.keys, at);
        for (const [profileId, id] of w.marks) book.setWrittenThrough(accountId, profileId, e.epoch, id);
      }
      return out;
    },
  };
}
