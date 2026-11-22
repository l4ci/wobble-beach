import { expect, it } from 'vitest';
import { LEADERBOARD_TOP, isLeaderboardReply, type BoardEntryWrite, type LeaderboardReply } from '@wobble/shared';
import { contractSuite } from './contract-guard';
import type { accountHarness } from './account-saves-contract';
import { declared, input, limits, ok, opponent, ticket, withProfile } from './ledger-contract';

// The ranked board (#1333) on memory (leaderboard.test.ts) and PostgreSQL (leaderboard.int.test.ts): who is listed, the
// competition ranks and their tie order, the caller's own position, and that no reply carries an e-mail or an id.
type Harness = Awaited<ReturnType<typeof accountHarness>>;
type Proof = Harness['proof'];
interface Seat { proof: Proof; device: string; email: string; profileId: string }

/** Writes an account's rating directly (memory: the store's seed; PostgreSQL: the row), the way a settled ranked game leaves it. */
export type SeedRating = (f: Harness, accountId: string, rating: number, games: number) => Promise<void>;
/** Marks an account's deletion as pending, as the deletion store does before it purges. */
export type FenceAccount = (accountId: string) => Promise<void>;

const write = (s: Seat, name: string, country = 'DE'): BoardEntryWrite => ({ profileId: s.profileId, name, country, chosen: false });
const harnessSeat = (f: Harness): Seat => ({ proof: f.proof, device: f.device, email: 'one@example.com', profileId: 'prof-one' });

