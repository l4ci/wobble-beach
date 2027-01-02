import { expect, it, vi } from 'vitest';
import { CATALOGUE_VERSION, setPrice } from '@wobble/shared/match';
import { contractSuite } from './contract-guard';
import type { accountHarness } from './account-saves-contract';
import type { PurchaseInput, SetPurchaseInput } from '../src/shop';
import { catalogueItem, setParts } from '../src/catalogue';
import { input, limits, ok, ticket } from './ledger-contract';

// Shop purchases (#1344) booked in the shadow ledger: priced from the sale catalogue, once per request id, never twice per
// item. Runs on memory (shop.test.ts) and PostgreSQL (shop.int.test.ts).
type Harness = Awaited<ReturnType<typeof accountHarness>>;
/** Gives (account, profile) gold and optional XP as a booking would. */
export type Fund = (accountId: string, profileId: string, gold: number, xp?: number) => Promise<void>;

/** 2026-07-01 12:00 UTC: no season anywhere on Earth. */
export const SUMMER = Date.UTC(2026, 6, 1, 12);
// A permanent pebble cap (60 gold) and a Halloween hat (shell, 130 gold, 25–31 October).
export const CAP = 'cap:rot', CAP_PRICE = 60, WITCH = 'witchhat', WITCH_PRICE = 130;
/** 2026-12-15 12:00 UTC: winter everywhere, the season of every set's parts. */
export const WINTER = Date.UTC(2026, 11, 15, 12);
/** The santa set and its parts in set order. */
export const SANTA = 'santa', SANTA_PARTS = ['santahat', 'santabeard', 'santaoutfit'] as const;
/** The set price of `parts` from their single catalogue prices: the client's rule. */
export const setPriceOf = (parts: readonly string[]): number => setPrice(parts.map(id => catalogueItem(id)!.price));
const buySet = (over: Partial<SetPurchaseInput> = {}): SetPurchaseInput =>
  ({ profileId: 'p1', setId: SANTA, quoteVersion: CATALOGUE_VERSION, requestId: 's1', at: WINTER, ...over });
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
      expect(await s.purchase(f.proof, f.device, buy({ itemId: 'spacesuit' }))).toEqual({ kind: 'level', level: 30 });
      expect(await s.purchase(f.proof, f.device, buy({ itemId: WITCH }))).toEqual({ kind: 'out-of-season' });
      expect(await l.balance(me, 'p1')).toEqual(before);
      expect(await l.entries(me)).toHaveLength(entries);
    });

    it.each([
      ['cap:lila', 10, 8100], ['spiky', 20, 36100], ['pirate:lila', 30, 84100],
    ] as const)('buys gated item %s at level %i, refusing one XP below %i without booking', async (itemId, level, xp) => {
      const { f, fund } = await make(), s = f.store.shop, l = f.store.ledger, me = f.proof.accountId;
      await withProfile(f, f.proof, f.device, 'p1');
      await fund(me, 'p1', 5000, xp - 1);
      const before = await l.balance(me, 'p1'), entries = await l.entries(me);
      expect(await s.purchase(f.proof, f.device, buy({ itemId }))).toEqual({ kind: 'level', level });
      expect(await l.balance(me, 'p1')).toEqual(before);
      expect(await l.entries(me)).toEqual(entries);
      await fund(me, 'p1', 0, 1);
      const price = catalogueItem(itemId)!.price;
      const result = await s.purchase(f.proof, f.device, buy({ itemId }));
      expect(result).toEqual({ kind: 'ok', purchase: { requestId: 'r1', profileId: 'p1', itemId, price, bookedAt: SUMMER } });
      expect(await s.purchase(f.proof, f.device, buy({ itemId }))).toEqual(result);
      expect(await l.balance(me, 'p1')).toMatchObject({ gold: 5000 - price, xp });
      expect((await l.entries(me)).filter(e => e.source === 'purchase')).toHaveLength(1);
    });

    it.each([
      ['chef', 10, 8100], ['robinhood', 20, 36100], ['knight', 30, 84100],
    ] as const)('buys gated set %s at level %i, refusing one XP below %i without booking', async (setId, level, xp) => {
      const { f, fund } = await make(), s = f.store.shop, l = f.store.ledger, me = f.proof.accountId;
      await withProfile(f, f.proof, f.device, 'p1');
      await fund(me, 'p1', 5000, xp - 1);
      const before = await l.balance(me, 'p1'), entries = await l.entries(me);
      expect(await s.purchaseSet(f.proof, f.device, buySet({ setId }))).toEqual({ kind: 'level', level });
      expect(await l.balance(me, 'p1')).toEqual(before);
      expect(await l.entries(me)).toEqual(entries);
      await fund(me, 'p1', 0, 1);
      const parts = setParts(setId), price = setPriceOf(parts);
      const result = await s.purchaseSet(f.proof, f.device, buySet({ setId }));
      expect(result).toEqual({ kind: 'ok', purchase: { requestId: 's1', profileId: 'p1', setId, items: parts, price, bookedAt: WINTER } });
      expect(await s.purchaseSet(f.proof, f.device, buySet({ setId }))).toEqual(result);
      expect(await l.balance(me, 'p1')).toMatchObject({ gold: 5000 - price, xp });
      expect((await l.entries(me)).filter(e => e.source === 'purchase').map(e => e.itemId)).toEqual(parts);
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
      // 17 October 10:00 UTC is already 18 October in UTC+14: on sale (#1735: Halloween runs 18 to 31 October).
      expect(await s.purchase(f.proof, f.device, buy({ itemId: WITCH, requestId: 'early', at: Date.UTC(2026, 9, 17, 10) }))).toMatchObject({ kind: 'ok', purchase: { price: WITCH_PRICE } });
      // 17 October 09:59 UTC is 17 October everywhere.
      expect(await s.purchase(f.proof, f.device, buy({ itemId: 'ghostsheet', requestId: 'too-early', at: Date.UTC(2026, 9, 17, 9, 59) }))).toEqual({ kind: 'out-of-season' });
      // The Vampire parts are Halloween parts since catalogue version 12 (#1735): refused in November.
      expect(await s.purchase(f.proof, f.device, buy({ itemId: 'fangs', requestId: 'vampire-late', at: Date.UTC(2026, 10, 15, 12) }))).toEqual({ kind: 'out-of-season' });
      // 1 November 11:59 UTC is still 31 October in UTC-12; 12:00 is 1 November everywhere.
      expect(await s.purchase(f.proof, f.device, buy({ itemId: 'ghostsheet', requestId: 'late', at: Date.UTC(2026, 10, 1, 11, 59) }))).toMatchObject({ kind: 'ok' });
      expect(await s.purchase(f.proof, f.device, buy({ itemId: 'neckbolts', requestId: 'too-late', at: Date.UTC(2026, 10, 1, 12) }))).toEqual({ kind: 'out-of-season' });
    });

    it('sells the ball of a theme week until Sunday has ended in every time zone, then refuses it (#2950)', async () => {
      const { f, fund } = await make(), s = f.store.shop, me = f.proof.accountId;
      await withProfile(f, f.proof, f.device, 'p1');
      await fund(me, 'p1', 1000);
      // 26 April 2027 11:59 UTC is still Sunday 25 April in UTC-12; 12:00 is Monday everywhere.
      expect(await s.purchase(f.proof, f.device, buy({ itemId: 'ball:frogking', requestId: 'monday', at: Date.UTC(2027, 3, 26, 12) }))).toEqual({ kind: 'out-of-season' });
      expect(await s.purchase(f.proof, f.device, buy({ itemId: 'ball:frogking', requestId: 'sunday', at: Date.UTC(2027, 3, 26, 11, 59) }))).toMatchObject({ kind: 'ok', purchase: { price: 110 } });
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

    // #1511: a set purchase books every missing part at the set price, once per request id, in one step.
    it('books every part of a set at the set price in one step; a repeat answers the same and books nothing', async () => {
      const { f, fund } = await make(), s = f.store.shop, l = f.store.ledger, me = f.proof.accountId;
      await withProfile(f, f.proof, f.device, 'p1');
      await fund(me, 'p1', 2000);
      const price = setPriceOf(SANTA_PARTS);
      const first = await s.purchaseSet(f.proof, f.device, buySet());
      expect(first).toEqual({ kind: 'ok', purchase: { requestId: 's1', profileId: 'p1', setId: SANTA, items: [...SANTA_PARTS], price, bookedAt: WINTER } });
      expect(await s.purchaseSet(f.proof, f.device, buySet({ at: WINTER + 5000 }))).toEqual(first);
      const bought = (await l.entries(me)).filter(e => e.source === 'purchase');
      expect(bought.map(e => e.itemId)).toEqual([...SANTA_PARTS]);
      expect(bought.every(e => e.profileId === 'p1' && e.ticketId === null && e.gold < 0 && e.xp === 0 && e.bookedAt === WINTER)).toBe(true);
      expect(bought.reduce((n, e) => n + e.gold, 0)).toBe(-price);
      expect(await l.balance(me, 'p1')).toMatchObject({ gold: 2000 - price });
      expect((await l.profileEconomy(me, 'p1')).owned).toEqual([...SANTA_PARTS]);
    });

    it('charges a partly owned set the set price of its missing parts and adds only those', async () => {
      const { f, fund } = await make(), s = f.store.shop, l = f.store.ledger, me = f.proof.accountId;
      await withProfile(f, f.proof, f.device, 'p1');
      await fund(me, 'p1', 2000);
      const hat = catalogueItem('santahat')!.price;
      expect(await s.purchase(f.proof, f.device, buy({ itemId: 'santahat', requestId: 'r0', at: WINTER }))).toMatchObject({ kind: 'ok' });
      const missing = SANTA_PARTS.slice(1), price = setPriceOf(missing);
      expect(await s.purchaseSet(f.proof, f.device, buySet())).toEqual({ kind: 'ok', purchase: { requestId: 's1', profileId: 'p1', setId: SANTA, items: missing, price, bookedAt: WINTER } });
      expect(await l.balance(me, 'p1')).toMatchObject({ gold: 2000 - hat - price });
      expect((await l.entries(me)).filter(e => e.source === 'purchase').map(e => e.itemId)).toEqual([...SANTA_PARTS]);
    });

    it('refuses a reused request id for another set, profile, item or command and books nothing', async () => {
      const { f, fund } = await make(), s = f.store.shop, l = f.store.ledger, me = f.proof.accountId;
      await withProfile(f, f.proof, f.device, 'p1', 'p2');
      await fund(me, 'p1', 2000);
      await fund(me, 'p2', 2000);
      expect(await s.purchaseSet(f.proof, f.device, buySet())).toMatchObject({ kind: 'ok' });
      expect(await s.purchaseSet(f.proof, f.device, buySet({ setId: 'elf' }))).toEqual({ kind: 'request-reused' });
      expect(await s.purchaseSet(f.proof, f.device, buySet({ profileId: 'p2' }))).toEqual({ kind: 'request-reused' });
      expect(await s.purchase(f.proof, f.device, buy({ itemId: CAP, requestId: 's1', at: WINTER }))).toEqual({ kind: 'request-reused' });
      expect(await s.purchase(f.proof, f.device, buy({ requestId: 'r1', at: WINTER }))).toMatchObject({ kind: 'ok' });
      expect(await s.purchaseSet(f.proof, f.device, buySet({ setId: 'elf', requestId: 'r1' }))).toEqual({ kind: 'request-reused' });
      expect((await l.entries(me)).filter(e => e.source === 'purchase')).toHaveLength(SANTA_PARTS.length + 1);
      expect(await l.balance(me, 'p2')).toMatchObject({ gold: 2000 });
    });

    it('refuses a request id reused across the item and the set route for an item of a set, both directions', async () => {
      const { f, fund } = await make(), s = f.store.shop, l = f.store.ledger, me = f.proof.accountId;
      await withProfile(f, f.proof, f.device, 'p1');
      await fund(me, 'p1', 3000);
      // Set first: its first part sits under the bare id, the others under derived keys.
      expect(await s.purchaseSet(f.proof, f.device, buySet())).toMatchObject({ kind: 'ok' });
      expect(await s.purchase(f.proof, f.device, buy({ itemId: SANTA_PARTS[0], requestId: 's1', at: WINTER }))).toEqual({ kind: 'request-reused' });
      // Item first: an item of a set whose other parts the profile does not own was no one-part set booking.
      expect(await s.purchase(f.proof, f.device, buy({ itemId: 'elfhat', requestId: 'r9', at: WINTER }))).toMatchObject({ kind: 'ok' });
      expect(await s.purchaseSet(f.proof, f.device, buySet({ setId: 'elf', requestId: 'r9' }))).toEqual({ kind: 'request-reused' });
      expect((await l.entries(me)).filter(e => e.source === 'purchase')).toHaveLength(SANTA_PARTS.length + 1);
    });

    it('answers a one-part set booking and an item purchase of that last part alike under one request id (no marker tells them apart)', async () => {
      const { f, fund } = await make(), s = f.store.shop, l = f.store.ledger, me = f.proof.accountId;
      await withProfile(f, f.proof, f.device, 'p1');
      await fund(me, 'p1', 3000);
      for (const [i, part] of SANTA_PARTS.slice(0, -1).entries()) expect(await s.purchase(f.proof, f.device, buy({ itemId: part, requestId: `r${i}`, at: WINTER }))).toMatchObject({ kind: 'ok' });
      const last = SANTA_PARTS[SANTA_PARTS.length - 1]!, price = setPriceOf([last]);
      const set = await s.purchaseSet(f.proof, f.device, buySet());
      expect(set).toEqual({ kind: 'ok', purchase: { requestId: 's1', profileId: 'p1', setId: SANTA, items: [last], price, bookedAt: WINTER } });
      expect(await s.purchase(f.proof, f.device, buy({ itemId: last, requestId: 's1', at: WINTER }))).toEqual({ kind: 'ok', purchase: { requestId: 's1', profileId: 'p1', itemId: last, price, bookedAt: WINTER } });
      expect((await l.entries(me)).filter(e => e.source === 'purchase')).toHaveLength(SANTA_PARTS.length);
    });

    it('refuses a stale quote, an unknown set, an unknown profile, short gold, out of season and a complete set; nothing is booked', async () => {
      const { f, fund } = await make(), s = f.store.shop, l = f.store.ledger, me = f.proof.accountId;
      await withProfile(f, f.proof, f.device, 'p1');
      await fund(me, 'p1', 100);
      const before = await l.balance(me, 'p1'), entries = (await l.entries(me)).length;
      for (const v of [CATALOGUE_VERSION - 1, CATALOGUE_VERSION + 1]) expect(await s.purchaseSet(f.proof, f.device, buySet({ quoteVersion: v }))).toEqual({ kind: 'stale', version: CATALOGUE_VERSION });
      expect(await s.purchaseSet(f.proof, f.device, buySet({ setId: 'nosuchset' }))).toEqual({ kind: 'not-for-sale' });
      expect(await s.purchaseSet(f.proof, f.device, buySet({ profileId: 'ghost' }))).toEqual({ kind: 'unknown-profile' });
      expect(await s.purchaseSet(f.proof, f.device, buySet())).toEqual({ kind: 'short', missing: setPriceOf(SANTA_PARTS) - 100 });
      expect(await s.purchaseSet(f.proof, f.device, buySet({ at: SUMMER }))).toEqual({ kind: 'out-of-season' });
      expect(await l.balance(me, 'p1')).toEqual(before);
      expect(await l.entries(me)).toHaveLength(entries);
      await fund(me, 'p1', 2000);
      expect(await s.purchaseSet(f.proof, f.device, buySet({ setId: 'elf', requestId: 'e1' }))).toMatchObject({ kind: 'ok' });
      const after = await l.balance(me, 'p1'), booked = (await l.entries(me)).length;
      expect(await s.purchaseSet(f.proof, f.device, buySet({ setId: 'elf', requestId: 'e2' }))).toEqual({ kind: 'owned' });
      expect(await l.balance(me, 'p1')).toEqual(after);
      expect(await l.entries(me)).toHaveLength(booked);
    });

    it('books one of two concurrent purchases of one set, and one booking for one request id sent twice at once', async () => {
      const { f, fund } = await make(), s = f.store.shop, l = f.store.ledger, me = f.proof.accountId;
      await withProfile(f, f.proof, f.device, 'p1');
      await fund(me, 'p1', 5000);
      const pair = await Promise.all([s.purchaseSet(f.proof, f.device, buySet({ requestId: 'a' })), s.purchaseSet(f.proof, f.device, buySet({ requestId: 'b' }))]);
      expect(pair.map(r => r.kind).sort()).toEqual(['ok', 'owned']);
      const same = await Promise.all([s.purchaseSet(f.proof, f.device, buySet({ setId: 'elf', requestId: 'c' })), s.purchaseSet(f.proof, f.device, buySet({ setId: 'elf', requestId: 'c' }))]);
      expect(same[0]).toEqual(same[1]);
      expect(same[0]).toMatchObject({ kind: 'ok' });
      expect((await l.entries(me)).filter(e => e.source === 'purchase')).toHaveLength(SANTA_PARTS.length + 2);
      expect(await l.balance(me, 'p1')).toMatchObject({ gold: 5000 - setPriceOf(SANTA_PARTS) - setPriceOf(['elfhat', 'elfoutfit']) });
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
      const entries = await l.entries(me), won = entries.filter(e => e.ticketId === 't1' || (e.profileId === 'p1' && e.source === 'first-win'));
      expect(won.filter(e => e.source === 'first-win')).toMatchObject([{ ticketId: 'first-win', gold: 100 }]);
      expect(won.length).toBeGreaterThan(0);
      expect(entries.filter(e => e.source === 'purchase')).toHaveLength(1);
      const earned = won.reduce((n, e) => n + e.gold, 0);
      expect(earned).toBeGreaterThan(0);
      expect(await l.balance(me, 'p1')).toMatchObject({ gold: 500 + earned - CAP_PRICE });
    });

    // Row locks only exist on PostgreSQL: a booking that holds the profile's balance row (a ticket settling) makes the
    // purchase wait for it, then the purchase reads the booked balance; neither waits on a lock the other holds.
    // PostgreSQL only: memory has no balance row lock to wait for.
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
