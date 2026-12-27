import { expect, it } from 'vitest';
import { PUBLIC_ID_PATTERN, type ProfileLook } from '@wobble/shared';
import { newProfileStats } from '@wobble/shared/match';
import { leaderboardReader } from '../src/leaderboard';
import { publicProfileReader } from '../src/public-profile';
import { DeletionPendingError } from '../src/deletion-store';
import type { AccountProof } from '../src/account-save-store';
import { contractSuite } from './contract-guard';
import type { accountHarness } from './account-saves-contract';

// The public profile read (#2325 T1) on memory (public-profile-store.test.ts) and PostgreSQL (public-profile.int.test.ts): who
// is found by a public id, what the row holds, and that a hidden, unpublished, deleted or pending account reads like an unknown id.
type Harness = Awaited<ReturnType<typeof accountHarness>>;
interface Seat { proof: AccountProof; device: string }

/** Test seeds the stores have no public write for: a rating row and a ledger balance of (account, profile). */
export interface ProfileSeeds {
  rating(f: Harness, accountId: string, rating: number, games: number): Promise<void>;
  xp(f: Harness, accountId: string, profileId: string, xp: number): Promise<void>;
  /** The public id stored for the account; null without a board entry row. */
  publicIdOf(f: Harness, accountId: string): Promise<string | null>;
}

const journal = { read: async () => [], append: async () => {} };

