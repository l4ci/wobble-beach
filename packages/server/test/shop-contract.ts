import { expect, it, vi } from 'vitest';
import { CATALOGUE_VERSION } from '@wobble/shared/match';
import { contractSuite } from './contract-guard';
import type { accountHarness } from './account-saves-contract';
import type { PurchaseInput } from '../src/shop';
import { input, limits, ok, ticket } from './ledger-contract';

// Shop purchases (#1344) booked in the shadow ledger: priced from the sale catalogue, once per request id, never twice per
// item. Runs on memory (shop.test.ts) and PostgreSQL (shop.int.test.ts).
type Harness = Awaited<ReturnType<typeof accountHarness>>;
/** Gives (account, profile) shadow gold as a booking would. */
export type Fund = (accountId: string, profileId: string, gold: number) => Promise<void>;

/** 2026-07-01 12:00 UTC: no season anywhere on Earth. */
export const SUMMER = Date.UTC(2026, 6, 1, 12);
// A permanent pebble cap (60 gold) and a Halloween hat (shell, 110 gold, 25–31 October).
export const CAP = 'cap:rot', CAP_PRICE = 60, WITCH = 'witchhat', WITCH_PRICE = 110;
const buy = (over: Partial<PurchaseInput> = {}): PurchaseInput =>
  ({ profileId: 'p1', itemId: CAP, quoteVersion: CATALOGUE_VERSION, requestId: 'r1', at: SUMMER, ...over });

/** Stores the account's collection with live profiles `ids` (once per harness). */
async function withProfile(f: Harness, proof: Harness['proof'], device: string, ...ids: string[]): Promise<void> {
  const deviceRevision = (await f.store.accounts.read(proof, device)).device.revision;
  const docs = ids.map(id => ({ key: `profile:${id}` as const, body: { id, name: 'A', color: 'Orange', ball: 'standard', ballEquipmentVersion: 2, country: '', skin: {}, inventory: [] }, updatedAt: 100 }));
  await f.store.accounts.select(proof, device, { local: docs, accountRevision: 0, deviceRevision, choice: 'local' }, { maxDocs: 100, maxBytes: 1_000_000 });
}

/** A held balance row: `release` lets it go, `waiting` counts the backends parked behind it (pg_blocking_pids). */
export interface Held { release: () => Promise<void>; waiting: () => Promise<number> }
/** Holds the (account, profile) balance row as a concurrent booking would. */
export type HoldBalance = (accountId: string, profileId: string) => Promise<Held>;

