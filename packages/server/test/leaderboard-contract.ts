import { expect, it } from 'vitest';
import { LEADERBOARD_TOP, PUBLIC_ID_PATTERN, isLeaderboardReply, type BoardEntryWrite, type LeaderboardReply } from '@wobble/shared';
import { LEADERBOARD_CACHE_MS, leaderboardReader, type LeaderboardStore } from '../src/leaderboard';
import { DEFAULT_LEADERBOARD_CONFIG } from '../src/config';
import { contractSuite } from './contract-guard';
import type { accountHarness } from './account-saves-contract';
import { declared, input, limits, ok, opponent, ticket, withProfile } from './ledger-contract';

// The ranked board (#1333) on memory (leaderboard.test.ts) and PostgreSQL (leaderboard.int.test.ts): who is listed, the
// competition ranks and their tie order, the caller's own position, and that no reply carries an e-mail or an id.
type Harness = Awaited<ReturnType<typeof accountHarness>>;
type Proof = Harness['proof'];
interface Seat { proof: Proof; device: string; email: string; profileId: string }

/** Writes an account's rating directly (memory: the store's seed; PostgreSQL: the row), the way a settled ranked game leaves it. */
export type SeedRating = (f: Harness, accountId: string, rating: number, games: number, at?: number) => Promise<void>;
/** Writes a held (unrated) ranked duel of the account at `at`: a `rating_changes` row without a step, the rating row untouched. */
export type SeedHeld = (f: Harness, accountId: string, at: number) => Promise<void>;

const DAY = 86_400_000;
/** Every listed row carries its account's public id (#2325). */
const PID = expect.stringMatching(PUBLIC_ID_PATTERN) as unknown as string;

const write = (s: Seat, name: string, country = 'DE'): BoardEntryWrite => ({ profileId: s.profileId, name, country, chosen: false });
const harnessSeat = (f: Harness): Seat => ({ proof: f.proof, device: f.device, email: 'one@example.com', profileId: 'prof-one' });

