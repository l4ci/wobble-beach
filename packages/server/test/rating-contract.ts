import { afterEach, expect, it, vi } from 'vitest';
import { contractSuite } from './contract-guard';
import type { accountHarness } from './account-saves-contract';
import { DEFAULT_ENDINGS } from '../src/match-endings';
import { SWEEP_MAX_FAILURES, type Outcome } from '../src/match-store';
import { V, declared, facts, input, limits, lk, ok, opponent, seatEnd, ticket, withProfile } from './ledger-contract';

// Elo ratings (#1331) through the match store: a ranked ticket that settles with a verified result rates both seats exactly
// once, whatever path closes it; nothing else changes a rating. Runs on memory (rating.test.ts) and PostgreSQL (rating.int.test.ts).
type Harness = Awaited<ReturnType<typeof accountHarness>>;
type Seat = { proof: Harness['proof']; device: string };

/** Holds an account's rating row FOR UPDATE until the returned call lets it go; `make` builds a store whose statements time out quickly. */
export interface RatingTimeout {
  make: () => Promise<Harness>;
  holdRating: (accountId: string) => Promise<() => Promise<void>>;
  /** The same for a ledger balance row (account, profile). */
  holdBalance: (accountId: string, profileId: string) => Promise<() => Promise<void>>;
}
/** Makes every later rating update that involves `accountId` fail with a persistent (not lock-conflict) error. */
export type RatingPoison = (f: Harness, accountId: string) => Promise<void>;
/** A store (`make`) on which `cut` makes every later rating update that involves `accountId` throw `fault()`. */
export interface RatingCut { make: () => Promise<Harness>; cut: (f: Harness, accountId: string, fault: () => Error) => Promise<void> }

/** A ranked ticket `id` of the harness account (seat 0, profile p1) against a fresh second account (seat 1, profile p2). */
async function ranked(f: Harness, id: string, version = V, guest?: Seat): Promise<Seat> {
  if (!guest) await withProfile(f, f.proof, f.device, 'p1');
  const b = guest ?? await opponent(f, `guest-${id}`, 'p2');
  expect(await f.store.matches.issueRanked({ proof: f.proof, device: f.device, profileId: 'p1', declared }, { proof: b.proof, device: b.device, profileId: 'p2', declared },
    { ...ticket(id, 'online', 'p1', version), ranked: true }, 200, limits)).toMatchObject({ kind: 'ok' });
  return b;
}
const ratingOf = (f: Harness, s: Seat) => f.store.ratings.read(s.proof, s.device);
const me = (f: Harness): Seat => ({ proof: f.proof, device: f.device });
/** Another signed-in account (`tag`) with its own device and profile p2, beside the harness's two. */
export async function account(f: Harness, tag: string): Promise<Seat> {
  const now = f.proof.now();
  await f.auth.issue({ hash: `grant-${tag}`, email: `${tag}@example.com`, accountId: null, expiresAt: 1_000_000, requestHash: 'r' }, now);
  const a = (await f.auth.redeem(`grant-${tag}`, { hash: `session-${tag}`, csrfHash: 'csrf', now, idleMs: 100_000, absoluteMs: 200_000, requestHash: 'r' }))!;
  const proof = { accountId: a.accountId, sessionHash: `session-${tag}`, now: () => f.proof.now() }, device = await f.store.createDevice(`device-${tag}`);
  await withProfile(f, proof, device, 'p2');
  return { proof, device };
}

