import { afterEach, expect, it, vi } from 'vitest';
import { contractSuite } from './contract-guard';
import type { accountHarness } from './account-saves-contract';
import { DEFAULT_ENDINGS } from '../src/match-endings';
import { V, declared, input, limits, lk, ok, opponent, ticket, withProfile } from './ledger-contract';

// Elo ratings (#1331) through the match store: a ranked ticket that settles with a verified result rates both seats exactly
// once, whatever path closes it; nothing else changes a rating. Runs on memory (rating.test.ts) and PostgreSQL (rating.int.test.ts).
type Harness = Awaited<ReturnType<typeof accountHarness>>;
type Seat = { proof: Harness['proof']; device: string };

/** Holds an account's rating row FOR UPDATE until the returned call lets it go; `make` builds a store whose statements time out quickly. */
export interface RatingTimeout { make: () => Promise<Harness>; holdRating: (accountId: string) => Promise<() => Promise<void>> }

/** A ranked ticket `id` of the harness account (seat 0, profile p1) against a fresh second account (seat 1, profile p2). */
async function ranked(f: Harness, id: string, version = V): Promise<Seat> {
  await withProfile(f, f.proof, f.device, 'p1');
  const b = await opponent(f, `guest-${id}`, 'p2');
  expect(await f.store.matches.issueRanked({ proof: f.proof, device: f.device, profileId: 'p1', declared }, { proof: b.proof, device: b.device, profileId: 'p2', declared },
    { ...ticket(id, 'online', 'p1', version), ranked: true }, 200, limits)).toMatchObject({ kind: 'ok' });
  return b;
}
const ratingOf = (f: Harness, s: Seat) => f.store.ratings.read(s.proof, s.device);
const me = (f: Harness): Seat => ({ proof: f.proof, device: f.device });

export function ratingContract(name: string, make: () => Promise<Harness>, timeout?: RatingTimeout): void {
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
      await m.join(b.proof, b.device, 'ru1', { now: 200, version: V, serverVersion: V, profileId: 'p2', declared });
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

    // A statement timeout (57014) while the settlement waits for a rating row must fail the settlement: the ticket stays open
    // and its retry settles and rates it once (the lock order of #1351/#1379).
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
  });
}
