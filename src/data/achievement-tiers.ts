import { ARENAS } from '../config/arenas';
import type { ProfileStats } from '../config/types';
import { completeSets } from './cosmetic-sets';
import { ACH_HIDDEN_GOLD, ACH_REPORTED_HIDDEN_GOLD, ACH_REPORTED_TIER_GOLD, ACH_SETS_TIER_GOLD, ACH_TIER_GOLD } from './economy';
import { WARDROBE_PAID_TOTAL, wardrobeOwned } from './items';
import { runWins } from './run-wins';

/**
 * The achievement tier table without text or icons (#1409): ids, thresholds, the value each reads and the gold of a tier. Free
 * of i18n, so the server shares it through `@wobble/shared/match` and books a claim with the client's own numbers;
 * `data/achievements` adds names, titles and icons on top. Order is the legacy catalogue order.
 */

/**
 * Counts derived from the inventory, which is not part of the stats: paid cosmetics owned (`wardrobeOwned`) and complete
 * cosmetic sets (`completeSets`). Derived on every read, so an existing save counts right without a migration.
 */
export interface OwnedCounts { wardrobe: number; sets: number }
/** For callers whose action cannot change the inventory: both snapshots then read 0. */
const NO_OWNED: OwnedCounts = { wardrobe: 0, sets: 0 };
export const ownedCounts = (inventory: readonly string[]): OwnedCounts => ({ wardrobe: wardrobeOwned(inventory), sets: completeSets(inventory) });

/** Complete sets per step of the sets achievement (#3166). Its gold per step is `ACH_SETS_TIER_GOLD` (data/economy). */
export const SETS_STEPS: readonly number[] = [1, 5, 20, 50];

/**
 * Until #3166 the second step stood at 2 sets. Claims are stored as step numbers, so a claim of that step is a claim of
 * today's second step: it paid the same gold, and the step stays reached while the profile still owns those 2 sets.
 * A claim from another profile of the account does not lift a profile without them.
 */
const keptSetsStep = (st: ProfileStats, owned: OwnedCounts): number => ((st.achClaims?.sets ?? 0) >= 2 && owned.sets >= 2 ? 2 : 0);

export interface AchievementTiers {
  readonly id: string;
  readonly hidden?: boolean;
  /** The value comes from the inventory (`owned`), not from the statistics: code that has only the stats document cannot tell the reached tier. */
  readonly fromInventory?: boolean;
  /**
   * Only the game can tell that a tier was reached (#2937): the server cannot check it, so it pays less, and all of them together
   * at most `ACH_REPORTED_MAX` per account. Every other achievement the server counts itself.
   */
  readonly reported?: boolean;
  /** A match of a Bonus Run never moves it although a player could expect that (#3099): a bonus makes it too easy, and a run leaves the win streak alone. `recordRunSide` holds the rule. */
  readonly notInRun?: boolean;
  /** Ascending thresholds, one per tier. */
  readonly thresholds: readonly number[];
  /** `owned`: counts from the inventory, which is not part of the stats, so the caller passes them. */
  val(st: ProfileStats, owned?: OwnedCounts): number;
  /** A tier that stays reached although the value is below its threshold, after the thresholds moved. */
  floor?(st: ProfileStats, owned: OwnedCounts): number;
  /** Gold per tier where it has its own numbers; otherwise `ACH_TIER_GOLD`. */
  readonly gold?: readonly number[];
}

const tiers = (id: string, thresholds: readonly number[], val: (st: ProfileStats, owned: OwnedCounts) => number, flags: Pick<AchievementTiers, 'hidden' | 'fromInventory' | 'reported' | 'notInRun' | 'floor' | 'gold'> = {}): AchievementTiers =>
  ({ id, ...flags, thresholds, val: (st, owned = NO_OWNED) => val(st, owned) });
const GOLD_EARNED = [500, 5000, 25000, 100000];
/**
 * Lifetime gold without what this achievement paid the profile itself (`achOwnGold`, #2937). A tier it was paid for stays reached
 * while `goldEarned` still comes from a save reply before that payment.
 */
function goldEarned(st: ProfileStats): number {
  const own = st.achOwnGold ?? 0, paidTier = ACH_TIER_GOLD.filter(gold => gold <= own).length;
  return Math.max((st.goldEarned ?? 0) - own, GOLD_EARNED[paidTier - 1] ?? 0);
}
const secret = (st: ProfileStats, key: string): number => (st.secret || {})[key] || 0;

