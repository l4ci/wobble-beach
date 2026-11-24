import { expect, it } from 'vitest';
import { CATALOGUE_VERSION } from '@wobble/shared/match';
import { contractSuite } from './contract-guard';
import type { accountHarness } from './account-saves-contract';
import type { ClaimInput } from '../src/achievement-claims';

// Achievement claims (#1409) booked in the shadow ledger: one `achievement` receipt per (achievement, tier) with the gold of the
// shared tier table, once the profile's stored documents reach the tier. Runs on memory (achievement-claims.test.ts) and
// PostgreSQL (achievement-claims.int.test.ts).
type Harness = Awaited<ReturnType<typeof accountHarness>>;

export const AT = Date.UTC(2026, 6, 1, 12);
const claim = (over: Partial<ClaimInput> = {}): ClaimInput => ({ profileId: 'p1', id: 'games', tier: 1, requestId: 'r1', at: AT, ...over });
// Five permanent paid cosmetics (`wardrobeOwned` counts each): wardrobe tier 1.
const FIVE_PAID = ['cap:rot', 'cap:gelb', 'sunglasses:gelb', 'headband:rot', 'spacesuit'];

/** Stores the account's collection: live profiles `ids` (inventory `inventory`) and, when given, the stats document of `p1`. */
export async function withDocs(f: Harness, opts: { ids?: string[]; stats?: Record<string, unknown>; inventory?: string[] } = {}): Promise<void> {
  const { ids = ['p1'], stats, inventory = [] } = opts;
  const read = await f.store.accounts.read(f.proof, f.device);
  const docs = [
    ...ids.map(id => ({ key: `profile:${id}` as const, body: { id, name: 'A', color: 'Orange', ball: 'standard', ballEquipmentVersion: 2, country: '', skin: {}, inventory }, updatedAt: 100 })),
    ...(stats ? [{ key: 'stats:p1' as const, body: stats, updatedAt: 100 }] : []),
  ];
  await f.store.accounts.select(f.proof, f.device, { local: docs, accountRevision: read.account?.revision ?? 0, deviceRevision: read.device.revision, choice: 'local' }, { maxDocs: 100, maxBytes: 1_000_000 });
}

