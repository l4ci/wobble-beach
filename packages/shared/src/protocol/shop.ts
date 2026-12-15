import { exact, int, list, obj, pattern, wireId, type Check } from './check';
import { isItemId } from './match';

/**
 * Shop purchases on the server (#1344): the client names the item, the catalogue version its price came from and a request id
 * of its own; the server prices the item from its catalogue and books the purchase once per request id in the shadow ledger.
 * Dark until the server env `MATCH_VERIFY=1` is set, like the ledger.
 */
export interface ShopPurchaseRequest {
  profileId: string;
  itemId: string;
  /** `CATALOGUE_VERSION` of the client's bundle; any other version than the server's is refused as stale. */
  quoteVersion: number;
  /** Chosen by the client, unique per account; a repeat answers what the first request booked. */
  requestId: string;
}
/** A booked purchase: also the answer to every repeat of its request id. */
export interface ShopPurchaseReply { requestId: string; profileId: string; itemId: string; price: number }
export type ShopPurchaseRefusal =
  | { error: 'invalid-purchase' | 'not-for-sale' | 'unknown-profile' | 'out-of-season' | 'owned' | 'request-reused' }
  | { error: 'stale-quote'; version: number }
  | { error: 'short'; missing: number }
  | { error: 'level'; level: number };

/** Body limit of the purchase route: four short fields. */
export const SHOP_PURCHASE_BODY_LIMIT = 1024;

const quoteVersion = int(0, 1_000_000);
/** Price and gold of a reply: a positive integer, no upper bound. */
const amount = int(1, Infinity);

export const isShopPurchaseRequest: Check<ShopPurchaseRequest> = exact<ShopPurchaseRequest>({ profileId: wireId, itemId: isItemId, quoteVersion, requestId: wireId });

export const isShopPurchaseReply: Check<ShopPurchaseReply> = obj<ShopPurchaseReply>({ requestId: wireId, profileId: wireId, itemId: isItemId, price: amount });

/**
 * A set purchase (#1511): the client names the set instead of an item; the server prices the set's missing parts with the set
 * rule from its catalogue and books every one of them, once per request id, in one step. Dark until `MATCH_VERIFY=1`.
 */
export interface ShopSetPurchaseRequest {
  profileId: string;
  setId: string;
  /** `CATALOGUE_VERSION` of the client's bundle; any other version than the server's is refused as stale. */
  quoteVersion: number;
  /** Chosen by the client, unique per account; a repeat answers what the first request booked. */
  requestId: string;
}
/** A booked set purchase: the parts it added and the set price it charged; also the answer to every repeat of its request id. */
export interface ShopSetPurchaseReply { requestId: string; profileId: string; setId: string; items: string[]; price: number }

const setId = pattern(/^[a-z0-9_-]{1,32}$/);
const someItems: Check<string[]> = (v): v is string[] => list(isItemId)(v) && v.length > 0;

export const isShopSetPurchaseRequest: Check<ShopSetPurchaseRequest> = exact<ShopSetPurchaseRequest>({ profileId: wireId, setId, quoteVersion, requestId: wireId });

export const isShopSetPurchaseReply: Check<ShopSetPurchaseReply> =
  obj<ShopSetPurchaseReply>({ requestId: wireId, profileId: wireId, setId, items: someItems, price: amount });

/**
 * An achievement claim (#1409): one tier of one achievement, booked in the shadow ledger with the gold of the shared tier table
 * once the profile's stored documents reach it. Dark until `MATCH_VERIFY=1`, like the purchase.
 */
export interface AchievementClaimRequest {
  profileId: string;
  /** The achievement id of the tier table (`ACH_TIERS`). */
  id: string;
  /** 1-based tier; each tier is its own claim and its own receipt. */
  tier: number;
  /** Chosen by the client, unique per account; a repeat answers what the first request booked. */
  requestId: string;
}
/** A booked claim: also the answer to every repeat of its request id. */
export interface AchievementClaimReply { requestId: string; profileId: string; id: string; tier: number; gold: number }

/** Body limit of the claim route: four short fields. */
export const ACHIEVEMENT_CLAIM_BODY_LIMIT = 1024;

const achId = pattern(/^[a-z0-9]{1,32}$/);
const tier = int(1, 100);

export const isAchievementClaimRequest: Check<AchievementClaimRequest> = exact<AchievementClaimRequest>({ profileId: wireId, id: achId, tier, requestId: wireId });

export const isAchievementClaimReply: Check<AchievementClaimReply> =
  obj<AchievementClaimReply>({ requestId: wireId, profileId: wireId, id: achId, tier, gold: amount });

/**
 * A quest claim (#1408 AC-5): the gold of one finished quest of the current daily or weekly period, booked in the shadow ledger
 * once the server's own quest state shows the quest finished. Dark until `MATCH_VERIFY=1`, like the achievement claim.
 */
export interface QuestClaimRequest {
  profileId: string;
  /** The quest's instance id (`<profile id>:<daily|weekly>:<period key>:<slot>`); its receipt is `quest:<instance id>`. */
  questId: string;
  /** Chosen by the client, unique per account; a repeat answers what the first request booked. */
  requestId: string;
}
/** A booked quest claim: also the answer to every repeat of its request id. */
export interface QuestClaimReply { requestId: string; profileId: string; questId: string; gold: number }

/** Body limit of the quest claim route: three short fields. */
export const QUEST_CLAIM_BODY_LIMIT = 1024;

const questId = pattern(/^[A-Za-z0-9_-]{1,64}:(?:daily|weekly):\d{4}-\d{2}-\d{2}:[A-Z]$/);

export const isQuestClaimRequest: Check<QuestClaimRequest> = exact<QuestClaimRequest>({ profileId: wireId, questId, requestId: wireId });

export const isQuestClaimReply: Check<QuestClaimReply> = obj<QuestClaimReply>({ requestId: wireId, profileId: wireId, questId, gold: amount });