export function leaderboardContract(name: string, make: () => Promise<Harness>, seed: SeedRating, held: SeedHeld): void {
  contractSuite(`1333 ${name} leaderboard contract`, () => {
    /** Another signed-in account `tag` with its own device; its session lives as long as the harness's. */
    async function account(f: Harness, tag: string): Promise<Seat> {
      const now = f.proof.now(), email = `${tag}@example.com`;
      await f.auth.issue({ hash: `grant-${tag}`, email, accountId: null, expiresAt: 10_000_000, requestHash: 'r' }, now);
      const a = (await f.auth.redeem(`grant-${tag}`, { hash: `session-${tag}`, csrfHash: 'csrf', now, idleMs: 10_000_000, absoluteMs: 20_000_000, requestHash: 'r' }))!;
      return { proof: { accountId: a.accountId, sessionHash: `session-${tag}`, now: () => f.proof.now() }, device: await f.store.createDevice(`device-${tag}`), email, profileId: `prof-${tag}` };
    }
    /** An account with a rating and, unless `entry` is null, a published entry named `tag`. */
    async function rated(f: Harness, tag: string, rating: number, games: number, entry: string | null = tag, country = 'DE'): Promise<Seat> {
      const s = await account(f, tag);
      await seed(f, s.proof.accountId, rating, games);
      if (entry !== null) await f.store.boardEntries.publish(s.proof, s.device, write(s, entry, country));
      return s;
    }
    /** Uncached (`ttlMs` 0): every read ranks, so a write shows on the next read. The cache has its own cases below. */
    const read = (f: Harness, s: Seat) => leaderboardReader(f.store.leaderboard, 0).read(s.proof, s.device);
    /** The store with a count of its rankings. */
    const counted = (store: LeaderboardStore) => {
      const c = { rankings: 0, store: { listed: () => { c.rankings++; return store.listed(); }, own: store.own.bind(store) } as LeaderboardStore };
      return c;
    };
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
      await f.store.boardEntries.setVisibility(hidden.proof, hidden.device, 'private');
      // An entry without a rating, and a hide-me row without a published entry: neither is listed.
      const unrated = await account(f, 'unrated');
      await f.store.boardEntries.publish(unrated.proof, unrated.device, write(unrated, 'unrated'));
      const hiddenOnly = await rated(f, 'hiddenonly', 1400, 3, null);
      await f.store.boardEntries.setVisibility(hiddenOnly.proof, hiddenOnly.device, 'private');

      const board = await read(f, me);
      expect(isLeaderboardReply(board)).toBe(true);
      expect(board.top).toEqual([{ rank: 1, name: 'listed', country: 'DE', rating: 1100, games: 4, provisional: true, you: false, publicId: PID }]);
      expect(board.me).toEqual({ state: 'unrated' });
      expect((await read(f, listed)).me).toEqual({ state: 'listed', row: { rank: 1, name: 'listed', country: 'DE', rating: 1100, games: 4, provisional: true, you: true, publicId: PID } });
      expect((await read(f, noEntry)).me).toEqual({ state: 'no-entry', rating: 1300, games: 2, provisional: true });
      expect((await read(f, hidden)).me).toEqual({ state: 'hidden', rating: 1200, games: 12, provisional: false });
      expect((await read(f, hiddenOnly)).me).toEqual({ state: 'hidden', rating: 1400, games: 3, provisional: true });
      expect((await read(f, unrated)).me).toEqual({ state: 'unrated' });
      // AC-3: hiding keeps the rating; turning hide-me off lists the account again with it.
      expect(await f.store.ratings.read(hidden.proof, hidden.device)).toEqual({ rating: 1200, games: 12 });
      await f.store.boardEntries.setVisibility(hidden.proof, hidden.device, 'public');
      expect(names(await read(f, me))).toEqual(['hidden', 'listed']);
      leaksNothing(board, [me, listed, noEntry, hidden, unrated, hiddenOnly]);
    });

    it('answers an empty board with top [] and the caller\'s own state, never listed', async () => {
      const f = await make(), me = harnessSeat(f);
      expect(await read(f, me)).toEqual({ top: [], me: { state: 'unrated' }, asOf: f.proof.now(), activeDays: 30, regional: [] });
      await seed(f, me.proof.accountId, 1000, 1);
      expect((await read(f, me)).me).toEqual({ state: 'no-entry', rating: 1000, games: 1, provisional: true });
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
      expect(board.top.filter(r => r.you)).toEqual([{ rank: 2, name: 'Me', country: 'XX', rating: 1050, games: 11, provisional: false, you: true, publicId: PID }]);
      expect(board.me).toEqual({ state: 'listed', row: board.top[1] });
    });

    it('gives the caller outside the top 100 its real rank; hidden and entry-less accounts above it do not count', async () => {
      const f = await make(), me = harnessSeat(f);
      for (let i = 0; i < LEADERBOARD_TOP + 1; i++) await rated(f, `p${i}`, 2000 - i, 15);
      const hidden = await rated(f, 'hiddenhigh', 5000, 15);
      await f.store.boardEntries.setVisibility(hidden.proof, hidden.device, 'private');
      await rated(f, 'entryless', 4000, 15, null);
      await seed(f, me.proof.accountId, 1000, 15);
      await f.store.boardEntries.publish(me.proof, me.device, write(me, 'Me'));

      const board = await read(f, me);
      expect(board.top).toHaveLength(LEADERBOARD_TOP);
      expect(board.top[0]).toMatchObject({ rank: 1, name: 'p0' });
      expect(board.top.at(-1)).toMatchObject({ rank: 100, name: 'p99' });
      expect(board.top.some(r => r.you)).toBe(false);
      expect(board.me).toEqual({ state: 'listed', row: { rank: 102, name: 'Me', country: 'DE', rating: 1000, games: 15, provisional: false, you: true, publicId: PID } });
      expect(isLeaderboardReply(board)).toBe(true);
    });

    it('AC-1 shows a ranked match settled at t by t+59 s: both seats with their new ratings', async () => {
      const f = await make(), m = f.store.matches, me = harnessSeat(f), cached = leaderboardReader(f.store.leaderboard);
      await withProfile(f, f.proof, f.device, 'p1');
      const b = await opponent(f, 'guest-lb', 'p2');
      await f.store.boardEntries.publish(f.proof, f.device, write(me, 'Seat A'));
      await f.store.boardEntries.publish(b.proof, b.device, { profileId: 'p2', name: 'Seat B', country: 'FR', chosen: false });
      expect((await cached.read(me.proof, me.device)).top).toEqual([]);
      await m.issueRanked({ proof: f.proof, device: f.device, profileId: 'p1', declared }, { proof: b.proof, device: b.device, profileId: 'p2', declared },
        { ...ticket('lb1', 'online', 'p1'), ranked: true }, 200, limits);
      const t = f.proof.now();
      await m.commit(f.proof, f.device, 'lb1', input(1, ok('lb1', 'online')));
      await m.commit(b.proof, b.device, 'lb1', input(1, ok('lb1', 'online')));
      expect(await m.read(f.proof, f.device, 'lb1')).toMatchObject({ status: 'settled', ranked: true });
      f.advance(59_000);
      const board = await cached.read(me.proof, me.device);
      expect(board.asOf).toBe(t + 59_000);
      expect(board.top.map(r => [r.rank, r.name, r.rating, r.games])).toEqual([[1, 'Seat A', 1020, 1], [2, 'Seat B', 980, 1]]);
      expect(board.me).toMatchObject({ state: 'listed', row: { rank: 1, you: true } });
    });

    it('AC-5 shows the name and flag of the entry the account published last; its rating stays', async () => {
      const f = await make(), me = harnessSeat(f);
      const s = await rated(f, 'switcher', 1100, 6);
      await f.store.boardEntries.publish(s.proof, s.device, { profileId: 'prof-second', name: 'Second', country: 'JP', chosen: true });
      expect((await read(f, me)).top).toEqual([{ rank: 1, name: 'Second', country: 'JP', rating: 1100, games: 6, provisional: true, you: false, publicId: PID }]);
    });

    it('1699 AC-1 AC-11 lists and ranks only accounts with a ranked duel in the last 30 days; the 30th day still counts', async () => {
      const f = await make(), me = harnessSeat(f), now = f.proof.now();
      const idle = await rated(f, 'idle', 1500, 12);
      await seed(f, idle.proof.accountId, 1500, 12, now - 30 * DAY - 1);
      const edge = await rated(f, 'edge', 1200, 12);
      await seed(f, edge.proof.accountId, 1200, 12, now - 30 * DAY);
      await rated(f, 'fresh', 1100, 12);

      const board = await read(f, me);
      expect(board.top.map(r => [r.rank, r.name])).toEqual([[1, 'edge'], [2, 'fresh']]);
      expect(board.activeDays).toBe(30);
      expect((await read(f, edge)).me).toMatchObject({ state: 'listed', row: { rank: 1, name: 'edge' } });
      const own = await read(f, idle);
      expect(own.me).toEqual({ state: 'inactive', rating: 1500, games: 12, provisional: false, hidden: false });
      expect(own.top.some(r => r.you || r.name === 'idle')).toBe(false);
      expect(isLeaderboardReply(own)).toBe(true);
      // After the next ranked duel the account is listed again with the kept rating.
      await seed(f, idle.proof.accountId, 1500, 13);
      expect((await read(f, idle)).me).toMatchObject({ state: 'listed', row: { rank: 1, name: 'idle', rating: 1500 } });
    });

    it('1699 AC-1 a held (unrated) ranked duel keeps the account active', async () => {
      const f = await make(), me = harnessSeat(f), now = f.proof.now();
      const s = await rated(f, 'held', 1200, 12);
      await seed(f, s.proof.accountId, 1200, 12, now - 40 * DAY);
      expect((await read(f, me)).top).toEqual([]);
      await held(f, s.proof.accountId, now - DAY);
      expect(names(await read(f, me))).toEqual(['held']);
      expect((await read(f, s)).me).toMatchObject({ state: 'listed', row: { name: 'held' } });
    });

    it('1699 AC-11 inactive outranks hidden and no-entry, and says whether the account is hidden', async () => {
      const f = await make(), old = f.proof.now() - 31 * DAY;
      const hidden = await rated(f, 'hidden', 1200, 3);
      await f.store.boardEntries.setVisibility(hidden.proof, hidden.device, 'private');
      await seed(f, hidden.proof.accountId, 1200, 3, old);
      const entryless = await rated(f, 'entryless', 1100, 12, null);
      await seed(f, entryless.proof.accountId, 1100, 12, old);
      expect((await read(f, hidden)).me).toEqual({ state: 'inactive', rating: 1200, games: 3, provisional: true, hidden: true });
      expect((await read(f, entryless)).me).toEqual({ state: 'inactive', rating: 1100, games: 12, provisional: false, hidden: false });
    });

    it('1699 measures activity at the time of the ranking and takes the window from the configuration', async () => {
      const f = await make(), me = harnessSeat(f);
      const s = await rated(f, 'week', 1200, 12);
      await seed(f, s.proof.accountId, 1200, 12, f.proof.now() - 8 * DAY);
      const short = await leaderboardReader(f.store.leaderboard, 0, { ...DEFAULT_LEADERBOARD_CONFIG, activeDays: 7 }).read(me.proof, me.device);
      expect([short.top, short.activeDays]).toEqual([[], 7]);
      expect(names(await read(f, me))).toEqual(['week']);
    });

    /** The regional boards of `s` as `[scope, region, [rank, name]...]`, read with `cfg` (uncached). */
    const regions = async (f: Harness, s: Seat, cfg: Partial<typeof DEFAULT_LEADERBOARD_CONFIG>) =>
      (await leaderboardReader(f.store.leaderboard, 0, { ...DEFAULT_LEADERBOARD_CONFIG, ...cfg }).read(s.proof, s.device)).regional;
    const ranked = (b: { top: { rank: number; name: string }[] }) => b.top.map(r => [r.rank, r.name]);

    it('1699 S2 AC-2 AC-3 AC-7 opens a regional board only above its own threshold; hidden and inactive accounts do not count, provisional ones do', async () => {
      const f = await make(), cfg = { countryThreshold: 2, continentThreshold: 3 };
      const de1 = await rated(f, 'de1', 1300, 12, 'de1', 'DE');
      await rated(f, 'de2', 1200, 3, 'de2', 'DE');
      await rated(f, 'at1', 1250, 12, 'at1', 'AT');
      await rated(f, 'fr1', 1100, 12, 'fr1', 'FR');
      const hid = await rated(f, 'hid', 1400, 12, 'hid', 'DE');
      await f.store.boardEntries.setVisibility(hid.proof, hid.device, 'private');
      const idle = await rated(f, 'idle', 1500, 12, 'idle', 'DE');
      await seed(f, idle.proof.accountId, 1500, 12, f.proof.now() - 31 * DAY);

      // DE: 2 active listed accounts (not above 2): no country board. EU: 4 (above 3).
      const mine = await regions(f, de1, cfg);
      expect(mine.map(b => [b.scope, b.region])).toEqual([['continent', 'EU']]);
      expect(ranked(mine[0]!)).toEqual([[1, 'de1'], [2, 'at1'], [3, 'de2'], [4, 'fr1']]);
      expect(mine[0]!.me).toMatchObject({ state: 'listed', row: { rank: 1, name: 'de1', you: true } });

      await rated(f, 'de3', 1000, 12, 'de3', 'DE');
      const both = await regions(f, de1, cfg);
      expect(both.map(b => [b.scope, b.region])).toEqual([['continent', 'EU'], ['country', 'DE']]);
      expect(ranked(both[1]!)).toEqual([[1, 'de1'], [2, 'de2'], [3, 'de3']]);
      expect(both[1]!.top[1]).toMatchObject({ provisional: true });
      // A hidden and an inactive caller still see their region's boards, with their own state and not in the list.
      for (const [s, state] of [[hid, 'hidden'], [idle, 'inactive']] as const) {
        const theirs = await regions(f, s, cfg);
        expect(theirs.map(b => [b.scope, b.region, b.me.state])).toEqual([['continent', 'EU', state], ['country', 'DE', state]]);
        expect(theirs.flatMap(b => b.top.map(r => r.name))).not.toContain(s === hid ? 'hid' : 'idle');
      }
    });

    it('1699 S2 AC-4 AC-6 shows only the caller\'s own regions; no flag or no entry: Global only', async () => {
      const f = await make(), open = { countryThreshold: 0, continentThreshold: 0 };
      await rated(f, 'de1', 1300, 12, 'de1', 'DE');
      const fr = await rated(f, 'fr1', 1100, 12, 'fr1', 'FR');
      const xx = await rated(f, 'xx1', 1200, 12, 'xx1', 'XX');
      const theirs = await regions(f, fr, open);
      expect(theirs.map(b => [b.scope, b.region, ranked(b)])).toEqual([['continent', 'EU', [[1, 'de1'], [2, 'fr1']]], ['country', 'FR', [[1, 'fr1']]]]);
      expect(await regions(f, xx, open)).toEqual([]);
      expect(await regions(f, harnessSeat(f), open)).toEqual([]);
    });

    it('1699 S2 S3 AC-13 an accepted country change moves the caller to the new region\'s boards on the next ranking', async () => {
      const f = await make(), open = { countryThreshold: 0, continentThreshold: 0 };
      const s = await rated(f, 'mover', 1300, 12, 'mover', 'DE');
      expect((await regions(f, s, open)).map(b => [b.scope, b.region])).toEqual([['continent', 'EU'], ['country', 'DE']]);
      // A ranked account's change is accepted once and locks the next one for 30 days (S3, AC-12).
      expect((await f.store.boardEntries.publish(s.proof, s.device, write(s, 'mover', 'JP'))).countryChangeAt).toBe(f.proof.now() + 30 * DAY);
      const moved = await regions(f, s, open);
      expect(moved.map(b => [b.scope, b.region, ranked(b)])).toEqual([['continent', 'AS', [[1, 'mover']]], ['country', 'JP', [[1, 'mover']]]]);
      // A refused change moves nothing: the caller stays on the boards of the accepted country.
      await expect(f.store.boardEntries.publish(s.proof, s.device, write(s, 'mover', 'FR'))).rejects.toMatchObject({ code: 'country-locked' });
      expect((await regions(f, s, open)).map(b => [b.scope, b.region])).toEqual([['continent', 'AS'], ['country', 'JP']]);
      expect(isLeaderboardReply(await leaderboardReader(f.store.leaderboard, 0, { ...DEFAULT_LEADERBOARD_CONFIG, ...open }).read(s.proof, s.device))).toBe(true);
    });

    it('refuses a caller without a live session, like every account read', async () => {
      const f = await make();
      const c = counted(f.store.leaderboard);
      await expect(leaderboardReader(c.store).read({ ...f.proof, sessionHash: 'nope' }, f.device)).rejects.toMatchObject({ code: 'unauthorized' });
      expect(c.rankings).toBe(0);
    });

    it('1411 AC-1 ranks once per 30 s window for every caller, concurrent reads included; the next window ranks again', async () => {
      const f = await make(), me = harnessSeat(f), c = counted(f.store.leaderboard), board = leaderboardReader(c.store);
      const other = await rated(f, 'other', 1100, 3);
      await Promise.all([board.read(me.proof, me.device), board.read(other.proof, other.device), board.read(me.proof, me.device)]);
      f.advance(LEADERBOARD_CACHE_MS - 1);
      expect((await board.read(other.proof, other.device)).me).toMatchObject({ state: 'listed', row: { name: 'other', you: true } });
      expect(c.rankings).toBe(1);
      f.advance(1);
      await board.read(me.proof, me.device);
      expect(c.rankings).toBe(2);
    });

    it('1411 AC-2 AC-3 a rating, a hide-me and a deletion of another account show by the end of the window, not before', async () => {
      const f = await make(), me = harnessSeat(f), board = leaderboardReader(f.store.leaderboard);
      const climber = await rated(f, 'climber', 1000, 3);
      const hider = await rated(f, 'hider', 1100, 3);
      const gone = await rated(f, 'gone', 1200, 3);
      const view = async () => (await board.read(me.proof, me.device)).top.map(r => [r.rank, r.name, r.rating]);
      expect(await view()).toEqual([[1, 'gone', 1200], [2, 'hider', 1100], [3, 'climber', 1000]]);
      await seed(f, climber.proof.accountId, 1300, 4);
      await f.store.boardEntries.setVisibility(hider.proof, hider.device, 'private');
      await f.store.boardEntries.deleteAllForAccount(gone.proof.accountId);
      f.advance(LEADERBOARD_CACHE_MS - 1);
      expect(await view()).toEqual([[1, 'gone', 1200], [2, 'hider', 1100], [3, 'climber', 1000]]);
      f.advance(1);
      expect(await view()).toEqual([[1, 'climber', 1300]]);
    });

    it('1411 builds `me` from the caller\'s own live state in the cached order, never from another caller\'s read', async () => {
      const f = await make(), board = leaderboardReader(f.store.leaderboard);
      const a = await rated(f, 'ann', 1300, 12), b = await rated(f, 'ben', 1200, 12), c = await rated(f, 'cid', 1100, 12);
      expect((await board.read(a.proof, a.device)).me).toMatchObject({ state: 'listed', row: { rank: 1, name: 'ann', you: true } });
      const ben = await board.read(b.proof, b.device);
      expect(ben.me).toEqual({ state: 'listed', row: { rank: 2, name: 'ben', country: 'DE', rating: 1200, games: 12, provisional: false, you: true, publicId: PID } });
      expect(ben.top.map(r => [r.name, r.you])).toEqual([['ann', false], ['ben', true], ['cid', false]]);
      // An own change shows at once to its owner, placed among the others as cached; nobody else's read moves.
      await f.store.boardEntries.setVisibility(b.proof, b.device, 'private');
      const hidden = await board.read(b.proof, b.device);
      expect(hidden.me).toEqual({ state: 'hidden', rating: 1200, games: 12, provisional: false });
      expect(hidden.top.map(r => [r.rank, r.name])).toEqual([[1, 'ann'], [2, 'cid']]);
      await seed(f, c.proof.accountId, 1400, 13);
      expect((await board.read(c.proof, c.device)).top.map(r => [r.rank, r.name, r.you])).toEqual([[1, 'cid', true], [2, 'ann', false], [3, 'ben', false]]);
      expect((await board.read(a.proof, a.device)).top.map(r => [r.rank, r.name])).toEqual([[1, 'ann'], [2, 'ben'], [3, 'cid']]);
    });
  });
}
