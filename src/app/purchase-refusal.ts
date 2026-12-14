import type { ShopPurchaseRefusal } from '@wobble/shared/protocol';
import { t, type TextKey } from '../i18n';
import type { BuyStatus } from '../profile/shop';

/** Why a purchase did not happen: the local check's `BuyStatus` or the server's refusal code (#1987). */
export type PurchaseRefusal = Exclude<BuyStatus['kind'], 'buyable'> | ShopPurchaseRefusal['error'];

/**
 * The one wording of a refused purchase, for the local check and the server alike (#1987): a local reason and its server
 * match (`season` and `out-of-season`, `level` and `not-for-sale`) share a title. A reason without its own text reads as not booked.
 */
const TITLES: Partial<Record<PurchaseRefusal, TextKey>> = {
  owned: 'screens.shop.toastOwned',
  short: 'screens.shop.toastShort',
  season: 'screens.shop.outOfSeason',
  'out-of-season': 'screens.shop.outOfSeason',
  level: 'screens.shop.notForSale',
  'not-for-sale': 'screens.shop.notForSale',
  'stale-quote': 'screens.shop.staleQuote',
};

/** The toast title of a refused purchase; `reason` is a `PurchaseRefusal`, or any other server answer, which reads as not booked. */
export const refusalTitle = (reason: string): TextKey => TITLES[reason as PurchaseRefusal] ?? 'screens.shop.notBooked';


/** A level refusal names the threshold; other refusals keep the shared title. */
export const refusalMessage = (reason: string, level?: number): string =>
  reason === 'level' && level !== undefined ? t('screens.shop.levelRequired', { n: level }) : t(refusalTitle(reason));
