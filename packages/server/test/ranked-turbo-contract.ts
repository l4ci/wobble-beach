import { expect, it } from 'vitest';
import { RANKED_RULES, type BoardEntryWrite, type RankedMode } from '@wobble/shared';
import { leaderboardReader } from '../src/leaderboard';
import { publicProfileReader } from '../src/public-profile';
import type { StoredTicket } from '../src/match-store';
import { contractSuite } from './contract-guard';
import type { accountHarness } from './account-saves-contract';
import { declared, input, limits, ok, opponent, ticket, withProfile } from './ledger-contract';

// Ranked Classic and Ranked Turbo (#2926) on memory (ranked-turbo.test.ts) and PostgreSQL (ranked-turbo.int.test.ts): each mode
// keeps its own rating, rank and activity, and the mode of a result is the stored ticket's.
type Harness = Awaited<ReturnType<typeof accountHarness>>;
interface Seat { proof: Harness['proof']; device: string }

export interface TurboSeeds {
  /** The account's rating of `mode` as a settled game at `at` leaves it. */
  rating(f: Harness, accountId: string, mode: RankedMode, rating: number, games: number, at: number): Promise<void>;
  /** The store's own step for a held ranked ticket `t`. */
  hold(f: Harness, t: StoredTicket, at: number): Promise<void>;
  publicIdOf(f: Harness, accountId: string): Promise<string>;
}

const DAY = 86_400_000;
const rulesOf = (mode: RankedMode) => ({ ...RANKED_RULES, turbo: mode === 'turbo' });

