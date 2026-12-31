import { expect, it } from 'vitest';
import { MATCH_TICKET_TTL_MS } from '@wobble/shared';
import { runVersion } from '../../../src/config/run-bonuses';
import { runOffer } from '../../../src/game/run-offer';
import { contractSuite } from './contract-guard';
import type { accountHarness } from './account-saves-contract';
import type { CommitResult, NewTicket, Outcome } from '../src/match-store';
import { declared, input, limits, ok, ticket, V, withProfile } from './ledger-contract';

type Harness = Awaited<ReturnType<typeof accountHarness>>;
export type MakeBudgetStore = () => Promise<Harness>;

const T = 1_000_000, MIN = 60_000, HOUR = 60 * MIN;
const accepted = { kind: 'verdict', verdict: { status: 'accepted' } };

/** The time budget of a profile's offline matches (#3168), for both stores. */
export function offlineBudgetContract(name: string, make: MakeBudgetStore): void {
  contractSuite(`3168 ${name} offline time budget`, () => {
    const setup = async () => {
      const f = await make(), m = f.store.matches;
      await withProfile(f, f.proof, f.device, 'p1', 'p2');
      let serial = 0;
      /** A local match that started at `at` and played for `seconds`; `send` submits its log at a given time. */
      const match = async (at: number, seconds: number, { mode = 'bot' as 'bot' | '2p' | 'tournament', profile = 'p1', guest = null as string | null, run = undefined as number | undefined } = {}) => {
        const id = `b${++serial}`, n = serial % 250, base = ticket(id, mode, profile);
        const t: NewTicket = {
          ...base, issuedAt: at, expiresAt: at + MATCH_TICKET_TTL_MS, ...(guest ? { localSeat: { profileId: guest, declared } } : {}),
          ...(run === undefined ? {} : { rules: { ...base.rules, run: { v: runVersion(run), step: run, seed: 41, picks: run === 1 ? [] : [runOffer(41, 1, [], [])[0]!] } } }),
        };
        expect(await m.issue(f.proof, f.device, t, limits)).toMatchObject({ kind: 'ok' });
        expect(await m.markStarted(f.proof, f.device, id, at, V)).toMatchObject({ kind: 'ok' });
        const done = ok(id, mode) as Extract<Outcome, { ok: true }>, outcome: Outcome = { ...done, result: { ...done.result!, ticks: seconds * 60 } };
        const send = (now: number): Promise<CommitResult> => m.commit(f.proof, f.device, id, input(n, outcome, { now, length: seconds * 60 }));
        return { id, n, send };
      };
      const booked = async (id: string) => (await f.store.ledger.entries(f.proof.accountId)).filter(e => e.ticketId === id).length;
      return { f, m, match, booked };
    };
    /** `count` matches in a row on each of `devices` devices, each sent as it ends; the number that had to wait. */
    const play = async (match: Awaited<ReturnType<typeof setup>>['match'], devices: number, count: number) => {
      let waited = 0;
      for (let i = 0; i < count; i++) {
        const round = [];
        for (let d = 0; d < devices; d++) round.push(await match(T + i * 3 * MIN, 180));
        for (const x of round) if ((await x.send(T + (i + 1) * 3 * MIN)).kind === 'waits') waited++;
      }
      return waited;
    };

    it('books every match of one device that plays without a break', async () => {
      const { match } = await setup();
      expect(await play(match, 1, 8)).toBe(0);
    });
    it('books every match of two devices that play at the same time', async () => {
      const { match } = await setup();
      expect(await play(match, 2, 8)).toBe(0);
    });
    it('makes a third device wait, writes nothing for it, and books it later', async () => {
      const { m, f, match, booked } = await setup();
      const all = [await match(T, 180), await match(T, 180), await match(T, 180)];
      expect(await all[0]!.send(T + 3 * MIN)).toMatchObject(accepted);
      expect(await all[1]!.send(T + 3 * MIN)).toMatchObject(accepted);
      expect(await all[2]!.send(T + 3 * MIN)).toEqual({ kind: 'waits' });
      expect(await booked(all[2]!.id)).toBe(0);
      expect(await m.read(f.proof, f.device, all[2]!.id)).toMatchObject({ status: 'open', digest0: null, result: null });
      expect(await all[2]!.send(T + 5 * MIN)).toMatchObject(accepted);
      expect(await booked(all[2]!.id)).toBeGreaterThan(0);
    });
    it('books the matches of two devices that are sent hours later', async () => {
      const { match } = await setup();
      const all = [];
      for (let i = 0; i < 6; i++) all.push(await match(T + i * 3 * MIN, 180), await match(T + i * 3 * MIN, 180));
      for (const x of all) expect(await x.send(T + 10 * HOUR)).toMatchObject(accepted);
    });
    it('books twenty matches started together as the time for them passes, also when they arrive at once', async () => {
      const { match } = await setup();
      const all = [];
      for (let i = 0; i < 20; i++) all.push(await match(T, 300));
      const first = await Promise.all(all.map(x => x.send(T + 300_000)));
      // 2 x 300 s x 1.05 + 5 s holds two matches of 300 s.
      expect(first.filter(r => r.kind === 'verdict')).toHaveLength(2);
      expect(first.filter(r => r.kind === 'waits')).toHaveLength(18);
      const rest = all.filter((_, i) => first[i]!.kind === 'waits');
      // All twenty hold 6000 s: (6000 - 5) / 2.1 = 2855 s after their start.
      const early = await Promise.all(rest.map(x => x.send(T + 2_854_000)));
      expect(early.filter(r => r.kind === 'waits')).toHaveLength(1);
      expect(await rest[early.findIndex(r => r.kind === 'waits')]!.send(T + 2_855_000)).toMatchObject(accepted);
    });
    it('answers a result sent again as before and counts it once', async () => {
      const { match, booked } = await setup();
      const a = await match(T, 180), b = await match(T, 180);
      expect(await a.send(T + 3 * MIN)).toMatchObject(accepted);
      const rows = await booked(a.id);
      expect(await a.send(T + 3 * MIN)).toMatchObject(accepted);
      expect(await a.send(T + 3 * MIN)).toMatchObject(accepted);
      expect(await booked(a.id)).toBe(rows);
      // Room for exactly one more match of this length: the repeats took none.
      expect(await b.send(T + 3 * MIN)).toMatchObject(accepted);
    });
    it('counts a match of two local players for both profiles', async () => {
      const { match } = await setup();
      for (let i = 0; i < 2; i++) expect(await (await match(T, 180, { mode: '2p', guest: 'p2' })).send(T + 3 * MIN)).toMatchObject(accepted);
      for (const profile of ['p1', 'p2']) expect(await (await match(T, 180, { profile })).send(T + 3 * MIN)).toEqual({ kind: 'waits' });
    });
    it('holds a match of two local players while either profile has no room', async () => {
      const { match } = await setup();
      for (let i = 0; i < 2; i++) expect(await (await match(T, 180, { profile: 'p2' })).send(T + 3 * MIN)).toMatchObject(accepted);
      expect(await (await match(T, 180, { mode: '2p', guest: 'p2' })).send(T + 3 * MIN)).toEqual({ kind: 'waits' });
      expect(await (await match(T, 180)).send(T + 3 * MIN), 'the other profile has its own budget').toMatchObject(accepted);
    });
    it('does not count refused, cancelled or online matches', async () => {
      const { f, m, match } = await setup();
      const refused = await match(T, 180), cancelled = await match(T, 180);
      expect(await m.commit(f.proof, f.device, refused.id, input(refused.n, { ok: false, reason: 'checksum', detail: { ticks: 1, claimed: 1, computed: 2 } }, { now: T + 3 * MIN })))
        .toMatchObject({ kind: 'verdict', verdict: { status: 'rejected' } });
      expect(await m.markStarted(f.proof, f.device, cancelled.id, T, 'other-version')).toEqual({ kind: 'closed' });
      const other = await f.other(), device = await f.store.createDevice('budget-other');
      await withProfile(f, other, device, 'p3');
      for (const id of ['o1', 'o2']) {
        await m.issue(f.proof, f.device, { ...ticket(id, 'online', 'p1'), issuedAt: T, expiresAt: T + HOUR }, limits);
        await m.join(other, device, id, { now: T, clock: () => T, version: V, serverVersion: V, profileId: 'p3', declared });
        await m.commit(f.proof, f.device, id, input(1, ok(id, 'online'), { now: T + 3 * MIN }));
        expect(await m.commit(other, device, id, input(1, ok(id, 'online'), { now: T + 3 * MIN }))).toMatchObject(accepted);
      }
      for (let i = 0; i < 2; i++) expect(await (await match(T, 180)).send(T + 3 * MIN)).toMatchObject(accepted);
    });
    it('leaves a Bonus Run its own order: another match that waits does not hold it', async () => {
      const { match } = await setup();
      for (let i = 0; i < 2; i++) expect(await (await match(T, 180, { profile: 'p2' })).send(T + 3 * MIN)).toMatchObject(accepted);
      const waiting = await match(T, 180, { profile: 'p2' });
      expect(await waiting.send(T + 3 * MIN)).toEqual({ kind: 'waits' });
      expect(await (await match(T, 180, { run: 1 })).send(T + 3 * MIN)).toMatchObject(accepted);
    });
    it('takes the matches of a Bonus Run in their order when one of them has to wait', async () => {
      const { match } = await setup();
      for (let i = 0; i < 2; i++) expect(await (await match(T, 180)).send(T + 3 * MIN)).toMatchObject(accepted);
      const first = await match(T, 180, { run: 1 }), next = await match(T + 3 * MIN, 180, { run: 2 });
      expect(await first.send(T + 3 * MIN)).toEqual({ kind: 'waits' });
      expect(await next.send(T + 6 * MIN), 'the match before is not decided').toEqual({ kind: 'waits' });
      expect(await first.send(T + 6 * MIN)).toMatchObject(accepted);
      expect(await next.send(T + 6 * MIN)).toMatchObject(accepted);
    });
  });
}
