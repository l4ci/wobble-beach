import { expect, it } from 'vitest';
import type { AuthStore } from '../src/auth-store';
import type { DocStore } from '../src/store';
import { DEFAULT_ACCOUNT_SAVE_LIMITS as saveLimits, type AccountProof } from '../src/account-save-store';
import { DEFAULT_REFERRAL_CONFIG } from '../src/config';
import { DeletionPendingError } from '../src/deletion-store';
import { input, limits, ok, ticket } from './ledger-contract';
import { profileBody } from './quest-fixtures';
import { contractSuite } from './contract-guard';
import { CAREER_OPPONENTS } from '../../../src/data/career';

/**
 * The referral payout (#1703) on memory (referral.test.ts) and PostgreSQL (referral.int.test.ts), #1820: a pending deletion
 * (#1665) of either side books nothing, and the reward rows carry the settlement's booking time, not the store's clock.
 */
export interface PayoutRig {
  /** A store with the economy switch on and no epoch opened yet. */
  store: DocStore; auth: AuthStore;
  /** Moves the store's own clock (memory); PostgreSQL's store has none. */
  setClock(at: number): void;
}

const DAY = 86_400_000, GOLD = DEFAULT_REFERRAL_CONFIG.gold, GAMES = DEFAULT_REFERRAL_CONFIG.games;
const T0 = Date.UTC(2026, 10, 3);   // a Tuesday: no weekend factor
const journal = { read: async () => [], append: async () => {} };

