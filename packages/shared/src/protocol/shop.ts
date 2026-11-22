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