export function publicProfileContract(name: string, make: () => Promise<Harness>, seeds: ProfileSeeds): void {
  contractSuite(`2325 ${name} public profile contract`, () => {
    async function account(f: Harness, tag: string): Promise<Seat> {
      const now = f.proof.now();
      await f.auth.issue({ hash: `grant-${tag}`, email: `${tag}@example.com`, accountId: null, expiresAt: 10_000_000, requestHash: 'r' }, now);
      const a = (await f.auth.redeem(`grant-${tag}`, { hash: `session-${tag}`, csrfHash: 'csrf', now, idleMs: 10_000_000, absoluteMs: 20_000_000, requestHash: 'r' }))!;
      return { proof: { accountId: a.accountId, sessionHash: `session-${tag}`, now: () => f.proof.now() }, device: await f.store.createDevice(`device-${tag}`) };
    }
    const publish = (f: Harness, s: Seat, name: string, country = 'DE', profileId = 'prof-1', look?: ProfileLook) =>
      f.store.boardEntries.publish(s.proof, s.device, { profileId, name, country, chosen: false, ...(look ? { look } : {}) });
    const NO_STATS = { matches: 0, wins: 0, bestStreak: 0, onlineWins: 0, smashes: 0, seconds: 0 };
    const idOf = async (f: Harness, s: Seat) => (await seeds.publicIdOf(f, s.proof.accountId))!;

    it('draws one random public id per entry row and keeps it through publish and hide', async () => {
      const f = await make();
      const a = await account(f, 'ann'), b = await account(f, 'ben');
      await publish(f, a, 'Ann');
      await f.store.boardEntries.setVisibility(b.proof, b.device, 'private');
      const ann = await idOf(f, a), ben = await idOf(f, b);
      expect(ann).toMatch(PUBLIC_ID_PATTERN);
      expect(ben).toMatch(PUBLIC_ID_PATTERN);
      expect(ann).not.toBe(ben);
      for (const secret of [a.proof.accountId, b.proof.accountId, 'prof-1']) expect(ann).not.toContain(secret);
      await publish(f, a, 'Ann Two', 'NL', 'prof-2');
      await f.store.boardEntries.setVisibility(a.proof, a.device, 'private');
      await f.store.boardEntries.setVisibility(a.proof, a.device, 'public');
      expect(await idOf(f, a)).toBe(ann);
    });

    it('reads name, flag, rating and the XP of the published profile by public id', async () => {
      const f = await make();
      const a = await account(f, 'ann');
      await publish(f, a, 'Ann', 'NL', 'prof-a');
      await seeds.xp(f, a.proof.accountId, 'prof-a', 1234);
      await seeds.xp(f, a.proof.accountId, 'prof-other', 99_999);
      expect(await f.store.publicProfiles.read(await idOf(f, a))).toEqual({ accountId: a.proof.accountId, visibility: 'public', name: 'Ann', country: 'NL', xp: 1234, rating: null, turbo: null, look: null, stats: NO_STATS });
      await seeds.rating(f, a.proof.accountId, 1180, 7);
      expect(await f.store.publicProfiles.read(await idOf(f, a))).toMatchObject({ xp: 1234, rating: { rating: 1180, games: 7 } });
    });

    it('keeps the look of the last publish, and none after a publish without one', async () => {
      const f = await make();
      const a = await account(f, 'ann');
      const look = { skin: 'spiky', parts: ['antlers', 'apron'], color: 'Lila', ball: 'ball:swirl' };
      await publish(f, a, 'Ann', 'DE', 'prof-a', look);
      expect((await f.store.publicProfiles.read(await idOf(f, a)))?.look).toEqual(look);
      await publish(f, a, 'Ann', 'DE', 'prof-a');
      expect((await f.store.publicProfiles.read(await idOf(f, a)))?.look).toBeNull();
    });

    it('reads the statistics of the published profile: frozen baseline, nothing of another profile', async () => {
      const f = await make();
      const a = await account(f, 'ann');
      await publish(f, a, 'Ann', 'DE', 'prof-a');
      const stats = { ...newProfileStats(), games: 40, wins: 25, bestStreak: 6, onlineWins: 9, smashes: 120, seconds: 7200 };
      expect(await f.store.achievements.freezeBaseline(a.proof.accountId, 'prof-a', { stats, inventory: [], claims: {}, at: 1 })).toBe(true);
      expect(await f.store.achievements.freezeBaseline(a.proof.accountId, 'prof-b', { stats: { ...stats, games: 999 }, inventory: [], claims: {}, at: 1 })).toBe(true);
      expect((await f.store.publicProfiles.read(await idOf(f, a)))?.stats).toEqual({ matches: 40, wins: 25, bestStreak: 6, onlineWins: 9, smashes: 120, seconds: 7200 });
    });

    it('reads 0 XP for a profile without a ledger balance', async () => {
      const f = await make();
      const a = await account(f, 'ann');
      await publish(f, a, 'Ann');
      expect(await f.store.publicProfiles.read(await idOf(f, a))).toMatchObject({ xp: 0 });
    });

    it('reads a hidden, an unpublished, a deleted and an unknown id alike: null', async () => {
      const f = await make();
      const hidden = await account(f, 'hidden'), bare = await account(f, 'bare'), gone = await account(f, 'gone');
      await publish(f, hidden, 'Hidden');
      await f.store.boardEntries.setVisibility(hidden.proof, hidden.device, 'private');
      await f.store.boardEntries.setVisibility(bare.proof, bare.device, 'public');
      await publish(f, gone, 'Gone');
      const goneId = await idOf(f, gone);
      await f.store.boardEntries.deleteAllForAccount(gone.proof.accountId);
      for (const id of [await idOf(f, hidden), await idOf(f, bare), goneId, 'A'.repeat(22)]) expect(await f.store.publicProfiles.read(id), id).toBeNull();
      expect(await seeds.publicIdOf(f, gone.proof.accountId)).toBeNull();
    });

    it('reads null for an account whose deletion is pending', async () => {
      const f = await make();
      const a = await account(f, 'ann');
      await publish(f, a, 'Ann');
      const id = await idOf(f, a);
      expect(await f.store.publicProfiles.read(id)).not.toBeNull();
      expect(await f.auth.issueDeletion(`delete-${a.proof.accountId}`, a.proof, f.proof.now() + 1_000_000)).not.toBeNull();
      const halted = f.store.deletions.delete(a.proof, `delete-${a.proof.accountId}`, journal, { beforePurge: async () => { throw new Error('halt after fence'); } });
      await expect(halted).rejects.toBeInstanceOf(DeletionPendingError);
      expect(await f.store.publicProfiles.read(id)).toBeNull();
    });

    it('2936 gives a stranger the looks of the public profiles among the asked ids, and nothing but the look', async () => {
      const f = await make();
      const look = (skin: string): ProfileLook => ({ skin, parts: ['antlers'], color: 'Lila', ball: 'ball:swirl' });
      const [open, friends, closed, plain, bare, gone, pending] = await Promise.all(['open', 'friends', 'closed', 'plain', 'bare', 'gone', 'pending'].map(t => account(f, t))) as [Seat, Seat, Seat, Seat, Seat, Seat, Seat];
      for (const s of [open, friends, closed, gone, pending]) await publish(f, s, s.proof.sessionHash.slice(8), 'DE', 'prof-1', look('spiky'));
      await publish(f, plain, 'plain');
      await f.store.boardEntries.setVisibility(friends.proof, friends.device, 'friends');
      await f.store.boardEntries.setVisibility(closed.proof, closed.device, 'private');
      await f.store.boardEntries.setVisibility(bare.proof, bare.device, 'public');
      const ids = await Promise.all([open, friends, closed, plain, bare, gone, pending].map(s => idOf(f, s)));
      await f.store.boardEntries.deleteAllForAccount(gone.proof.accountId);
      expect(await f.auth.issueDeletion(`delete-${pending.proof.accountId}`, pending.proof, f.proof.now() + 1_000_000)).not.toBeNull();
      await expect(f.store.deletions.delete(pending.proof, `delete-${pending.proof.accountId}`, journal, { beforePurge: async () => { throw new Error('halt after fence'); } })).rejects.toBeInstanceOf(DeletionPendingError);

      expect([...await f.store.publicProfiles.strangerLooks([...ids, 'A'.repeat(22)])]).toEqual([[ids[0], look('spiky')]]);
      expect([...await f.store.publicProfiles.strangerLooks([])]).toEqual([]);
      // The rule is the one of the profile itself: whoever has no look here is unknown or friends-only there.
      for (const [i, id] of ids.entries()) expect((await f.store.publicProfiles.read(id))?.visibility ?? null, String(i)).toBe(['public', 'friends', null, 'public', null, null, null][i]);
      await f.store.boardEntries.setVisibility(open.proof, open.device, 'friends');
      expect((await f.store.publicProfiles.strangerLooks(ids)).size).toBe(0);
    });

    it('gives the rank of the global board, shared ranks included, and none to an unlisted account', async () => {
      const f = await make();
      const seats = await Promise.all(['ann', 'ben', 'cid', 'dan'].map(t => account(f, t)));
      const [ann, ben, cid, dan] = seats as [Seat, Seat, Seat, Seat];
      for (const [s, rating] of [[ann, 1300], [ben, 1200], [cid, 1200]] as const) {
        await seeds.rating(f, s.proof.accountId, rating, 12);
        await publish(f, s, s.proof.sessionHash.slice(-3));
      }
      await publish(f, dan, 'dan');
      const profiles = publicProfileReader(f.store.publicProfiles, leaderboardReader(f.store.leaderboard, 0), 0);
      const now = f.proof.now();
      expect((await profiles.read(now, await idOf(f, ann)))?.profile.rank).toBe(1);
      expect((await profiles.read(now, await idOf(f, ben)))?.profile.rank).toBe(2);
      expect((await profiles.read(now, await idOf(f, cid)))?.profile.rank).toBe(2);
      expect((await profiles.read(now, await idOf(f, dan)))?.profile).toMatchObject({ rank: null, rating: null, provisional: false });
    });
  });
}