export function referralPayoutContract(name: string, make: () => Promise<PayoutRig>): void {
  contractSuite(`1820 ${name} referral payout fence and booking time`, () => {
    async function setup() {
      const { store, auth, setClock } = await make();
      store.accounts.bindSessionCheck?.(auth.isSessionLive!.bind(auth));
      if (auth.memoryDeletion) store.deletions.bindAuth?.(auth.memoryDeletion);
      await store.cutover.open(T0 - 10_000);
      let serial = 0, tickets = 0;
      const devices = new Map<string, string>();
      const account = async (): Promise<AccountProof> => {
        const n = ++serial;
        await auth.issue({ hash: `grant-${n}`, email: `p${n}@example.com`, accountId: null, expiresAt: T0 + 1e12, requestHash: 'r' }, T0);
        const a = (await auth.redeem(`grant-${n}`, { hash: `session-${n}`, csrfHash: 'csrf', now: T0, idleMs: 1e12, absoluteMs: 1e12, requestHash: 'r' }))!;
        return { accountId: a.accountId, sessionHash: `session-${n}`, now: () => T0 };
      };
      const device = (): Promise<string> => store.createDevice(`device-${++serial}`);
      const link = async (proof: AccountProof, dev: string, ids: string[]): Promise<void> => {
        const read = await store.accounts.read(proof, dev);
        const local = ids.map(id => ({ key: `profile:${id}` as const, body: profileBody(id), updatedAt: T0 }));
        await store.accounts.select(proof, dev, { local, accountRevision: read.account?.revision ?? 0, deviceRevision: read.device.revision, choice: 'local' }, saveLimits);
        devices.set(proof.accountId, dev);
      };
      /** The invitee, bound to the inviter's code at T0; the inviter has a linked profile `a1` unless `inviterProfile` is false. */
      const bound = async (inviterProfile = true) => {
        const inviter = await account(), guest = await device(), invitee = await account();
        if (inviterProfile) await link(inviter, await device(), ['a1']);
        expect(await store.referrals.setPending(guest, await store.referrals.code(inviter.accountId), T0)).toBe('stored');
        await link(invitee, guest, ['p1']);
        return { inviter, invitee };
      };
      /** Settles one bot ticket of the invitee at `at` (a career match against `career` when given), with the store's clock a day later. */
      const play = async (proof: AccountProof, at: number, career?: string): Promise<void> => {
        const dev = devices.get(proof.accountId)!, id = `t${++tickets}`;
        setClock(at + DAY);
        expect(await store.matches.issue(proof, dev, { ...ticket(id, 'bot', 'p1'), issuedAt: at - 1000, expiresAt: at + 1e7, ...(career ? { career } : {}) }, limits)).toMatchObject({ kind: 'ok' });
        await store.matches.commit(proof, dev, id, input(1, ok(id), { now: at }));
      };
      /** Halts the real deletion path after its fence: the account's deletion stays pending. */
      const fence = async (proof: AccountProof): Promise<void> => {
        expect(await auth.issueDeletion(`delete-${proof.accountId}`, proof, T0 + DAY)).not.toBeNull();
        const halted = store.deletions.delete(proof, `delete-${proof.accountId}`, journal, { beforePurge: async () => { throw new Error('halt after fence'); } });
        await expect(halted).rejects.toBeInstanceOf(DeletionPendingError);
      };
      const referralRows = async (accountId: string) => (await store.ledger.entries(accountId)).filter(e => e.source === 'referral');
      return { store, link, device, bound, play, fence, referralRows, deviceOf: (proof: AccountProof) => devices.get(proof.accountId)! };
    }

    it.each([false, true])('1865 hides referral names when hidden or pending deletion, just like invitation (paid: %s)', async paid => {
      const r = await setup(), { inviter, invitee } = await r.bound();
      if (paid) for (let i = 1; i <= GAMES; i++) await r.play(invitee, T0 + i * 1000);
      const device = r.deviceOf(invitee), code = await r.store.referrals.code(invitee.accountId);
      await r.store.boardEntries.publish(invitee, device, { profileId: 'p1', name: 'Kim', country: 'DE', chosen: true });
      expect(await r.store.referrals.list(inviter.accountId)).toMatchObject([{ name: 'Kim' }]);
      await r.store.boardEntries.setVisibility(invitee, device, 'private');
      expect(await r.store.referrals.invitation(code, null, T0)).toMatchObject({ name: null });
      expect(await r.store.referrals.list(inviter.accountId)).toMatchObject([{ name: null, paid }]);
      await r.store.boardEntries.setVisibility(invitee, device, 'public');
      expect(await r.store.referrals.list(inviter.accountId)).toMatchObject([{ name: 'Kim' }]);
      await r.fence(invitee);
      expect(await r.store.referrals.invitation(code, null, T0)).toMatchObject({ name: null });
      expect(await r.store.referrals.list(inviter.accountId)).toMatchObject([{ name: null, paid }]);
    });

    it('books the reward rows of both sides at the settlement time of the counted match', async () => {
      const r = await setup(), { inviter, invitee } = await r.bound();
      for (let i = 1; i <= GAMES; i++) await r.play(invitee, T0 + i * 1000);
      const at = T0 + GAMES * 1000;
      expect(await r.referralRows(inviter.accountId)).toMatchObject([{ gold: GOLD, bookedAt: at }]);
      expect(await r.referralRows(invitee.accountId)).toMatchObject([{ gold: GOLD, bookedAt: at }]);
    });

    it('2239 the counted match pays the referral last in its closing: after its match, streak and career rows, in both stores', async () => {
      const r = await setup(), { invitee } = await r.bound();
      for (let i = 1; i < GAMES; i++) await r.play(invitee, T0 + i * 1000);
      await r.play(invitee, T0 + GAMES * 1000, CAREER_OPPONENTS[0]!.id);
      const sources = (await r.store.ledger.entries(invitee.accountId)).map(e => e.source);
      // The counted match's own booking (its match row and the streak bonus of the third win), its career gold, then the reward.
      expect(sources.slice(sources.lastIndexOf('match'))).toEqual(['match', 'streak', 'career', 'referral']);
    });

    it('books nothing when the inviter deletion is pending at the counted match', async () => {
      const r = await setup(), { inviter, invitee } = await r.bound();
      for (let i = 1; i < GAMES; i++) await r.play(invitee, T0 + i * 1000);
      await r.fence(inviter);
      await r.play(invitee, T0 + GAMES * 1000);
      expect(await r.store.referrals.payoutIfDue(invitee.accountId, T0 + GAMES * 1000)).toBe(false);
      expect(await r.referralRows(inviter.accountId)).toEqual([]);
      expect(await r.referralRows(invitee.accountId)).toEqual([]);
      expect(await r.store.referrals.list(inviter.accountId)).toMatchObject([{ paid: false }]);
    });

    it('books nothing when the invitee deletion is pending, though the referral is due', async () => {
      // Without an inviter profile the payout waits after the counted match; the profile arrives once the invitee is fenced.
      const r = await setup(), { inviter, invitee } = await r.bound(false);
      for (let i = 1; i <= GAMES; i++) await r.play(invitee, T0 + i * 1000);
      expect(await r.store.referrals.list(inviter.accountId)).toMatchObject([{ games: GAMES, paid: false }]);
      await r.fence(invitee);
      await r.link(inviter, await r.device(), ['a1']);
      expect(await r.store.referrals.payoutIfDue(invitee.accountId, T0 + DAY)).toBe(false);
      expect(await r.referralRows(inviter.accountId)).toEqual([]);
      expect(await r.referralRows(invitee.accountId)).toEqual([]);
      expect(await r.store.referrals.list(inviter.accountId)).toMatchObject([{ paid: false }]);
    });
  });
}
