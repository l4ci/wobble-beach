import { int, isObj, list, str, type Check } from './check';

/**
 * Reply of `GET /account/economy/:profileId` (#1346 T3): the server's economy of one profile of the signed-in account.
 * While the server env `ECONOMY_LIVE` is unset the reply is exactly `{ live: false }`: no balance key at all, not even zero
 * (decision Q8/D10 on #1346), so no client can show a shadow number. With `ECONOMY_LIVE=1`: the gold and XP the ledger booked,
 * the items the profile bought from the server and `revision`, the number of the profile's ledger entries (grows with every
 * booking, so a client sees that a result it uploaded was booked).
 * `quests` (#1549): the profile's server quest state as stored, the progress that pays; null before the server's first draw. The
 * shape is the client's quest codec's (`parseQuestState`), which the client runs on it; the wire checks only that it is an object.
 * An older server sends no key.
 */
export type EconomyReply = { live: false } | EconomyLive;
export interface EconomyLive { live: true; gold: number; xp: number; owned: string[]; revision: number; quests?: Record<string, unknown> | null }

/** Items per reply: far more than the catalogue holds. */
export const ECONOMY_OWNED_MAX = 1000;
const ITEM_ID = /^[\p{L}\p{N}][\p{L}\p{N}_:-]{0,47}$/u;
const item: Check<string> = (v): v is string => str(1, 48)(v) && ITEM_ID.test(v);

const isLive: Check<EconomyLive> = (v): v is EconomyLive => isObj(v) && v.live === true
  && int()(v.gold) && int(0)(v.xp) && list(item, ECONOMY_OWNED_MAX)(v.owned) && int(0)(v.revision)
  && (v.quests === undefined || v.quests === null || isObj(v.quests));
/** `live: false` must come alone: a reply that carries any balance key next to it is refused. */
export const isEconomyReply: Check<EconomyReply> = (v): v is EconomyReply =>
  isObj(v) && ((v.live === false && Object.keys(v).length === 1) || isLive(v));

/** Claim ceilings now, and future paid-tier ceilings under the server's current counting rules (#1485). */
export interface AchievementRewardTiers {
  tiers: Record<string, number>; payableTiers: Record<string, number>;
  /** Achievements only the game can report (#2937): the highest tier that pays or was claimed. Absent from an older server, as the next two. */
  reported?: Record<string, number>;
  /** The server's own value of each achievement it measures without the game's numbers: what its progress shows. */
  counts?: Record<string, number>;
  /** The highest tier any profile of the account claimed. */
  claimed?: Record<string, number>;
}
export type AchievementRewardsReply = { live: false } | ({ live: true } & AchievementRewardTiers);
const tierMap = (v: unknown): v is Record<string, number> => isObj(v) && Object.keys(v).length <= 100
  && Object.entries(v).every(([id, tier]) => /^[a-z0-9]+$/.test(id) && int(0, 100)(tier));
const countMap = (v: unknown): v is Record<string, number> => isObj(v) && Object.keys(v).length <= 100
  && Object.entries(v).every(([id, n]) => /^[a-z0-9]+$/.test(id) && int(0, Number.MAX_SAFE_INTEGER)(n));
const absentOr = (v: unknown, check: (v: unknown) => boolean): boolean => v === undefined || check(v);
export const isAchievementRewardsReply: Check<AchievementRewardsReply> = (v): v is AchievementRewardsReply =>
  isObj(v) && ((v.live === false && Object.keys(v).length === 1) || (v.live === true && tierMap(v.tiers) && tierMap(v.payableTiers)
    && absentOr(v.reported, tierMap) && absentOr(v.counts, countMap) && absentOr(v.claimed, tierMap)));
