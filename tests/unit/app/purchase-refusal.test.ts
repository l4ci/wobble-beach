import { describe, expect, it } from 'vitest';
import type { ShopPurchaseRefusal } from '@wobble/shared/protocol';
import { loadLang, setLang, t } from '../../../src/i18n';
import { refusalTitle, refusalMessage } from '../../../src/app/purchase-refusal';
import type { BuyStatus } from '../../../src/profile/shop';

// #1987: one wording of a refused purchase. Every server code of the shared protocol and every local `BuyStatus` refusal.
const SERVER = { 'invalid-purchase': 1, 'not-for-sale': 1, 'unknown-profile': 1, 'out-of-season': 1, owned: 1, 'request-reused': 1, 'stale-quote': 1, short: 1, level: 1 } satisfies Record<ShopPurchaseRefusal['error'], 1>;
const LOCAL = { owned: 1, season: 1, level: 1, short: 1 } satisfies Record<Exclude<BuyStatus['kind'], 'buyable'>, 1>;

const TABLE: readonly (readonly [string, string])[] = [
  ['owned', 'screens.shop.toastOwned'], ['short', 'screens.shop.toastShort'],
  ['season', 'screens.shop.outOfSeason'], ['out-of-season', 'screens.shop.outOfSeason'],
  ['level', 'screens.shop.notForSale'], ['not-for-sale', 'screens.shop.notForSale'],
  ['stale-quote', 'screens.shop.staleQuote'],
  ['invalid-purchase', 'screens.shop.notBooked'], ['unknown-profile', 'screens.shop.notBooked'], ['request-reused', 'screens.shop.notBooked'],
  ['a-code-from-a-newer-server', 'screens.shop.notBooked'],
];

describe('refusalTitle', () => {
  it.each(TABLE)('%s reads as %s', (reason, key) => {
    expect(refusalTitle(reason)).toBe(key);
  });

  it('a local refusal and its server match share a title', () => {
    const match: Record<keyof typeof LOCAL, keyof typeof SERVER> = { owned: 'owned', short: 'short', season: 'out-of-season', level: 'level' };
    for (const [local, server] of Object.entries(match)) expect(refusalTitle(local), `${local} vs ${server}`).toBe(refusalTitle(server));
  });

  it('a level reward never reads as short of gold', () => {
    expect(refusalTitle('level')).not.toBe(refusalTitle('short'));
    expect(refusalTitle('not-for-sale')).not.toBe(refusalTitle('short'));
  });

  it('the table names every server code and local refusal', () => {
    const named = new Set(TABLE.map(([reason]) => reason));
    expect([...Object.keys(SERVER), ...Object.keys(LOCAL)].filter(r => !named.has(r))).toEqual([]);
  });
});


it('names the required level equally for local and server refusals', async () => {
  await loadLang('en'); setLang('en');
  expect(refusalMessage('level', 20)).toBe('Requires level 20');
  expect(refusalMessage('owned')).toBe(t('screens.shop.toastOwned'));
  expect(refusalMessage('level')).toBe(t('screens.shop.notForSale'));
});
