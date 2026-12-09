import type { MatchConfig } from './config';
import type { AccountCollection } from '@wobble/shared';
import { baselineOf, type AchievementBaseline } from './achievement-progress';
import { describeError } from './error-log';
import type { MemoryCutoverBook } from './ledger';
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
 * `open` therefore opens no second epoch. There is no rollback (#2156): once open, the epoch stays open.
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
 * The boot step (`main.ts`, between `prepareCloud` and `buildApp`). Env set: an open epoch is logged; otherwise epoch 1 opens
 * now. Env unset: without an open epoch nothing happens. With an open epoch the switch is missing (#2156: there is no rollback),
 * so the API must not serve: clients would write their own economy while the server still counts the epoch.
 *
 * Returns whether the API may serve. A failed opening is logged and the API serves with the economy closed (live: false). Env
 * unset with an open epoch, or an epoch read that fails, returns false (fail closed): the process exits and the restart policy
 * retries until `ECONOMY_LIVE=1` is set again.
 */
export async function economyAtBoot(cutover: EconomyCutoverStore, envLive: boolean, at: number, log: (line: string) => void): Promise<boolean> {
  if (!envLive) {
    try {
      const e = await cutover.epoch();
      if (!e) return true;
      log(`economy switch missing: epoch ${e.epoch} is open and ECONOMY_LIVE is not 1; the API does not start until ECONOMY_LIVE=1 is set again`);
      return false;
    } catch (e) {
      log(`economy check failed: ${describeError(e)}; the API does not start until the open epoch can be read`);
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

/**
 * In-memory twin of `pgEconomyCutover`: `book` holds the epochs and openings beside the ledger rows, `saves` lists every stored
 * account save, `freeze` is the achievement progress store's freeze, `closeQuests` the quest store's close of the quests the
 * snapshot already paid (#1531). Everything is computed before the first write, so a fault (an unreadable save) leaves nothing
 * behind.
 */
export function memoryEconomyCutover(
  book: MemoryCutoverBook, saves: () => (readonly [string, AccountCollection])[], freeze: (accountId: string, profileId: string, baseline: AchievementBaseline) => boolean,
  closeQuests: (accountId: string, profileId: string, claimed: readonly string[], at: number) => number,
): EconomyCutoverStore {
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
  };
}
