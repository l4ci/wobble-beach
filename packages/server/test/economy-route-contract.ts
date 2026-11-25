import { expect, it } from 'vitest';
import { ROUTES, routePath } from '@wobble/shared/protocol';
import type { buildApp } from '../src/app';
import { contractSuite } from './contract-guard';
import type { Account } from './match-http';

// The economy read route (#1346 T3) on memory (economy-route.test.ts) and PostgreSQL (economy-route.int.test.ts).
type App = Awaited<ReturnType<typeof buildApp>>;
/** One booked ledger row of (account, profile): a purchase carries its item. */
export interface Booked { source: 'match' | 'level' | 'purchase' | 'held'; gold: number; xp: number; itemId?: string }
export interface EconomyRig {
  app: App;
  /** A signed-in account whose collection holds the live profiles `ids` (default `p1`). */
  account(name: string, ...ids: string[]): Promise<Account & { id: string }>;
  book(accountId: string, profileId: string, rows: Booked[]): Promise<void>;
}
export type MakeEconomyRig = (opts: { economyLive: boolean }) => Promise<EconomyRig>;

export const economyUrl = (profileId: string): string => routePath(ROUTES.accountEconomy.path, { profileId });
const read = (r: EconomyRig, a: Account, profileId = 'p1') => r.app.inject({ method: 'GET', url: economyUrl(profileId), headers: a.headers });

const ROWS: Booked[] = [
  { source: 'match', gold: 30, xp: 40 },
  { source: 'level', gold: 50, xp: 0 },
  { source: 'purchase', gold: -60, xp: 0, itemId: 'cap:rot' },
];

export function economyRouteContract(name: string, make: MakeEconomyRig): void {
  contractSuite(`1346 ${name} economy read route`, () => {
    it('answers exactly { live: false } while ECONOMY_LIVE is unset, with no balance key even when rows are booked', async () => {
      const r = await make({ economyLive: false }), a = await r.account('econ-dark');
      await r.book(a.id, 'p1', ROWS);
      const res = await read(r, a);
      expect(res.statusCode).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
      const body = res.json() as Record<string, unknown>;
      expect(Object.keys(body)).toEqual(['live']);
      expect(body.live).toBe(false);
      for (const key of ['gold', 'xp', 'owned', 'revision']) expect(res.body).not.toContain(key);
    });

    it('answers the booked rows of the profile with ECONOMY_LIVE=1: their sums, the bought items and the row count', async () => {
      const r = await make({ economyLive: true }), a = await r.account('econ-live', 'p1', 'p2');
      await r.book(a.id, 'p1', ROWS);
      await r.book(a.id, 'p2', [{ source: 'match', gold: 7, xp: 9 }]);
      const res = await read(r, a);
      expect(res.statusCode).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.json()).toEqual({ live: true, gold: 20, xp: 40, owned: ['cap:rot'], revision: 3 });
      expect(ROUTES.accountEconomy.res(res.json())).toBe(true);
    });

    it('lists the bought items in the order of purchase', async () => {
      const r = await make({ economyLive: true }), a = await r.account('econ-order');
      await r.book(a.id, 'p1', [
        { source: 'purchase', gold: -10, xp: 0, itemId: 'hat:b' }, { source: 'purchase', gold: -10, xp: 0, itemId: 'hat:a' },
        { source: 'match', gold: 5, xp: 3 },
      ]);
      expect((await read(r, a)).json()).toEqual({ live: true, gold: -15, xp: 3, owned: ['hat:b', 'hat:a'], revision: 3 });
    });

    it('leaves held match gold out: a held row (#1445) is never paid, so it adds no gold, no XP and no revision', async () => {
      const r = await make({ economyLive: true }), a = await r.account('econ-held');
      await r.book(a.id, 'p1', [{ source: 'match', gold: 30, xp: 40 }, { source: 'held', gold: 500, xp: 300 }]);
      expect((await read(r, a)).json()).toEqual({ live: true, gold: 30, xp: 40, owned: [], revision: 1 });
    });

    it('answers a held profile without bookings with zeros and revision 0', async () => {
      const r = await make({ economyLive: true }), a = await r.account('econ-empty');
      expect((await read(r, a)).json()).toEqual({ live: true, gold: 0, xp: 0, owned: [], revision: 0 });
    });

    for (const economyLive of [false, true]) {
      it(`answers 404 for a profile the account does not hold (ECONOMY_LIVE ${economyLive ? 'set' : 'unset'})`, async () => {
        const r = await make({ economyLive }), a = await r.account(`econ-own-${economyLive}`), b = await r.account(`econ-other-${economyLive}`, 'q1');
        await r.book(b.id, 'q1', ROWS);
        const res = await read(r, a, 'q1');
        expect(res.statusCode).toBe(404);
        expect(res.json()).toEqual({ error: 'unknown-profile' });
      });
    }

    it('refuses a request without a session', async () => {
      const r = await make({ economyLive: true });
      expect((await r.app.inject({ method: 'GET', url: economyUrl('p1') })).statusCode).toBe(401);
    });
  });
}