export function leaderboardContract(name: string, make: () => Promise<Harness>, seed: SeedRating, fence?: FenceAccount): void {
  contractSuite(`1333 ${name} leaderboard contract`, () => {
    /** Another signed-in account `tag` with its own device; its session lives as long as the harness's. */
    async function account(f: Harness, tag: string): Promise<Seat> {
      const now = f.proof.now(), email = `${tag}@example.com`;
      await f.auth.issue({ hash: `grant-${tag}`, email, accountId: null, expiresAt: 10_000_000, requestHash: 'r' }, now);
      const a = (await f.auth.redeem(`grant-${tag}`, { hash: `session-${tag}`, csrfHash: 'csrf', now, idleMs: 10_000_000, absoluteMs: 20_000_000, requestHash: 'r' }))!;
      return { proof: { accountId: a.accountId, sessionHash: `session-${tag}`, now: () => f.proof.now() }, device: await f.store.createDevice(`device-${tag}`), email, profileId: `prof-${tag}` };
    }
    /** An account with a rating and, unless `entry` is null, a published entry named `tag`. */
    async function rated(f: Harness, tag: string, rating: number, games: number, entry: string | null = tag): Promise<Seat> {
      const s = await account(f, tag);
      await seed(f, s.proof.accountId, rating, games);
      if (entry !== null) await f.store.boardEntries.publish(s.proof, s.device, write(s, entry));
      return s;
    }
    const read = (f: Harness, s: Seat) => f.store.leaderboard.read(s.proof, s.device);
    const names = (b: LeaderboardReply) => b.top.map(r => r.name);
    /** Nothing in the serialised reply names an e-mail, an account id or a profile id of any seat. */
    const leaksNothing = (b: LeaderboardReply, seats: Seat[]) => {
      const json = JSON.stringify(b);
      for (const s of seats) for (const secret of [s.email, s.proof.accountId, s.profileId]) expect(json, secret).not.toContain(secret);
    };

    it('AC-3 AC-4 lists only accounts with a rating, a published entry and hide-me off; the caller reads its own state', async () => {
      const f = await make(), me = harnessSeat(f);
      const listed = await rated(f, 'listed', 1100, 4);
      const noEntry = await rated(f, 'noentry', 1300, 2, null);
      const hidden = await rated(f, 'hidden', 1200, 12);
      await f.store.boardEntries.setHidden(hidden.proof, hidden.device, true);
      // An entry without a rating, and a hide-me row without a published entry: neither is listed.
      const unrated = await account(f, 'unrated');
      await f.store.boardEntries.publish(unrated.proof, unrated.device, write(unrated, 'unrated'));
      const hiddenOnly = await rated(f, 'hiddenonly', 1400, 3, null);
      await f.store.boardEntries.setHidden(hiddenOnly.proof, hiddenOnly.device, true);

      const board = await read(f, me);
      expect(isLeaderboardReply(board)).toBe(true);
      expect(board.top).toEqual([{ rank: 1, name: 'listed', country: 'DE', rating: 1100, games: 4, provisional: true, you: false }]);
      expect(board.me).toEqual({ state: 'unrated' });
      expect((await read(f, listed)).me).toEqual({ state: 'listed', row: { rank: 1, name: 'listed', country: 'DE', rating: 1100, games: 4, provisional: true, you: true } });
      expect((await read(f, noEntry)).me).toEqual({ state: 'no-entry', rating: 1300, games: 2 });
      expect((await read(f, hidden)).me).toEqual({ state: 'hidden', rating: 1200, games: 12 });
      expect((await read(f, hiddenOnly)).me).toEqual({ state: 'hidden', rating: 1400, games: 3 });
      expect((await read(f, unrated)).me).toEqual({ state: 'unrated' });
      // AC-3: hiding keeps the rating; turning hide-me off lists the account again with it.
      expect(await f.store.ratings.read(hidden.proof, hidden.device)).toEqual({ rating: 1200, games: 12 });
      await f.store.boardEntries.setHidden(hidden.proof, hidden.device, false);
      expect(names(await read(f, me))).toEqual(['hidden', 'listed']);
      leaksNothing(board, [me, listed, noEntry, hidden, unrated, hiddenOnly]);
    });

    it('answers an empty board with top [] and the caller\'s own state, never listed', async () => {
      const f = await make(), me = harnessSeat(f);
      expect(await read(f, me)).toEqual({ top: [], me: { state: 'unrated' }, asOf: f.proof.now() });
      await seed(f, me.proof.accountId, 1000, 1);
      expect((await read(f, me)).me).toEqual({ state: 'no-entry', rating: 1000, games: 1 });
    });

    it('ranks competition-style on the rating; equal ratings order by games desc, then by the entry\'s update time', async () => {
      const f = await make(), me = harnessSeat(f);
      await rated(f, 'top', 1300, 30);
      await rated(f, 'few', 1200, 5);
      await rated(f, 'manyfirst', 1200, 12);
      f.advance(10);
      await rated(f, 'manylate', 1200, 12);
      f.advance(10);
      await rated(f, 'manylater', 1200, 12);
      await rated(f, 'low', 900, 40);

      const board = await read(f, me);
      expect(board.top.map(r => [r.rank, r.name])).toEqual([[1, 'top'], [2, 'manyfirst'], [2, 'manylate'], [2, 'manylater'], [2, 'few'], [6, 'low']]);
      expect(board.top.map(r => r.provisional)).toEqual([false, false, false, false, true, false]);
    });

    it('gives the caller in the top 100 the same row as in `top`, marked you; nobody else is marked', async () => {
      const f = await make(), me = harnessSeat(f);
      await rated(f, 'above', 1100, 3);
      await seed(f, me.proof.accountId, 1050, 11);
      await f.store.boardEntries.publish(me.proof, me.device, write(me, 'Me', 'XX'));
      await rated(f, 'below', 1000, 3);
      const board = await read(f, me);
      expect(board.top.filter(r => r.you)).toEqual([{ rank: 2, name: 'Me', country: 'XX', rating: 1050, games: 11, provisional: false, you: true }]);
      expect(board.me).toEqual({ state: 'listed', row: board.top[1] });
    });

    it('gives the caller outside the top 100 its real rank; hidden and entry-less accounts above it do not count', async () => {
      const f = await make(), me = harnessSeat(f);
      for (let i = 0; i < LEADERBOARD_TOP + 1; i++) await rated(f, `p${i}`, 2000 - i, 15);
      const hidden = await rated(f, 'hiddenhigh', 5000, 15);
      await f.store.boardEntries.setHidden(hidden.proof, hidden.device, true);
      await rated(f, 'entryless', 4000, 15, null);
      await seed(f, me.proof.accountId, 1000, 15);
      await f.store.boardEntries.publish(me.proof, me.device, write(me, 'Me'));

      const board = await read(f, me);
      expect(board.top).toHaveLength(LEADERBOARD_TOP);
      expect(board.top[0]).toMatchObject({ rank: 1, name: 'p0' });
      expect(board.top.at(-1)).toMatchObject({ rank: 100, name: 'p99' });
      expect(board.top.some(r => r.you)).toBe(false);
      expect(board.me).toEqual({ state: 'listed', row: { rank: 102, name: 'Me', country: 'DE', rating: 1000, games: 15, provisional: false, you: true } });
      expect(isLeaderboardReply(board)).toBe(true);
    });

    it('AC-1 shows a ranked match settled at t by t+59 s: both seats with their new ratings', async () => {
      const f = await make(), m = f.store.matches, me = harnessSeat(f);
      await withProfile(f, f.proof, f.device, 'p1');
      const b = await opponent(f, 'guest-lb', 'p2');
      await f.store.boardEntries.publish(f.proof, f.device, write(me, 'Seat A'));
      await f.store.boardEntries.publish(b.proof, b.device, { profileId: 'p2', name: 'Seat B', country: 'FR', chosen: false });
      expect((await read(f, me)).top).toEqual([]);
      await m.issueRanked({ proof: f.proof, device: f.device, profileId: 'p1', declared }, { proof: b.proof, device: b.device, profileId: 'p2', declared },
        { ...ticket('lb1', 'online', 'p1'), ranked: true }, 200, limits);
      const t = f.proof.now();
      await m.commit(f.proof, f.device, 'lb1', input(1, ok('lb1', 'online')));
      await m.commit(b.proof, b.device, 'lb1', input(1, ok('lb1', 'online')));
      expect(await m.read(f.proof, f.device, 'lb1')).toMatchObject({ status: 'settled', ranked: true });
      f.advance(59_000);
      const board = await read(f, me);
      expect(board.asOf).toBe(t + 59_000);
      expect(board.top.map(r => [r.rank, r.name, r.rating, r.games])).toEqual([[1, 'Seat A', 1020, 1], [2, 'Seat B', 980, 1]]);
      expect(board.me).toMatchObject({ state: 'listed', row: { rank: 1, you: true } });
    });

    it('AC-5 shows the name and flag of the entry the account published last; its rating stays', async () => {
      const f = await make(), me = harnessSeat(f);
      const s = await rated(f, 'switcher', 1100, 6);
      await f.store.boardEntries.publish(s.proof, s.device, { profileId: 'prof-second', name: 'Second', country: 'JP', chosen: true });
      expect((await read(f, me)).top).toEqual([{ rank: 1, name: 'Second', country: 'JP', rating: 1100, games: 6, provisional: true, you: false }]);
    });

    it.runIf(!!fence)('does not list an account whose deletion is pending', async () => {
      const f = await make(), me = harnessSeat(f);
      const gone = await rated(f, 'gone', 1100, 3);
      await rated(f, 'stays', 1000, 3);
      await fence!(gone.proof.accountId);
      expect((await read(f, me)).top.map(r => [r.rank, r.name])).toEqual([[1, 'stays']]);
    });

    it('refuses a caller without a live session, like every account read', async () => {
      const f = await make();
      await expect(f.store.leaderboard.read({ ...f.proof, sessionHash: 'nope' }, f.device)).rejects.toMatchObject({ code: 'unauthorized' });
    });
  });
}