export function achievementClaimContract(name: string, make: () => Promise<Harness>): void {
  contractSuite(`1409 ${name} achievement claim contract`, () => {
    it('books one achievement receipt per tier with the table gold; a repeat of the request id answers the same and books nothing', async () => {
      const f = await make(), s = f.store.achievements, l = f.store.ledger, me = f.proof.accountId;
      await withDocs(f, { stats: { games: 60 } });
      const first = await s.claim(f.proof, f.device, claim());
      expect(first).toEqual({ kind: 'ok', claim: { requestId: 'r1', profileId: 'p1', id: 'games', tier: 1, gold: 20, bookedAt: AT } });
      expect(await s.claim(f.proof, f.device, claim({ at: AT + 5000 }))).toEqual(first);
      expect(await s.claim(f.proof, f.device, claim({ tier: 2, requestId: 'r2' }))).toMatchObject({ kind: 'ok', claim: { tier: 2, gold: 50 } });
      expect((await l.entries(me)).filter(e => e.source === 'achievement')).toEqual([
        expect.objectContaining({ ticketId: 'achievement:games:1', requestId: 'r1', profileId: 'p1', gold: 20, xp: 0, bookedAt: AT }),
        expect.objectContaining({ ticketId: 'achievement:games:2', requestId: 'r2', profileId: 'p1', gold: 50, xp: 0 }),
      ]);
      // Gold and gold earned, as the client's `applyAward`; the balance row is created by the first claim.
      expect(await l.balance(me, 'p1')).toEqual({ gold: 70, xp: 0, goldEarned: 70, rewardStreak: 0, rewardLevel: 1 });
    });

    it('books a claimed tier once: under a new request id it is refused as claimed', async () => {
      const f = await make(), s = f.store.achievements, l = f.store.ledger, me = f.proof.accountId;
      await withDocs(f, { stats: { games: 60 } });
      await s.claim(f.proof, f.device, claim());
      expect(await s.claim(f.proof, f.device, claim({ requestId: 'r2' }))).toEqual({ kind: 'claimed' });
      expect((await l.entries(me)).filter(e => e.source === 'achievement')).toHaveLength(1);
      expect(await l.balance(me, 'p1')).toMatchObject({ gold: 20 });
    });

    it('refuses a tier the stored statistics do not reach, and every tier without a stats document; nothing is booked', async () => {
      const f = await make(), s = f.store.achievements, l = f.store.ledger, me = f.proof.accountId;
      await withDocs(f, { ids: ['p1', 'p2'], stats: { games: 49 } });
      expect(await s.claim(f.proof, f.device, claim({ tier: 2 }))).toEqual({ kind: 'unreached' });
      expect(await s.claim(f.proof, f.device, claim({ profileId: 'p2', requestId: 'r2' }))).toEqual({ kind: 'unreached' });
      expect(await l.entries(me)).toEqual([]);
      expect(await l.balance(me, 'p1')).toBeNull();
    });

    it('refuses an unknown achievement, a tier it does not have, an unknown profile and a reused request id; nothing is booked', async () => {
      const f = await make(), s = f.store.achievements, l = f.store.ledger, me = f.proof.accountId;
      await withDocs(f, { stats: { games: 2000, wins: 600 } });
      expect(await s.claim(f.proof, f.device, claim({ id: 'nosuch' }))).toEqual({ kind: 'unknown-tier' });
      expect(await s.claim(f.proof, f.device, claim({ tier: 5 }))).toEqual({ kind: 'unknown-tier' });
      expect(await s.claim(f.proof, f.device, claim({ tier: 0 }))).toEqual({ kind: 'unknown-tier' });
      expect(await s.claim(f.proof, f.device, claim({ profileId: 'ghost' }))).toEqual({ kind: 'unknown-profile' });
      expect(await l.entries(me)).toEqual([]);
      await s.claim(f.proof, f.device, claim());
      expect(await s.claim(f.proof, f.device, claim({ tier: 2 }))).toEqual({ kind: 'request-reused' });
      expect(await s.claim(f.proof, f.device, claim({ id: 'wins' }))).toEqual({ kind: 'request-reused' });
      expect((await l.entries(me)).filter(e => e.source === 'achievement')).toHaveLength(1);
    });

    it('shares the request index with purchases: a claim and a purchase never take each other\'s request id, and claimed gold buys', async () => {
      const f = await make(), s = f.store.achievements, l = f.store.ledger, me = f.proof.accountId;
      await withDocs(f, { stats: { games: 60 } });
      await s.claim(f.proof, f.device, claim());
      await s.claim(f.proof, f.device, claim({ tier: 2, requestId: 'r2' }));
      const buy = (requestId: string) => f.store.shop.purchase(f.proof, f.device, { profileId: 'p1', itemId: 'cap:rot', quoteVersion: CATALOGUE_VERSION, requestId, at: AT });
      expect(await buy('r1')).toEqual({ kind: 'request-reused' });
      expect(await buy('b1')).toMatchObject({ kind: 'ok', purchase: { price: 60 } });
      expect(await s.claim(f.proof, f.device, claim({ id: 'wins', requestId: 'b1' }))).toEqual({ kind: 'request-reused' });
      expect(await l.balance(me, 'p1')).toMatchObject({ gold: 70 - 60, goldEarned: 70 });
    });

    it('pays a hidden achievement its one tier at the hidden gold, and refuses an unpaid achievement', async () => {
      const f = await make(), s = f.store.achievements, l = f.store.ledger, me = f.proof.accountId;
      await withDocs(f, { stats: { secret: { sun: 10 }, goldEarned: 600 } });
      expect(await s.claim(f.proof, f.device, claim({ id: 'sun' }))).toMatchObject({ kind: 'ok', claim: { id: 'sun', tier: 1, gold: 50 } });
      expect(await s.claim(f.proof, f.device, claim({ id: 'goldearned', requestId: 'r2' }))).toEqual({ kind: 'unpaid' });
      expect((await l.entries(me)).filter(e => e.source === 'achievement').map(e => e.ticketId)).toEqual(['achievement:sun:1']);
    });

    it('reads an inventory achievement from the stored profile inventory', async () => {
      const f = await make(), s = f.store.achievements;
      await withDocs(f, { stats: { games: 0 }, inventory: FIVE_PAID.slice(0, 4) });
      expect(await s.claim(f.proof, f.device, claim({ id: 'wardrobe' }))).toEqual({ kind: 'unreached' });
      await withDocs(f, { stats: { games: 0 }, inventory: FIVE_PAID });
      expect(await s.claim(f.proof, f.device, claim({ id: 'wardrobe', requestId: 'r2' }))).toMatchObject({ kind: 'ok', claim: { tier: 1, gold: 20 } });
    });

    it('books one of two concurrent claims of one tier, and one booking for one request id sent twice at once', async () => {
      const f = await make(), s = f.store.achievements, l = f.store.ledger, me = f.proof.accountId;
      await withDocs(f, { stats: { games: 60 } });
      const pair = await Promise.all([s.claim(f.proof, f.device, claim({ requestId: 'a' })), s.claim(f.proof, f.device, claim({ requestId: 'b' }))]);
      expect(pair.map(r => r.kind).sort()).toEqual(['claimed', 'ok']);
      const same = await Promise.all([s.claim(f.proof, f.device, claim({ tier: 2, requestId: 'c' })), s.claim(f.proof, f.device, claim({ tier: 2, requestId: 'c' }))]);
      expect(same[0]).toEqual(same[1]);
      expect(same[0]).toMatchObject({ kind: 'ok' });
      expect((await l.entries(me)).filter(e => e.source === 'achievement')).toHaveLength(2);
      expect(await l.balance(me, 'p1')).toMatchObject({ gold: 70 });
    });

    it('leaves with the account', async () => {
      const f = await make(), s = f.store.achievements, l = f.store.ledger, me = f.proof.accountId;
      await withDocs(f, { stats: { games: 60 } });
      await s.claim(f.proof, f.device, claim());
      await l.deleteAllForAccount(me);
      expect(await l.entries(me)).toEqual([]);
      expect(await l.balance(me, 'p1')).toBeNull();
    });
  });
}
