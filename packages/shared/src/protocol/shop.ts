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
  | { error: 'short'; missing: number };

/** Body limit of the purchase route: four short fields. */
export const SHOP_PURCHASE_BODY_LIMIT = 1024;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const PROFILE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const REQUEST_ID = /^[A-Za-z0-9_-]{1,64}$/;
/** An item id: letters (any script, colours are German), digits, `_`, `:`, `-`; at most 48 characters. */
const ITEM_ID = /^[\p{L}\p{N}][\p{L}\p{N}_:-]{0,47}$/u;
const str = (v: unknown, re: RegExp): v is string => typeof v === 'string' && re.test(v);

export const isShopPurchaseRequest = (v: unknown): v is ShopPurchaseRequest =>
  isObj(v) && Object.keys(v).length === 4 && str(v.profileId, PROFILE_ID) && str(v.itemId, ITEM_ID) && str(v.requestId, REQUEST_ID)
  && typeof v.quoteVersion === 'number' && Number.isInteger(v.quoteVersion) && v.quoteVersion >= 0 && v.quoteVersion <= 1_000_000;

export const isShopPurchaseReply = (v: unknown): v is ShopPurchaseReply =>
  isObj(v) && str(v.requestId, REQUEST_ID) && str(v.profileId, PROFILE_ID) && str(v.itemId, ITEM_ID) && typeof v.price === 'number' && Number.isInteger(v.price) && v.price > 0;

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
/** The refusals of the item purchase, same codes. */
export type ShopSetPurchaseRefusal = ShopPurchaseRefusal;

const SET_ID = /^[a-z0-9_-]{1,32}$/;

export const isShopSetPurchaseRequest = (v: unknown): v is ShopSetPurchaseRequest =>
  isObj(v) && Object.keys(v).length === 4 && str(v.profileId, PROFILE_ID) && str(v.setId, SET_ID) && str(v.requestId, REQUEST_ID)
  && typeof v.quoteVersion === 'number' && Number.isInteger(v.quoteVersion) && v.quoteVersion >= 0 && v.quoteVersion <= 1_000_000;

export const isShopSetPurchaseReply = (v: unknown): v is ShopSetPurchaseReply =>
  isObj(v) && str(v.requestId, REQUEST_ID) && str(v.profileId, PROFILE_ID) && str(v.setId, SET_ID)
  && Array.isArray(v.items) && v.items.length > 0 && v.items.every(i => str(i, ITEM_ID))
  && typeof v.price === 'number' && Number.isInteger(v.price) && v.price > 0;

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
export type AchievementClaimRefusal = { error: 'invalid-claim' | 'unknown-profile' | 'unknown-tier' | 'unpaid' | 'unreached' | 'claimed' | 'request-reused' };

/** Body limit of the claim route: four short fields. */
export const ACHIEVEMENT_CLAIM_BODY_LIMIT = 1024;

const ACH_ID = /^[a-z0-9]{1,32}$/;
const tierOk = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 100;

export const isAchievementClaimRequest = (v: unknown): v is AchievementClaimRequest =>
  isObj(v) && Object.keys(v).length === 4 && str(v.profileId, PROFILE_ID) && str(v.id, ACH_ID) && tierOk(v.tier) && str(v.requestId, REQUEST_ID);

export const isAchievementClaimReply = (v: unknown): v is AchievementClaimReply =>
  isObj(v) && str(v.requestId, REQUEST_ID) && str(v.profileId, PROFILE_ID) && str(v.id, ACH_ID) && tierOk(v.tier)
  && typeof v.gold === 'number' && Number.isInteger(v.gold) && v.gold > 0;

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
export type QuestClaimRefusal = { error: 'invalid-claim' | 'unknown-profile' | 'unknown-quest' | 'unfinished' | 'claimed' | 'request-reused' };

/** Body limit of the quest claim route: three short fields. */
export const QUEST_CLAIM_BODY_LIMIT = 1024;

const QUEST_ID = /^[A-Za-z0-9_-]{1,64}:(?:daily|weekly):\d{4}-\d{2}-\d{2}:[A-Z]$/;

export const isQuestClaimRequest = (v: unknown): v is QuestClaimRequest =>
  isObj(v) && Object.keys(v).length === 3 && str(v.profileId, PROFILE_ID) && str(v.questId, QUEST_ID) && str(v.requestId, REQUEST_ID);

export const isQuestClaimReply = (v: unknown): v is QuestClaimReply =>
  isObj(v) && str(v.requestId, REQUEST_ID) && str(v.profileId, PROFILE_ID) && str(v.questId, QUEST_ID)
  && typeof v.gold === 'number' && Number.isInteger(v.gold) && v.gold > 0;