export function rankedTurboContract(name: string, make: () => Promise<Harness>, seeds: TurboSeeds): void {
  contractSuite(`2926 ${name} ranked modes contract`, () => {
    /** The harness account and a second one, both with a profile. */
    async function pair(f: Harness): Promise<[Seat, Seat]> {
      await withProfile(f, f.proof, f.device, 'p1');
      return [{ proof: f.proof, device: f.device }, await opponent(f, 'guest-turbo', 'p2')];
    }
    /** Seat 0 wins a ranked ticket of `mode`: both logs agree. */
    async function play(f: Harness, [a, b]: [Seat, Seat], id: string, mode: RankedMode): Promise<void> {
      const m = f.store.matches;
      expect(await m.issueRanked({ proof: a.proof, device: a.device, profileId: 'p1', declared }, { proof: b.proof, device: b.device, profileId: 'p2', declared },
        { ...ticket(id, 'online', 'p1'), rules: rulesOf(mode), ranked: true }, 200, limits)).toMatchObject({ kind: 'ok' });
      await m.commit(a.proof, a.device, id, input(1, ok(id, 'online')));
      await m.commit(b.proof, b.device, id, input(1, ok(id, 'online')));
      expect(await m.read(a.proof, a.device, id)).toMatchObject({ status: 'settled', ranked: true });
    }
    const ratings = async (f: Harness, s: Seat) => [await f.store.ratings.read(s.proof, s.device, 'classic'), await f.store.ratings.read(s.proof, s.device, 'turbo')];
    const publish = (f: Harness, s: Seat, entry: string, profileId = 'p1', country = 'DE') =>
      f.store.boardEntries.publish(s.proof, s.device, { profileId, name: entry, country, chosen: false } satisfies BoardEntryWrite);
    const board = (f: Harness, s: Seat, mode: RankedMode) => leaderboardReader(f.store.leaderboard, 0).read(s.proof, s.device, mode);

    it('AC-2 AC-3 a result changes only the rating of its ticket\'s mode; Turbo starts at 1000 without a rating before it', async () => {
      const f = await make(), seats = await pair(f), [a, b] = seats;
      await play(f, seats, 'c1', 'classic');
      expect(await ratings(f, a)).toEqual([{ rating: 1020, games: 1 }, null]);
      expect(await ratings(f, b)).toEqual([{ rating: 980, games: 1 }, null]);
      await play(f, seats, 't1', 'turbo');
      await play(f, seats, 't2', 'turbo');
      expect(await ratings(f, a)).toEqual([{ rating: 1020, games: 1 }, { rating: 1038, games: 2 }]);
      expect(await ratings(f, b)).toEqual([{ rating: 980, games: 1 }, { rating: 962, games: 2 }]);
      await play(f, seats, 'c2', 'classic');
      expect(await ratings(f, a)).toEqual([{ rating: 1038, games: 2 }, { rating: 1038, games: 2 }]);
      expect(await f.store.ratings.change(a.proof, a.device, 't1')).toEqual({ kind: 'rated', before: 1000, after: 1020, games: 1 });
      expect(await f.store.ratings.change(a.proof, a.device, 'c2')).toEqual({ kind: 'rated', before: 1020, after: 1038, games: 2 });
    });

    it('AC-4 each mode has its own board, order and own position', async () => {
      const f = await make(), [a, b] = await pair(f), now = f.proof.now();
      await publish(f, a, 'Ann'); await publish(f, b, 'Ben', 'p2', 'FR');
      await seeds.rating(f, a.proof.accountId, 'classic', 1200, 12, now);
      await seeds.rating(f, b.proof.accountId, 'classic', 1100, 12, now);
      expect(await board(f, a, 'turbo')).toMatchObject({ top: [], me: { state: 'unrated' } });
      await seeds.rating(f, a.proof.accountId, 'turbo', 990, 2, now);
      await seeds.rating(f, b.proof.accountId, 'turbo', 1010, 2, now);
      expect((await board(f, a, 'classic')).top.map(r => [r.rank, r.name, r.rating, r.provisional])).toEqual([[1, 'Ann', 1200, false], [2, 'Ben', 1100, false]]);
      const turbo = await board(f, a, 'turbo');
      expect(turbo.top.map(r => [r.rank, r.name, r.rating, r.provisional])).toEqual([[1, 'Ben', 1010, true], [2, 'Ann', 990, true]]);
      expect(turbo.me).toMatchObject({ state: 'listed', row: { rank: 2, rating: 990, you: true } });
    });

    it('a duel in one mode never keeps the other rank active, rated or held', async () => {
      const f = await make(), seats = await pair(f), [a, b] = seats, now = f.proof.now(), old = now - 40 * DAY;
      await publish(f, a, 'Ann'); await publish(f, b, 'Ben', 'p2');
      const held = (id: string, mode: RankedMode) => seeds.hold(f, { id, accountId: a.proof.accountId, opponentAccountId: b.proof.accountId, rules: rulesOf(mode) } as StoredTicket, now);
      await play(f, seats, 't1', 'turbo');
      await seeds.rating(f, a.proof.accountId, 'classic', 1200, 12, old);
      expect((await board(f, a, 'classic')).me).toEqual({ state: 'inactive', rating: 1200, games: 12, provisional: false, hidden: false });
      expect((await board(f, a, 'turbo')).me).toMatchObject({ state: 'listed' });
      await held('ht', 'turbo');
      expect((await board(f, a, 'classic')).me).toMatchObject({ state: 'inactive' });
      await held('hc', 'classic');
      expect((await board(f, a, 'classic')).me).toMatchObject({ state: 'listed', row: { rating: 1200 } });
    });

    it('an old Turbo rank is inactive on its own; only a held Turbo duel brings it back', async () => {
      const f = await make(), [a, b] = await pair(f), now = f.proof.now();
      await publish(f, a, 'Ann');
      await seeds.rating(f, a.proof.accountId, 'classic', 1200, 12, now);
      await seeds.rating(f, a.proof.accountId, 'turbo', 1300, 3, now - 40 * DAY);
      const hold = (id: string, mode: RankedMode) => seeds.hold(f, { id, accountId: a.proof.accountId, opponentAccountId: b.proof.accountId, rules: rulesOf(mode) } as StoredTicket, now);
      await hold('hc', 'classic');
      expect((await board(f, a, 'turbo')).me).toEqual({ state: 'inactive', rating: 1300, games: 3, provisional: true, hidden: false });
      expect((await board(f, a, 'classic')).me).toMatchObject({ state: 'listed' });
      await hold('ht', 'turbo');
      expect((await board(f, a, 'turbo')).me).toMatchObject({ state: 'listed', row: { rating: 1300 } });
      expect(await ratings(f, a)).toEqual([{ rating: 1200, games: 12 }, { rating: 1300, games: 3 }]);
    });

    it('AC-8 one hide-me setting takes the player off both boards; both ratings stay', async () => {
      const f = await make(), [a, b] = await pair(f), now = f.proof.now();
      await publish(f, a, 'Ann'); await publish(f, b, 'Ben', 'p2');
      for (const mode of ['classic', 'turbo'] as const) for (const s of [a, b]) await seeds.rating(f, s.proof.accountId, mode, mode === 'turbo' ? 1300 : 1200, 12, now);
      await f.store.boardEntries.setVisibility(a.proof, a.device, 'private');
      for (const mode of ['classic', 'turbo'] as const) {
        expect((await board(f, b, mode)).top.map(r => r.name), mode).toEqual(['Ben']);
        expect((await board(f, a, mode)).me, mode).toEqual({ state: 'hidden', rating: mode === 'turbo' ? 1300 : 1200, games: 12, provisional: false });
      }
    });

    it('AC-8 deleting the account\'s ratings removes both modes and their steps; the other seat keeps its own', async () => {
      const f = await make(), seats = await pair(f), [a, b] = seats;
      await play(f, seats, 'c1', 'classic'); await play(f, seats, 't1', 'turbo');
      await f.store.ratings.deleteAllForAccount(a.proof.accountId);
      expect(await ratings(f, a)).toEqual([null, null]);
      for (const id of ['c1', 't1']) expect(await f.store.ratings.change(a.proof, a.device, id), id).toBeNull();
      expect(await ratings(f, b)).toEqual([{ rating: 980, games: 1 }, { rating: 980, games: 1 }]);
    });

    it('AC-5 the public profile reads both ranks, each from its own board; without the switch it has no Turbo field', async () => {
      const f = await make(), [a, b] = await pair(f), now = f.proof.now();
      await publish(f, a, 'Ann'); await publish(f, b, 'Ben', 'p2');
      await seeds.rating(f, a.proof.accountId, 'classic', 1200, 12, now);
      await seeds.rating(f, b.proof.accountId, 'classic', 1100, 12, now);
      await seeds.rating(f, a.proof.accountId, 'turbo', 990, 2, now);
      await seeds.rating(f, b.proof.accountId, 'turbo', 1010, 2, now);
      const id = await seeds.publicIdOf(f, a.proof.accountId), ranks = leaderboardReader(f.store.leaderboard, 0);
      const read = async (turbo: boolean) => (await publicProfileReader(f.store.publicProfiles, ranks, 0, undefined, turbo).read(now, id))!.profile;
      expect(await read(true)).toMatchObject({ rating: 1200, provisional: false, rank: 1, turbo: { rating: 990, provisional: true, rank: 2 } });
      const off = await read(false);
      expect(off).toMatchObject({ rating: 1200, provisional: false, rank: 1 });
      expect(off).not.toHaveProperty('turbo');
    });

    it('a player with only a Turbo duel is ranked for the country rule: the second change is locked', async () => {
      const f = await make(), seats = await pair(f), [a] = seats;
      await publish(f, a, 'Ann');
      await play(f, seats, 't1', 'turbo');
      expect((await publish(f, a, 'Ann', 'p1', 'JP')).countryChangeAt).toBe(f.proof.now() + 30 * DAY);
      await expect(publish(f, a, 'Ann', 'p1', 'FR')).rejects.toMatchObject({ code: 'country-locked' });
    });
  });
}