export function shopContract(name: string, make: () => Promise<{ f: Harness; fund: Fund }>, holdBalance?: HoldBalance): void {
  contractSuite(`1344 ${name} shop purchase contract`, () => {
    it('books a purchase once per request id at the catalogue price; a repeat answers the same and books nothing', async () => {
      const { f, fund } = await make(), s = f.store.shop, l = f.store.ledger, me = f.proof.accountId;
      await withProfile(f, f.proof, f.device, 'p1');
      await fund(me, 'p1', 500);
      const first = await s.purchase(f.proof, f.device, buy());
      expect(first).toEqual({ kind: 'ok', purchase: { requestId: 'r1', profileId: 'p1', itemId: CAP, price: CAP_PRICE, bookedAt: SUMMER } });
      expect(await s.purchase(f.proof, f.device, buy({ at: SUMMER + 5000 }))).toEqual(first);
      const bought = (await l.entries(me)).filter(e => e.source === 'purchase');
      expect(bought).toEqual([expect.objectContaining({ ticketId: null, requestId: 'r1', itemId: CAP, profileId: 'p1', gold: -CAP_PRICE, xp: 0, bookedAt: SUMMER })]);
      expect(await l.balance(me, 'p1')).toMatchObject({ gold: 500 - CAP_PRICE });
    });

    it('refuses a reused request id for another item or profile and books nothing', async () => {
      const { f, fund } = await make(), s = f.store.shop, l = f.store.ledger, me = f.proof.accountId;
      await withProfile(f, f.proof, f.device, 'p1');
      await fund(me, 'p1', 500);
      await s.purchase(f.proof, f.device, buy());
      expect(await s.purchase(f.proof, f.device, buy({ itemId: 'sunglasses:gelb' }))).toEqual({ kind: 'request-reused' });
      expect(await s.purchase(f.proof, f.device, buy({ profileId: 'p2' }))).toEqual({ kind: 'request-reused' });
      expect((await l.entries(me)).filter(e => e.source === 'purchase')).toHaveLength(1);
    });

    it('refuses a stale quote, an item not for sale, an unknown profile, short gold and an out-of-season item; nothing is booked', async () => {
      const { f, fund } = await make(), s = f.store.shop, l = f.store.ledger, me = f.proof.accountId;
      await withProfile(f, f.proof, f.device, 'p1');
      await fund(me, 'p1', 100);
      const before = await l.balance(me, 'p1'), entries = (await l.entries(me)).length;
      expect(await s.purchase(f.proof, f.device, buy({ quoteVersion: CATALOGUE_VERSION - 1 }))).toEqual({ kind: 'stale', version: CATALOGUE_VERSION });
      expect(await s.purchase(f.proof, f.device, buy({ quoteVersion: CATALOGUE_VERSION + 1 }))).toEqual({ kind: 'stale', version: CATALOGUE_VERSION });
      for (const itemId of ['nosuchitem', 'bumps', 'crown:gold', 'color:Orange']) expect(await s.purchase(f.proof, f.device, buy({ itemId }))).toEqual({ kind: 'not-for-sale' });
      expect(await s.purchase(f.proof, f.device, buy({ profileId: 'ghost' }))).toEqual({ kind: 'unknown-profile' });
      expect(await s.purchase(f.proof, f.device, buy({ itemId: 'spacesuit' }))).toEqual({ kind: 'short', missing: 400 - 100 });
      expect(await s.purchase(f.proof, f.device, buy({ itemId: WITCH }))).toEqual({ kind: 'out-of-season' });
      expect(await l.balance(me, 'p1')).toEqual(before);
      expect(await l.entries(me)).toHaveLength(entries);
    });

    it('refuses a profile that never booked anything as short, without creating a balance', async () => {
      const { f } = await make(), s = f.store.shop, l = f.store.ledger, me = f.proof.accountId;
      await withProfile(f, f.proof, f.device, 'p1');
      expect(await s.purchase(f.proof, f.device, buy())).toEqual({ kind: 'short', missing: CAP_PRICE });
      expect(await l.balance(me, 'p1')).toBeNull();
    });

    it('decides the season by the server date: sold while any time zone has the day, refused once none has', async () => {
      const { f, fund } = await make(), s = f.store.shop, me = f.proof.accountId;
      await withProfile(f, f.proof, f.device, 'p1');
      await fund(me, 'p1', 1000);
      // 24 October 10:00 UTC is already 25 October in UTC+14: on sale.
      expect(await s.purchase(f.proof, f.device, buy({ itemId: WITCH, requestId: 'early', at: Date.UTC(2026, 9, 24, 10) }))).toMatchObject({ kind: 'ok', purchase: { price: WITCH_PRICE } });
      // 24 October 09:59 UTC is 24 October everywhere.
      expect(await s.purchase(f.proof, f.device, buy({ itemId: 'ghostsheet', requestId: 'too-early', at: Date.UTC(2026, 9, 24, 9, 59) }))).toEqual({ kind: 'out-of-season' });
      // 1 November 11:59 UTC is still 31 October in UTC-12; 12:00 is 1 November everywhere.
      expect(await s.purchase(f.proof, f.device, buy({ itemId: 'ghostsheet', requestId: 'late', at: Date.UTC(2026, 10, 1, 11, 59) }))).toMatchObject({ kind: 'ok' });
      expect(await s.purchase(f.proof, f.device, buy({ itemId: 'neckbolts', requestId: 'too-late', at: Date.UTC(2026, 10, 1, 12) }))).toEqual({ kind: 'out-of-season' });
    });

    it('never charges an owned item again, under a new request id or another catalogue version', async () => {
      const { f, fund } = await make(), s = f.store.shop, l = f.store.ledger, me = f.proof.accountId;
      await withProfile(f, f.proof, f.device, 'p1');
      await fund(me, 'p1', 500);
      await s.purchase(f.proof, f.device, buy());
      expect(await s.purchase(f.proof, f.device, buy({ requestId: 'r2' }))).toEqual({ kind: 'owned' });
      expect(await s.purchase(f.proof, f.device, buy({ requestId: 'r3', quoteVersion: CATALOGUE_VERSION + 1 }))).toEqual({ kind: 'stale', version: CATALOGUE_VERSION });
      expect((await l.entries(me)).filter(e => e.source === 'purchase')).toHaveLength(1);
      expect(await l.balance(me, 'p1')).toMatchObject({ gold: 500 - CAP_PRICE });
    });

    it('owns per profile: another profile of the account buys the same item', async () => {
      const { f, fund } = await make(), s = f.store.shop, me = f.proof.accountId;
      await withProfile(f, f.proof, f.device, 'p1', 'p2');
      await fund(me, 'p1', 100);
      await fund(me, 'p2', 100);
      expect(await s.purchase(f.proof, f.device, buy())).toMatchObject({ kind: 'ok' });
      expect(await s.purchase(f.proof, f.device, buy({ profileId: 'p2', requestId: 'r2' }))).toMatchObject({ kind: 'ok' });
    });

    it('books one of two concurrent purchases of one item, and one booking for one request id sent twice at once', async () => {
      const { f, fund } = await make(), s = f.store.shop, l = f.store.ledger, me = f.proof.accountId;
      await withProfile(f, f.proof, f.device, 'p1');
      await fund(me, 'p1', 500);
      const pair = await Promise.all([s.purchase(f.proof, f.device, buy({ requestId: 'a' })), s.purchase(f.proof, f.device, buy({ requestId: 'b' }))]);
      expect(pair.map(r => r.kind).sort()).toEqual(['ok', 'owned']);
      const same = await Promise.all([s.purchase(f.proof, f.device, buy({ itemId: 'headband:rot', requestId: 'c' })), s.purchase(f.proof, f.device, buy({ itemId: 'headband:rot', requestId: 'c' }))]);
      expect(same[0]).toEqual(same[1]);
      expect(same[0]).toMatchObject({ kind: 'ok' });
      expect((await l.entries(me)).filter(e => e.source === 'purchase')).toHaveLength(2);
      expect(await l.balance(me, 'p1')).toMatchObject({ gold: 500 - 2 * CAP_PRICE });
    });

    it('takes the purchase off the balance a match booking left, and leaves with the account', async () => {
      const { f, fund } = await make(), s = f.store.shop, l = f.store.ledger, me = f.proof.accountId;
      await withProfile(f, f.proof, f.device, 'p1');
      await fund(me, 'p1', 200);
      await s.purchase(f.proof, f.device, buy());
      expect(await l.balance(me, 'p1')).toMatchObject({ gold: 200 - CAP_PRICE });
      await l.deleteAllForAccount(me);
      expect(await l.entries(me)).toEqual([]);
      expect(await l.balance(me, 'p1')).toBeNull();
    });

    // The real settlement path (ticket row, every seat's account, the balance row) against a purchase of the same profile, in
    // whatever order they take the locks: both complete, and the balance carries both.
    it('settles a real ticket while the same profile buys: both book, no deadlock, the balance carries both', async () => {
      const { f, fund } = await make(), s = f.store.shop, m = f.store.matches, l = f.store.ledger, me = f.proof.accountId;
      await withProfile(f, f.proof, f.device, 'p1');
      await fund(me, 'p1', 500);
      await m.issue(f.proof, f.device, ticket('t1', 'bot', 'p1'), limits);
      const [committed, bought] = await Promise.all([m.commit(f.proof, f.device, 't1', input(1, ok('t1'))), s.purchase(f.proof, f.device, buy())]);
      expect(committed).toMatchObject({ kind: 'verdict', verdict: { status: 'accepted' } });
      expect(bought).toMatchObject({ kind: 'ok' });
      expect(await m.read(f.proof, f.device, 't1')).toMatchObject({ status: 'settled' });
      const entries = await l.entries(me), won = entries.filter(e => e.ticketId === 't1');
      expect(won.length).toBeGreaterThan(0);
      expect(entries.filter(e => e.source === 'purchase')).toHaveLength(1);
      const earned = won.reduce((n, e) => n + e.gold, 0);
      expect(earned).toBeGreaterThan(0);
      expect(await l.balance(me, 'p1')).toMatchObject({ gold: 500 + earned - CAP_PRICE });
    });

    // Row locks only exist on PostgreSQL: a booking that holds the profile's balance row (a ticket settling) makes the
    // purchase wait for it, then the purchase reads the booked balance; neither waits on a lock the other holds.
    it.runIf(!!holdBalance)('waits for a booking that holds the balance row and spends what it left', async () => {
      const { f, fund } = await make(), s = f.store.shop, l = f.store.ledger, me = f.proof.accountId;
      await withProfile(f, f.proof, f.device, 'p1');
      await fund(me, 'p1', 50);
      const held = await holdBalance!(me, 'p1');
      let done = false;
      const parked = s.purchase(f.proof, f.device, buy()).then(r => { done = true; return r; });
      try {
        // Release only once the purchase is parked on the lock itself, not after a guessed delay.
        await vi.waitFor(async () => { expect(await held.waiting()).toBe(1); }, { timeout: 10_000, interval: 25 });
        expect(done).toBe(false);
      } finally { await held.release(); }
      expect(await parked).toMatchObject({ kind: 'ok' });
      expect(await l.balance(me, 'p1')).toMatchObject({ gold: 50 + 100 - CAP_PRICE });
    });
  });
}