export function ratingContract(name: string, make: () => Promise<Harness>, poison: RatingPoison, cut: RatingCut, timeout?: RatingTimeout): void {
  contractSuite(`1331 ${name} rating contract`, () => {
    afterEach(() => { vi.restoreAllMocks(); });

    it('AC-1 rates both seats of a ranked ticket once when both commit at the same time; repeats change nothing', async () => {
      const f = await make(), m = f.store.matches, b = await ranked(f, 'rk1');
      expect(await ratingOf(f, me(f))).toBeNull();
      await Promise.all([m.commit(f.proof, f.device, 'rk1', input(1, ok('rk1', 'online'))), m.commit(b.proof, b.device, 'rk1', input(1, ok('rk1', 'online')))]);
      expect(await m.read(f.proof, f.device, 'rk1')).toMatchObject({ status: 'settled', ranked: true, result: { winner: 0 } });
      // Both start at 1000 and are provisional (K 40): the expected score is 0.5, so the winner gains 20 and the loser drops 20.
      expect(await ratingOf(f, me(f))).toEqual({ rating: 1020, games: 1 });
      expect(await ratingOf(f, b)).toEqual({ rating: 980, games: 1 });
      await Promise.all([m.commit(f.proof, f.device, 'rk1', input(1, ok('rk1', 'online'))), m.commit(b.proof, b.device, 'rk1', input(1, ok('rk1', 'online'))), m.commit(b.proof, b.device, 'rk1', input(1, null))]);
      await m.status(f.proof, f.device, 'rk1', 500, V, DEFAULT_ENDINGS);
      expect(await m.settleDue(10_000_000, 10, V)).toBe(0);
      expect(await ratingOf(f, me(f))).toEqual({ rating: 1020, games: 1 });
      expect(await ratingOf(f, b)).toEqual({ rating: 980, games: 1 });
    });

    it('AC-1 rates a ranked ticket the sweep and two status reads decide at the same time once (one-receipt)', async () => {
      const f = await make(), m = f.store.matches, b = await ranked(f, 'rk2');
      expect(await m.checkpoint(b.proof, b.device, 'rk2', { tick: 90, digest: lk(1090), now: 250, serverVersion: V }, DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
      await m.commit(f.proof, f.device, 'rk2', input(1, ok('rk2', 'online'), { now: 300 }));
      const due = 300 + 90_000;
      await Promise.all([m.status(f.proof, f.device, 'rk2', due, V, DEFAULT_ENDINGS), m.settleDue(due, 10, V), m.status(b.proof, b.device, 'rk2', due, V, DEFAULT_ENDINGS)]);
      expect(await m.read(f.proof, f.device, 'rk2')).toMatchObject({ status: 'settled', result: { ending: 'one-receipt', winner: 0 } });
      expect(await ratingOf(f, me(f))).toEqual({ rating: 1020, games: 1 });
      expect(await ratingOf(f, b)).toEqual({ rating: 980, games: 1 });
      expect(await m.settleDue(due + 1, 10, V)).toBe(0);
      expect(await ratingOf(f, me(f))).toEqual({ rating: 1020, games: 1 });
    });

    it('AC-1 carries the rating from game to game: a second ranked win of the same account starts from its stored rating', async () => {
      const f = await make(), m = f.store.matches, b = await ranked(f, 'rk3');
      await Promise.all([m.commit(f.proof, f.device, 'rk3', input(1, ok('rk3', 'online'))), m.commit(b.proof, b.device, 'rk3', input(1, ok('rk3', 'online')))]);
      await m.issueRanked({ proof: f.proof, device: f.device, profileId: 'p1', declared }, { proof: b.proof, device: b.device, profileId: 'p2', declared },
        { ...ticket('rk4', 'online', 'p1'), ranked: true }, 200, limits);
      await m.commit(f.proof, f.device, 'rk4', input(2, ok('rk4', 'online')));
      await m.commit(b.proof, b.device, 'rk4', input(2, ok('rk4', 'online')));
      // 1020 against 980, both provisional: expected 0.5573, the winner gains round(40 * 0.4427) = 18.
      expect(await ratingOf(f, me(f))).toEqual({ rating: 1038, games: 2 });
      expect(await ratingOf(f, b)).toEqual({ rating: 962, games: 2 });
    });

    it('AC-2 a void, a rejected or an unranked ticket changes no rating, and each closing is logged', async () => {
      const lines: string[] = [];
      vi.spyOn(console, 'info').mockImplementation((line: unknown) => { lines.push(String(line)); });
      const f = await make(), m = f.store.matches;
      // Void: a ranked ticket of another canonical version.
      const b = await ranked(f, 'rv1', 'sim-0.economy-0');
      expect(await m.commit(f.proof, f.device, 'rv1', input(1, ok('rv1', 'online')))).toEqual({ kind: 'void', reason: 'version' });
      // Unranked: an ordinary online ticket that settles with a verified result.
      await m.issue(f.proof, f.device, ticket('ru1', 'online', 'p1'), limits);
      await m.join(b.proof, b.device, 'ru1', { now: 200, clock: () => 200, version: V, serverVersion: V, profileId: 'p2', declared });
      await m.commit(f.proof, f.device, 'ru1', input(1, ok('ru1', 'online')));
      await m.commit(b.proof, b.device, 'ru1', input(1, ok('ru1', 'online')));
      expect(await m.read(f.proof, f.device, 'ru1')).toMatchObject({ status: 'settled', ranked: false });
      // Rejected: a local ticket whose log did not verify.
      await m.issue(f.proof, f.device, ticket('rr1', 'bot', 'p1'), limits);
      await m.commit(f.proof, f.device, 'rr1', input(1, { ok: false, reason: 'checksum', detail: { ticks: 100, claimed: 1, computed: 2 } }));
      expect(await ratingOf(f, me(f))).toBeNull();
      expect(await ratingOf(f, b)).toBeNull();
      const logged = lines.map(l => JSON.parse(l) as { event: string; ticket: string; why: string }).filter(l => l.event === 'rating-unchanged');
      expect(logged).toEqual([
        { event: 'rating-unchanged', ticket: 'rv1', why: 'void version' },
        { event: 'rating-unchanged', ticket: 'ru1', why: 'unranked' },
        { event: 'rating-unchanged', ticket: 'rr1', why: 'rejected checksum' },
      ]);
      expect(lines.join('\n')).not.toContain(f.proof.accountId);
    });

    // Every reason a ranked ticket can close void with (design 9.4): none rates anyone, each closing logs one rating-unchanged line.
    it('AC-2 every void reason of a ranked ticket changes no rating and logs it: diverged, version, interrupted, simultaneous, unconfirmed', async () => {
      const lines: string[] = [];
      vi.spyOn(console, 'info').mockImplementation((line: unknown) => { lines.push(String(line)); });
      const f = await make(), m = f.store.matches, a = me(f);
      const b = await ranked(f, 'rv-version', 'sim-0.economy-0');
      const status = (s: Seat, id: string, now: number) => m.status(s.proof, s.device, id, now, V, DEFAULT_ENDINGS);
      const checkpoint = (s: Seat, id: string) => m.checkpoint(s.proof, s.device, id, { tick: 90, digest: lk(1090), now: 250, serverVersion: V }, DEFAULT_ENDINGS);
      const unfinished = { ok: true, result: null, end: seatEnd(120) } satisfies Outcome;
      /** Both seats keep polling every minute up to the cap (first evidence, the commit at 300, + 10 min): neither is ever silent, so no rule but R7 decides. */
      const pollToCap = async (id: string): Promise<void> => {
        for (let t = 300 + 60_000; t < 300 + 600_000; t += 60_000) { await status(a, id, t); await status(b, id, t); }
        await status(a, id, 300 + 600_000);
      };

      // version: the ranked ticket's version is not the canonical one; the first commit closes it.
      expect(await m.commit(a.proof, a.device, 'rv-version', input(1, ok('rv-version', 'online')))).toEqual({ kind: 'void', reason: 'version' });

      // diverged: seat 1 confirmed tick 90, seat 0 then sends a log whose state at tick 90 differs; void after the objection time.
      await ranked(f, 'rv-diverged', V, b);
      expect(await m.checkpoint(b.proof, b.device, 'rv-diverged', { tick: 90, digest: lk(5), now: 250, serverVersion: V }, DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
      await m.commit(a.proof, a.device, 'rv-diverged', input(1, unfinished, { now: 300, length: 120 }));
      expect(await m.read(a.proof, a.device, 'rv-diverged')).toMatchObject({ status: 'open', diverged: { tick: 90 } });
      await status(a, 'rv-diverged', 300 + 90_000);

      // interrupted: both seats confirm tick 90, seat 0 sends an unfinished log, both keep polling and never agree: void at the cap.
      await ranked(f, 'rv-interrupted', V, b);
      expect(await checkpoint(b, 'rv-interrupted')).toEqual({ kind: 'ok' });
      await m.commit(a.proof, a.device, 'rv-interrupted', input(1, unfinished, { now: 300, length: 120 }));
      expect(await m.read(a.proof, a.device, 'rv-interrupted')).toMatchObject({ status: 'open', mutual: { tick: 90 } });
      await pollToCap('rv-interrupted');

      // unconfirmed: seat 0 sends a finished log with a long tail (400 - 90 ticks) that seat 1, still polling, never confirms: void at the cap.
      await ranked(f, 'rv-unconfirmed', V, b);
      expect(await checkpoint(b, 'rv-unconfirmed')).toEqual({ kind: 'ok' });
      const done = ok('rv-unconfirmed', 'online');
      if (!done.ok) throw new Error('fixture');
      const long: Outcome = { ok: true, result: { ...done.result!, ticks: 400 }, end: seatEnd(400, { finished: true }) };
      expect(await m.commit(a.proof, a.device, 'rv-unconfirmed', input(1, long, { now: 300, length: 400 }))).toEqual({ kind: 'verdict', verdict: { status: 'pending' } });
      await pollToCap('rv-unconfirmed');

      // simultaneous: both seats send the same unfinished log of a level match (3-3) in which both sides ran out of AFK time at once.
      await ranked(f, 'rv-simultaneous', V, b);
      const level = seatEnd(3000, { at: 60_000, end: { ...facts(3000), evidence: { sets: [0, 0], score: [3, 3], setScores: [] }, lastActive: [100, 100] } });
      expect(await m.commit(a.proof, a.device, 'rv-simultaneous', input(3, { ok: true, result: null, end: level }, { now: 60_000, length: 3000 }))).toEqual({ kind: 'verdict', verdict: { status: 'pending' } });
      await m.commit(b.proof, b.device, 'rv-simultaneous', input(3, null, { now: 61_000, length: 3000 }));

      for (const [id, reason] of [['rv-version', 'version'], ['rv-diverged', 'diverged'], ['rv-interrupted', 'interrupted'], ['rv-unconfirmed', 'unconfirmed'], ['rv-simultaneous', 'simultaneous']] as const)
        expect(await m.read(a.proof, a.device, id), id).toMatchObject({ status: 'void', reason });
      expect(await ratingOf(f, a)).toBeNull();
      expect(await ratingOf(f, b)).toBeNull();
      const logged = lines.map(l => JSON.parse(l) as { event: string; ticket: string; why: string }).filter(l => l.event === 'rating-unchanged');
      expect(logged).toEqual([
        { event: 'rating-unchanged', ticket: 'rv-version', why: 'void version' },
        { event: 'rating-unchanged', ticket: 'rv-diverged', why: 'void diverged' },
        { event: 'rating-unchanged', ticket: 'rv-interrupted', why: 'void interrupted' },
        { event: 'rating-unchanged', ticket: 'rv-unconfirmed', why: 'void unconfirmed' },
        { event: 'rating-unchanged', ticket: 'rv-simultaneous', why: 'void simultaneous' },
      ]);
      expect(lines.join('\n')).not.toContain(f.proof.accountId);
    });

    // #1332 (D1 on #88): a ranked seat outlasted past the reconnect window loses, judged from the log verified up to the quit, also at 0:0.
    it('1332 AC-1 a ranked seat outlasted at 0:0 after a mutual checkpoint loses: the ticket settles as its departure and its rating drops', async () => {
      const f = await make(), m = f.store.matches, b = await ranked(f, 'rq1');
      expect(await m.checkpoint(b.proof, b.device, 'rq1', { tick: 90, digest: lk(1090), now: 250, serverVersion: V }, DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
      const scoreless = seatEnd(120, { end: { ...facts(120, [0, 0], [0, 0], 1120), evidence: { sets: [0, 0], score: [0, 0], setScores: [] } } });
      await m.commit(f.proof, f.device, 'rq1', input(1, { ok: true, result: null, end: scoreless }, { now: 300, length: 120 }));
      expect(await m.read(f.proof, f.device, 'rq1')).toMatchObject({ status: 'open', mutual: { tick: 90 } });
      expect(await m.status(f.proof, f.device, 'rq1', 250 + 90_000, V, DEFAULT_ENDINGS)).toMatchObject({
        status: 'settled', result: { ending: 'departure', winner: 0, score: [0, 0], sets: [0, 0], ticks: 120 }, closing: { rule: 5, outlasted: 1 },
      });
      expect(await ratingOf(f, me(f))).toEqual({ rating: 1020, games: 1 });
      expect(await ratingOf(f, b)).toEqual({ rating: 980, games: 1 });
    });

    // Seat 1 leaves, seat 0 stays and commits its log. A quit uploads the leaver's final checkpoint: the first stride (tick 30)
    // is enough, and the client counts the quit from there too (DEPARTURE_VERIFIED.quit).
    it('1332 a ranked 0:0 quit at tick 30 (before the first 120-tick checkpoint) already settles as the departure and is rated', async () => {
      const f = await make(), m = f.store.matches, b = await ranked(f, 'rq3');
      expect(await m.checkpoint(b.proof, b.device, 'rq3', { tick: 30, digest: lk(1030), now: 250, serverVersion: V }, DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
      const scoreless = seatEnd(45, { events: [], end: { ...facts(45, [0, 0], [0, 0], 1045), evidence: { sets: [0, 0], score: [0, 0], setScores: [] } } });
      await m.commit(f.proof, f.device, 'rq3', input(1, { ok: true, result: null, end: scoreless }, { now: 300, length: 45 }));
      expect(await m.read(f.proof, f.device, 'rq3')).toMatchObject({ status: 'open', mutual: { tick: 30 } });
      expect(await m.status(f.proof, f.device, 'rq3', 250 + 90_000, V, DEFAULT_ENDINGS)).toMatchObject({
        status: 'settled', result: { ending: 'departure', winner: 0, score: [0, 0], ticks: 45 }, closing: { rule: 5, outlasted: 1 },
      });
      expect(await ratingOf(f, me(f))).toEqual({ rating: 1020, games: 1 });
      expect(await ratingOf(f, b)).toEqual({ rating: 980, games: 1 });
    });

    // A silent leaver (closed tab, lost network) sends only periodic checkpoints, the first at tick 120: before it the ticket
    // has no mutual state and voids, and the client counts no departure either (DEPARTURE_VERIFIED.silent).
    it('1332 a silent ranked 0:0 leaver at tick 30..119 sent no checkpoint: the ticket voids unattested, no rating moves', async () => {
      const f = await make(), m = f.store.matches, b = await ranked(f, 'rq4');
      const scoreless = seatEnd(100, { events: [], end: { ...facts(100, [0, 0], [0, 0], 1100), evidence: { sets: [0, 0], score: [0, 0], setScores: [] } } });
      await m.commit(f.proof, f.device, 'rq4', input(1, { ok: true, result: null, end: scoreless }, { now: 300, length: 100 }));
      expect(await m.status(f.proof, f.device, 'rq4', 300 + 90_000, V, DEFAULT_ENDINGS)).toMatchObject({ status: 'open', mutual: null });
      expect(await m.status(f.proof, f.device, 'rq4', 300 + 600_000, V, DEFAULT_ENDINGS)).toMatchObject({ status: 'void', reason: 'unattested' });
      expect(await ratingOf(f, me(f))).toBeNull();
      expect(await ratingOf(f, b)).toBeNull();
    });

    it('1332 a silent ranked 0:0 leaver past its tick-120 checkpoint loses: the ticket settles as its departure and is rated', async () => {
      const f = await make(), m = f.store.matches, b = await ranked(f, 'rq5');
      expect(await m.checkpoint(b.proof, b.device, 'rq5', { tick: 120, digest: lk(1120), now: 250, serverVersion: V }, DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
      const scoreless = seatEnd(130, { events: [], end: { ...facts(130, [0, 0], [0, 0], 1130), evidence: { sets: [0, 0], score: [0, 0], setScores: [] } } });
      await m.commit(f.proof, f.device, 'rq5', input(1, { ok: true, result: null, end: scoreless }, { now: 300, length: 130 }));
      expect(await m.status(f.proof, f.device, 'rq5', 250 + 90_000, V, DEFAULT_ENDINGS)).toMatchObject({
        status: 'settled', result: { ending: 'departure', winner: 0, score: [0, 0], ticks: 130 }, closing: { rule: 5, outlasted: 1 },
      });
      expect(await ratingOf(f, me(f))).toEqual({ rating: 1020, games: 1 });
      expect(await ratingOf(f, b)).toEqual({ rating: 980, games: 1 });
    });

    it('1332 AC-2 a ranked seat that leaves before any mutual checkpoint voids the ticket as before; no rating changes', async () => {
      const f = await make(), m = f.store.matches, b = await ranked(f, 'rq2');
      const scoreless = seatEnd(120, { end: { ...facts(120, [0, 0], [0, 0], 1120), evidence: { sets: [0, 0], score: [0, 0], setScores: [] } } });
      await m.commit(f.proof, f.device, 'rq2', input(1, { ok: true, result: null, end: scoreless }, { now: 300, length: 120 }));
      expect(await m.status(f.proof, f.device, 'rq2', 300 + 90_000, V, DEFAULT_ENDINGS)).toMatchObject({ status: 'open', mutual: null });
      expect(await m.status(f.proof, f.device, 'rq2', 300 + 600_000, V, DEFAULT_ENDINGS)).toMatchObject({ status: 'void', reason: 'unattested' });
      expect(await ratingOf(f, me(f))).toBeNull();
      expect(await ratingOf(f, b)).toBeNull();
    });

    it('AC-3 one account reads the same rating on two devices', async () => {
      const f = await make(), m = f.store.matches, b = await ranked(f, 'rd1');
      await m.commit(f.proof, f.device, 'rd1', input(1, ok('rd1', 'online')));
      await m.commit(b.proof, b.device, 'rd1', input(1, ok('rd1', 'online')));
      const second = await f.store.createDevice('device-two');
      expect(await ratingOf(f, { proof: f.proof, device: second })).toEqual(await ratingOf(f, me(f)));
      expect(await ratingOf(f, { proof: f.proof, device: second })).toEqual({ rating: 1020, games: 1 });
    });

    it('deletes an account\'s rating; the other seat keeps its own', async () => {
      const f = await make(), m = f.store.matches, b = await ranked(f, 'rx1');
      await m.commit(f.proof, f.device, 'rx1', input(1, ok('rx1', 'online')));
      await m.commit(b.proof, b.device, 'rx1', input(1, ok('rx1', 'online')));
      await f.store.ratings.deleteAllForAccount(f.proof.accountId);
      expect(await ratingOf(f, me(f))).toBeNull();
      expect(await ratingOf(f, b)).toEqual({ rating: 980, games: 1 });
    });

    // #1424: the end screen shows the old and the new rating of the seat's own settled ranked ticket. The ratings table keeps
    // only the current value, so the settling transaction keeps each seat's step with the ticket.
    const changeOf = (f: Harness, s: Seat, id: string) => f.store.ratings.change(s.proof, s.device, id);

    it('1424 AC-1 keeps each seat\'s rating before and after the ranked ticket it settled; repeats and later tickets leave it as it was', async () => {
      const f = await make(), m = f.store.matches, b = await ranked(f, 'rc1');
      expect(await changeOf(f, me(f), 'rc1')).toBeNull();
      await Promise.all([m.commit(f.proof, f.device, 'rc1', input(1, ok('rc1', 'online'))), m.commit(b.proof, b.device, 'rc1', input(1, ok('rc1', 'online')))]);
      expect(await changeOf(f, me(f), 'rc1')).toEqual({ kind: 'rated', before: 1000, after: 1020, games: 1 });
      expect(await changeOf(f, b, 'rc1')).toEqual({ kind: 'rated', before: 1000, after: 980, games: 1 });
      await m.commit(b.proof, b.device, 'rc1', input(1, ok('rc1', 'online')));
      expect(await m.settleDue(10_000_000, 10, V)).toBe(0);
      // The next ticket starts from the stored rating (1020 against 980: +18) and keeps its own step; the first stays as it was.
      await ranked(f, 'rc2', V, b);
      await m.commit(f.proof, f.device, 'rc2', input(2, ok('rc2', 'online')));
      await m.commit(b.proof, b.device, 'rc2', input(2, ok('rc2', 'online')));
      expect(await changeOf(f, me(f), 'rc2')).toEqual({ kind: 'rated', before: 1020, after: 1038, games: 2 });
      expect(await changeOf(f, b, 'rc2')).toEqual({ kind: 'rated', before: 980, after: 962, games: 2 });
      expect(await changeOf(f, me(f), 'rc1')).toEqual({ kind: 'rated', before: 1000, after: 1020, games: 1 });
      // Another device of the same account reads the same step.
      expect(await changeOf(f, { proof: f.proof, device: await f.store.createDevice('device-two') }, 'rc2')).toEqual({ kind: 'rated', before: 1020, after: 1038, games: 2 });
    });

    it('1424 AC-1 keeps the step of a ranked ticket the sweep settles (one-receipt), with no request of either seat', async () => {
      const f = await make(), m = f.store.matches, b = await ranked(f, 'rc3');
      expect(await m.checkpoint(b.proof, b.device, 'rc3', { tick: 90, digest: lk(1090), now: 250, serverVersion: V }, DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
      await m.commit(f.proof, f.device, 'rc3', input(1, ok('rc3', 'online'), { now: 300 }));
      expect(await changeOf(f, me(f), 'rc3')).toBeNull();
      expect(await m.settleDue(300 + 90_000, 10, V)).toBe(1);
      expect(await changeOf(f, me(f), 'rc3')).toEqual({ kind: 'rated', before: 1000, after: 1020, games: 1 });
      expect(await changeOf(f, b, 'rc3')).toEqual({ kind: 'rated', before: 1000, after: 980, games: 1 });
    });

    it('1424 AC-2 a void, an unranked, an open or an unknown ticket has no step; a third account reads none of another pair\'s ticket', async () => {
      const f = await make(), m = f.store.matches;
      const b = await ranked(f, 'rcv', 'sim-0.economy-0');
      expect(await m.commit(f.proof, f.device, 'rcv', input(1, ok('rcv', 'online')))).toEqual({ kind: 'void', reason: 'version' });
      await m.issue(f.proof, f.device, ticket('rcu', 'online', 'p1'), limits);
      await m.join(b.proof, b.device, 'rcu', { now: 200, clock: () => 200, version: V, serverVersion: V, profileId: 'p2', declared });
      await m.commit(f.proof, f.device, 'rcu', input(1, ok('rcu', 'online')));
      await m.commit(b.proof, b.device, 'rcu', input(1, ok('rcu', 'online')));
      expect(await m.read(f.proof, f.device, 'rcu')).toMatchObject({ status: 'settled', ranked: false });
      await ranked(f, 'rco', V, b);
      await m.commit(f.proof, f.device, 'rco', input(1, ok('rco', 'online'), { now: 300 }));
      for (const id of ['rcv', 'rcu', 'rco', 'nope']) {
        expect(await changeOf(f, me(f), id), id).toBeNull();
        expect(await changeOf(f, b, id), id).toBeNull();
      }
      await ranked(f, 'rcx', V, b);
      await m.commit(f.proof, f.device, 'rcx', input(1, ok('rcx', 'online')));
      await m.commit(b.proof, b.device, 'rcx', input(1, ok('rcx', 'online')));
      expect(await changeOf(f, await account(f, 'stranger'), 'rcx')).toBeNull();
    });

    it('1424 a settlement whose rating fails keeps no step for either seat; the ticket stays open', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const f = await make(), m = f.store.matches, seats = await threeDue(f, poison);
      await m.settleDue(302 + 90_000, 10, V).catch(() => undefined);
      expect(await m.read(f.proof, f.device, 'rp1')).toMatchObject({ status: 'open' });
      expect(await changeOf(f, me(f), 'rp1')).toBeNull();
      expect(await changeOf(f, seats[0]!, 'rp1')).toBeNull();
      expect(await changeOf(f, me(f), 'rp2')).toMatchObject({ kind: 'rated', games: 1 });
    });

    it('1424 deleting an account removes its steps; the other seat keeps its own', async () => {
      const f = await make(), m = f.store.matches, b = await ranked(f, 'rcd');
      await m.commit(f.proof, f.device, 'rcd', input(1, ok('rcd', 'online')));
      await m.commit(b.proof, b.device, 'rcd', input(1, ok('rcd', 'online')));
      await f.store.ratings.deleteAllForAccount(b.proof.accountId);
      expect(await changeOf(f, b, 'rcd')).toBeNull();
      expect(await changeOf(f, me(f), 'rcd')).toEqual({ kind: 'rated', before: 1000, after: 1020, games: 1 });
    });

    it('relay 1: one ticket whose rating cannot be written fails alone; the sweep logs it and settles and rates the tickets due after it', async () => {
      const lines: string[] = [];
      vi.spyOn(console, 'error').mockImplementation((line: unknown) => { lines.push(String(line)); });
      const f = await make(), m = f.store.matches;
      // Three ranked one-receipt tickets of the same account, due one after the other; the first one's opponent is poisoned.
      const seats: Seat[] = [];
      for (const [k, id] of ['rp1', 'rp2', 'rp3'].entries()) {
        const b = k === 0 ? await ranked(f, id) : await ranked(f, id, V, await account(f, `third-${k}`));
        seats.push(b);
        expect(await m.checkpoint(b.proof, b.device, id, { tick: 90, digest: lk(1090), now: 250, serverVersion: V }, DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
        await m.commit(f.proof, f.device, id, input(1, ok(id, 'online'), { now: 300 + k }));
      }
      await poison(f, seats[0]!.proof.accountId);
      const due = 302 + 90_000;
      expect(await m.settleDue(due, 10, V).catch((e: unknown) => e)).toBe(2);
      expect(await m.read(f.proof, f.device, 'rp1')).toMatchObject({ status: 'open' });
      for (const id of ['rp2', 'rp3']) expect(await m.read(f.proof, f.device, id)).toMatchObject({ status: 'settled', result: { ending: 'one-receipt', winner: 0 } });
      expect(await ratingOf(f, me(f))).toMatchObject({ games: 2 });
      expect(await ratingOf(f, seats[1]!)).toEqual({ rating: 980, games: 1 });
      expect(await ratingOf(f, seats[2]!)).toMatchObject({ games: 1 });
      const skipped = lines.map(l => JSON.parse(l) as { event: string }).filter(l => l.event === 'sweep-skipped');
      expect(skipped).toEqual([{ event: 'sweep-skipped', ticket: 'rp1', why: 'error', code: expect.any(String) }]);
      expect(lines.join('\n')).not.toContain(f.proof.accountId);
    });

    /** Three ranked one-receipt tickets of the harness account, due at 302 + 90 s; the first one's opponent's rating is broken by `breakIt`. */
    const threeDue = async (f: Harness, breakIt: RatingPoison): Promise<Seat[]> => {
      const m = f.store.matches, seats: Seat[] = [];
      for (const [k, id] of ['rp1', 'rp2', 'rp3'].entries()) {
        const b = k === 0 ? await ranked(f, id) : await ranked(f, id, V, await account(f, `third-${k}`));
        seats.push(b);
        expect(await m.checkpoint(b.proof, b.device, id, { tick: 90, digest: lk(1090), now: 250, serverVersion: V }, DEFAULT_ENDINGS)).toEqual({ kind: 'ok' });
        await m.commit(f.proof, f.device, id, input(1, ok(id, 'online'), { now: 300 + k }));
      }
      await breakIt(f, seats[0]!.proof.accountId);
      return seats;
    };

    it('1339 review of #1387: a ticket that fails every run is given up after SWEEP_MAX_FAILURES runs with one loud line, then left out', async () => {
      const lines: string[] = [];
      vi.spyOn(console, 'error').mockImplementation((line: unknown) => { lines.push(String(line)); });
      const f = await make(), m = f.store.matches;
      await threeDue(f, poison);
      const due = 302 + 90_000;
      expect(await m.settleDue(due, 10, V)).toBe(2);
      for (let run = 1; run < SWEEP_MAX_FAILURES; run++) expect(await m.settleDue(due + run, 10, V)).toBe(0);
      const events = () => lines.map(l => JSON.parse(l) as { event: string; ticket: string });
      expect(events().filter(l => l.event === 'sweep-skipped')).toHaveLength(SWEEP_MAX_FAILURES);
      expect(events().filter(l => l.event === 'sweep-gave-up')).toEqual([{ event: 'sweep-gave-up', ticket: 'rp1', failures: SWEEP_MAX_FAILURES, ...(name === 'postgres' ? { code: '22003' } : {}) }]);
      // From now on the sweep leaves it out: no more lines, and it no longer takes a slot of the run (max 1 still reaches nothing else).
      for (let run = 0; run < 3; run++) expect(await m.settleDue(due + 100 + run, 1, V)).toBe(0);
      expect(lines).toHaveLength(SWEEP_MAX_FAILURES + 1);
      expect(await m.read(f.proof, f.device, 'rp1')).toMatchObject({ status: 'open' });
      expect(lines.join('\n')).not.toContain(f.proof.accountId);
    });

    it('1339 decision on #1339: an error of an unknown class on the oldest due ticket never blocks the next ones; the cap parks it', async () => {
      const lines: string[] = [];
      vi.spyOn(console, 'error').mockImplementation((line: unknown) => { lines.push(String(line)); });
      const f = await cut.make(), m = f.store.matches;
      // XX000 (internal error) is neither a lock conflict nor a connection fault: it is the ticket's.
      await threeDue(f, (g, id) => cut.cut(g, id, () => Object.assign(new Error('unexpected'), { code: 'XX000' })));
      const due = 302 + 90_000;
      expect(await m.settleDue(due, 10, V).catch((e: unknown) => e)).toBe(2);
      for (const id of ['rp2', 'rp3']) expect(await m.read(f.proof, f.device, id)).toMatchObject({ status: 'settled' });
      for (let run = 1; run < SWEEP_MAX_FAILURES; run++) expect(await m.settleDue(due + run, 10, V)).toBe(0);
      const events = lines.map(l => JSON.parse(l) as { event: string; ticket: string; why?: string; code?: string });
      expect(events.filter(l => l.event === 'sweep-skipped')).toEqual(Array(SWEEP_MAX_FAILURES).fill({ event: 'sweep-skipped', ticket: 'rp1', why: 'error', code: 'XX000' }));
      expect(events.filter(l => l.event === 'sweep-gave-up')).toEqual([{ event: 'sweep-gave-up', ticket: 'rp1', failures: SWEEP_MAX_FAILURES, ...(name === 'postgres' ? { code: 'XX000' } : {}) }]);
      expect(await m.settleDue(due + 100, 1, V)).toBe(0);
      expect(lines).toHaveLength(SWEEP_MAX_FAILURES + 1);
      expect(await m.read(f.proof, f.device, 'rp1')).toMatchObject({ status: 'open' });
    });

    it('1339 review of #1387: a fault that is not the ticket\'s (a lost connection) fails the sweep run instead of skipping ticket after ticket', async () => {
      const lines: string[] = [];
      vi.spyOn(console, 'error').mockImplementation((line: unknown) => { lines.push(String(line)); });
      const f = await cut.make(), m = f.store.matches;
      await threeDue(f, (g, id) => cut.cut(g, id, () => new Error('Connection terminated unexpectedly')));
      await expect(m.settleDue(302 + 90_000, 10, V)).rejects.toThrow(/Connection terminated/);
      expect(lines.filter(l => l.includes('sweep-skipped'))).toEqual([]);
      expect(await m.read(f.proof, f.device, 'rp1')).toMatchObject({ status: 'open' });
    });

    // A statement timeout (57014) while the settlement waits for a rating row must fail the settlement: the ticket stays open
    // and its retry settles and rates it once (the lock order of #1351/#1379).
    // PostgreSQL only: memory has no statement timeout and no rollback.
    it.runIf(!!timeout)('does not settle a ranked ticket whose rating update a statement timeout cancelled; the retry rates it once', async () => {
      const f = await timeout!.make(), m = f.store.matches, b = await ranked(f, 'rt1');
      await m.commit(f.proof, f.device, 'rt1', input(1, ok('rt1', 'online')));
      const release = await timeout!.holdRating(f.proof.accountId);
      let outcome: 'settled' | 'failed' = 'settled';
      try { await m.commit(b.proof, b.device, 'rt1', input(1, ok('rt1', 'online'))); } catch (e) { outcome = 'failed'; expect(e).toMatchObject({ code: '57014' }); } finally { await release(); }
      expect(outcome).toBe('failed');
      expect(await m.read(f.proof, f.device, 'rt1')).toMatchObject({ status: 'open' });
      expect(await ratingOf(f, b)).toBeNull();
      expect(await m.commit(b.proof, b.device, 'rt1', input(1, ok('rt1', 'online')))).toMatchObject({ kind: 'verdict', verdict: { status: 'accepted' } });
      expect(await ratingOf(f, me(f))).toEqual({ rating: 1020, games: 1 });
      expect(await ratingOf(f, b)).toEqual({ rating: 980, games: 1 });
    });

    // PostgreSQL only: memory has no statement timeout and no COMMIT.
    it.runIf(!!timeout)('relay 1: a closing that rates nothing is logged once, after COMMIT: a rolled-back settlement logs nothing', async () => {
      const lines: string[] = [];
      vi.spyOn(console, 'info').mockImplementation((line: unknown) => { lines.push(String(line)); });
      const f = await timeout!.make(), m = f.store.matches;
      await withProfile(f, f.proof, f.device, 'p1');
      const b = await opponent(f, 'guest-ru2', 'p2');
      await m.issue(f.proof, f.device, ticket('ru2', 'online', 'p1'), limits);
      await m.join(b.proof, b.device, 'ru2', { now: 200, clock: () => 200, version: V, serverVersion: V, profileId: 'p2', declared });
      await m.commit(f.proof, f.device, 'ru2', input(1, ok('ru2', 'online')));
      // The settlement waits for a held ledger balance row until its statement times out: rolled back, the ticket stays open.
      const release = await timeout!.holdBalance(f.proof.accountId, 'p1');
      try { await expect(m.commit(b.proof, b.device, 'ru2', input(1, ok('ru2', 'online')))).rejects.toMatchObject({ code: '57014' }); } finally { await release(); }
      expect(await m.read(f.proof, f.device, 'ru2')).toMatchObject({ status: 'open' });
      await m.commit(b.proof, b.device, 'ru2', input(1, ok('ru2', 'online')));
      expect(await m.read(f.proof, f.device, 'ru2')).toMatchObject({ status: 'settled', ranked: false });
      const logged = lines.map(l => JSON.parse(l) as { event: string; ticket: string }).filter(l => l.event === 'rating-unchanged' && l.ticket === 'ru2');
      expect(logged).toEqual([{ event: 'rating-unchanged', ticket: 'ru2', why: 'unranked' }]);
    });
  });
}