export const ACH_TIERS: readonly AchievementTiers[] = [
  tiers('games', [10, 50, 200, 1000], st => st.games),
  tiers('wins', [1, 20, 100, 500], st => st.wins),
  tiers('points', [100, 1000, 5000], st => st.points),
  tiers('touches', [100, 1000, 10000, 50000], st => st.touches),
  tiers('smashes', [25, 100, 500, 2000], st => st.smashes),
  tiers('smashgame', [5, 10, 20], st => st.maxSmashGame),
  tiers('rally', [10, 20, 30, 50], st => st.longestRally, { notInRun: true }),
  tiers('streak', [3, 5, 10, 20], st => st.bestStreak, { notInRun: true }),
  tiers('bothard', [1, 10, 50], st => st.botWins[2], { notInRun: true }),
  tiers('shutouts', [1, 5, 25], st => st.shutouts, { notInRun: true }),
  tiers('comebacks', [1, 5, 20], st => st.comebacks),
  tiers('turbo', [1, 10, 50], st => st.turboWins),
  tiers('bo3', [1, 10, 50], st => st.bo3Wins),
  tiers('clean', [1, 25, 100], st => st.cleanWins, { notInRun: true }),
  tiers('tours', [1, 5, 20], st => st.tournamentWins),
  tiers('reactions', [10, 100, 500, 2000], st => secret(st, 'reactions'), { reported: true }),
  tiers('replays', [1, 10, 50, 200], st => secret(st, 'replays'), { reported: true }),
  tiers('onlinewins', [1, 10, 50, 200], st => st.onlineWins ?? 0),
  tiers('runwins', [1, 10, 100], runWins),
  tiers('goldearned', GOLD_EARNED, goldEarned),
  tiers('wardrobe', [5, 15, 30, WARDROBE_PAID_TOTAL], (_st, owned) => owned.wardrobe, { fromInventory: true }),
  tiers('sets', SETS_STEPS, (_st, owned) => owned.sets, { fromInventory: true, floor: keptSetsStep, gold: ACH_SETS_TIER_GOLD }),
  tiers('invites', [5], st => (st.linkJoins || []).length),
  tiers('rematch', [1], st => secret(st, 'rematch')),
  tiers('houserules', [1], st => secret(st, 'houserules')),
  tiers('newsreader', [1], st => secret(st, 'newsread'), { reported: true }),
  tiers('arenas', [3, 6, ARENAS.length], st => ARENAS.filter(id => secret(st, `arena_${id}`) > 0).length),
  tiers('coconuts', [5, 10, 200], st => secret(st, 'coconuts'), { reported: true }),
  tiers('lanterns', [5, 25, 100], st => secret(st, 'lanterns'), { reported: true }),
  // Hidden achievements: shown only once reached.
  tiers('sun', [10], st => secret(st, 'sun'), { hidden: true, reported: true }),
  tiers('logoball', [1], st => secret(st, 'logoball'), { hidden: true, reported: true }),
  tiers('turtle', [1], st => secret(st, 'turtle'), { hidden: true, reported: true }),
  tiers('fish', [1], st => secret(st, 'fish'), { hidden: true, reported: true }),
  tiers('post', [5], st => secret(st, 'post'), { hidden: true, reported: true }),
  tiers('deadball', [1], st => secret(st, 'deadball'), { hidden: true, reported: true }),
  tiers('owl', [1], st => secret(st, 'owl'), { hidden: true, reported: true }),
  tiers('zero', [1], st => secret(st, 'zero'), { hidden: true }),
  tiers('credits', [1], st => secret(st, 'credits'), { hidden: true, reported: true }),
  tiers('polyglot', [1], st => secret(st, 'polyglot'), { hidden: true, reported: true }),
  tiers('beacon', [1], st => secret(st, 'beacon'), { hidden: true, reported: true }),
  tiers('radio', [1], st => secret(st, 'radio'), { hidden: true, reported: true }),
  tiers('cactus', [5], st => secret(st, 'cactus'), { hidden: true, reported: true }),
  tiers('windows', [20], st => secret(st, 'windows'), { hidden: true, reported: true }),
  tiers('time', [3600, 5 * 3600, 24 * 3600], st => st.seconds),
  tiers('screensaver', [10 * 60, 30 * 60, 60 * 60], st => st.botWatchSeconds, { reported: true }),
];

/** `owned`: inventory counts (`ownedCounts`). Callers whose action cannot change the inventory may omit them: both snapshots then read 0. */
export function achTier(a: Pick<AchievementTiers, 'thresholds' | 'val' | 'floor'>, st: ProfileStats, owned: OwnedCounts = NO_OWNED): number {
  const v = a.val(st, owned);
  return Math.max(a.thresholds.filter(n => v >= n).length, a.floor?.(st, owned) ?? 0);
}

const REPORTED: ReadonlySet<string> = new Set(ACH_TIERS.filter(a => a.reported).map(a => a.id));
/** Whether only the game can report achievement `id` (`AchievementTiers.reported`). */
export const achReported = (id: string): boolean => REPORTED.has(id);

/**
 * Gold of tier `tier` (1-based) of `a` (data/economy `ACH_TIER_GOLD`, #2937 for the reported ones); a tier it does not have pays 0.
 * `kept`: a reported achievement pays its amount of before #2937 up to this tier.
 */
export function achTierGold(a: Pick<AchievementTiers, 'id' | 'hidden' | 'thresholds' | 'gold'>, tier: number, kept = 0): number {
  if (tier < 1 || tier > a.thresholds.length) return 0;
  if (achReported(a.id) && tier > kept) return a.hidden ? ACH_REPORTED_HIDDEN_GOLD : ACH_REPORTED_TIER_GOLD;
  const table = a.gold ?? ACH_TIER_GOLD;
  return a.hidden ? ACH_HIDDEN_GOLD : table[Math.min(tier, table.length) - 1]!;
}
