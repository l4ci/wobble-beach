import { expect, it } from 'vitest';
import type { VerifiedResult } from '@wobble/shared';
import type { RunBonusId } from '@wobble/shared/match';
import { runVersion, type RunCard } from '../../../src/config/run-bonuses';
import { RUN_CARD_PAY } from '../../../src/data/economy';
import { runOffer } from '../../../src/game/run-offer';
import { contractSuite } from './contract-guard';
import type { accountHarness } from './account-saves-contract';
import type { Outcome } from '../src/match-store';
import { input, limits, ok, ticket, withProfile } from './ledger-contract';
import { DEFAULT_ENDINGS } from '../src/match-endings';

// The order of the matches in a Bonus Run (#3118): checked at issue and again at settlement. Runs on memory (run-order.test.ts) and
// PostgreSQL (run-order.int.test.ts).
type Harness = Awaited<ReturnType<typeof accountHarness>>;
type How = 'won' | 'lost' | 'gaveUp';
export type MakeRunStore = () => Promise<Harness>;

const DAY = 24 * 60 * 60_000;
/** The order of a run, not the time budget of a profile: these matches are all sent in one instant. */
const NO_BUDGET = { ...DEFAULT_ENDINGS, profileDevices: 1e9 };
/** The picks of the run of `seed` after `wins` wins, with the Second Chance taken as soon as it is offered. */
function picksAfter(seed: number, wins: number): RunBonusId[] {
  const picks: RunBonusId[] = [];
  let last: RunBonusId[] = [];
  for (let n = 1; n <= wins; n++) { last = runOffer(seed, n, picks, last); if (last.length) picks.push(last.includes('second') ? 'second' : last[0]!); }
  return picks;
}

const outcome = (id: string, how: How): Outcome => {
  const o = ok(id) as Extract<Outcome, { ok: true }>;
  return { ...o, result: { ...o.result!, winner: how === 'won' ? 0 : 1, ...(how === 'gaveUp' ? { ending: 'giveup', giver: 0 } : {}) } as VerifiedResult };
};

export function runOrderContract(name: string, make: MakeRunStore): void {
  contractSuite(`3118 ${name} order of a run`, () => {
    let serial = 0;
    const setup = async () => {
      const f = await make(), m = f.store.matches;
      await withProfile(f, f.proof, f.device, 'p1', 'p2');
      /** Asks for the ticket of match `step`. `seed` null: a client that names no run. */
      const issue = async (step: number, { seed = 41 as number | null, picks = undefined as readonly string[] | undefined, profile = 'p1', at = 100, v = runVersion(step), card = undefined as RunCard | undefined } = {}) => {
        const id = `run${++serial}`, t = ticket(id, 'bot', profile);
        const res = await m.issue(f.proof, f.device, { ...t, issuedAt: at, expiresAt: at + DAY, rules: { ...t.rules, run: { v, step, picks: [...picks ?? picksAfter(seed ?? 41, step - 1)], ...(card && { card }), ...(seed === null ? {} : { seed }) } } }, limits);
        return { id, res };
      };
      const start = (id: string, at = 150) => m.markStarted(f.proof, f.device, id, at, ticket('x', 'bot', null).version);
      const send = (id: string, how: How = 'won', now = 200) => m.commit(f.proof, f.device, id, input(++serial % 250, outcome(id, how), { now, endings: NO_BUDGET }));
      const play = async (step: number, how: How = 'won', over: Parameters<typeof issue>[1] = {}) => {
        const { id, res } = await issue(step, over);
        expect(res).toMatchObject({ kind: 'ok' });
        await start(id);
        expect(await send(id, how)).toMatchObject({ kind: 'verdict', verdict: { status: 'accepted' } });
        return id;
      };
      const booked = async (id: string) => (await f.store.ledger.entries(f.proof.accountId)).filter(e => e.ticketId === id).length;
      return { f, m, issue, start, send, play, booked };
    };
    /** The number of wins after which this run holds the Second Chance. */
    const secondAt = (seed: number): number => { for (let n = 3; n < 60; n++) if (picksAfter(seed, n).includes('second')) return n; throw new Error('no Second Chance'); };

    it('takes each match as the next one of its run', async () => {
      const { play, booked } = await setup();
      for (let step = 1; step <= 6; step++) expect(await booked(await play(step))).toBeGreaterThan(0);
    });
    it('gives no ticket for a match whose match before was not won, and names the one to go on from', async () => {
      const { issue, play } = await setup();
      expect((await issue(4)).res).toEqual({ kind: 'run-order', from: 1 });
      await play(1); await play(2);
      expect((await issue(4)).res).toEqual({ kind: 'run-order', from: 3 });
      await play(3, 'lost');
      expect((await issue(4)).res).toEqual({ kind: 'run-order', from: null });
      expect((await issue(1, { seed: 42 })).res).toMatchObject({ kind: 'ok' });
    });
    it.each(['lost', 'gaveUp'] as const)('ends the run with a match that was %s', async how => {
      const { issue, play } = await setup();
      await play(1); await play(2, how);
      expect((await issue(2)).res).toMatchObject({ kind: 'run-order' });
      expect((await issue(3)).res).toMatchObject({ kind: 'run-order' });
    });
    it('takes the repeat of the Second Chance once', async () => {
      const { issue, play } = await setup(), n = secondAt(41);
      for (let step = 1; step <= n; step++) await play(step);
      await play(n + 1, 'lost');
      await play(n + 1); await play(n + 2, 'lost');
      expect((await issue(n + 2)).res).toMatchObject({ kind: 'run-order' });
    });
    it.each<[string, { seed?: null; v?: 1 }]>([['of the same version', {}], ['on a ticket issued with version 1', { v: 1 }], ['of a client that sends version 1 and no seed', { seed: null, v: 1 }]])('goes from version 1 to 2 after match 18, with the Second Chance at match 19 and a repeat %s', async (_name, repeat) => {
      const { issue, play } = await setup();
      for (let step = 1; step <= 18; step++) await play(step);
      expect((await issue(20)).res).toEqual({ kind: 'run-order', from: 19 });
      await play(19, 'lost');
      expect((await issue(20)).res).toEqual({ kind: 'run-order', from: 19 });
      await play(19, 'won', repeat);
      for (const again of [{}, repeat]) expect((await issue(19, again)).res).toMatchObject({ kind: 'run-order' });
      await play(20, 'lost');
      expect((await issue(20)).res).toEqual({ kind: 'run-order', from: null });
    });
    it('waits with a result until the match before is decided, then takes it', async () => {
      const { issue, start, send, booked } = await setup();
      const a = await issue(1); await start(a.id);
      const b = await issue(2);
      expect(b.res).toMatchObject({ kind: 'ok' });
      await start(b.id);
      expect(await send(b.id)).toEqual({ kind: 'waits' });
      expect(await booked(b.id)).toBe(0);
      await send(a.id);
      expect(await send(b.id)).toMatchObject({ kind: 'verdict', verdict: { status: 'accepted' } });
      expect(await booked(b.id)).toBeGreaterThan(0);
    });
    it('takes no match after the one before has expired undecided', async () => {
      const { issue, start, send, booked } = await setup();
      const a = await issue(1); await start(a.id);
      const b = await issue(2, { at: 5000 }); await start(b.id, 5100);
      expect(await send(b.id, 'won', 100 + DAY - 1)).toEqual({ kind: 'waits' });
      expect(await send(b.id, 'won', 100 + DAY + 1)).toMatchObject({ kind: 'verdict', verdict: { status: 'rejected' } });
      expect(await booked(b.id)).toBe(0);
    });
    it.each([[200, 200], [900, 300]])('keeps a win before its next match when they are settled at %i and %i', async (first, second) => {
      const { issue, start, send } = await setup();
      const a = await issue(1); await start(a.id); await send(a.id, 'won', first);
      const b = await issue(2); await start(b.id);
      expect(await send(b.id, 'won', second)).toMatchObject({ kind: 'verdict', verdict: { status: 'accepted' } });
      expect((await issue(2)).res).toEqual({ kind: 'run-order', from: null });
      expect((await issue(2, { seed: null })).res).toMatchObject({ kind: 'run-order' });
      expect((await issue(3)).res).toMatchObject({ kind: 'ok' });
    });
    it('settles a run match after every earlier run result, also one with a higher number', async () => {
      const { issue, start, send, m, f } = await setup();
      const settle = async (step: number, seed: number, now: number) => {
        const { id } = await issue(step, { seed }); await start(id); await send(id, 'won', now);
        return (await m.read(f.proof, f.device, id))?.closedAt;
      };
      expect(await settle(1, 41, 900)).toBe(900);
      expect(await settle(2, 41, 900)).toBe(901);
      expect(await settle(1, 42, 300)).toBe(902);
    });
    it('books nothing for a match after one that turned out lost', async () => {
      const { issue, start, send, booked, m, f } = await setup();
      const a = await issue(1); await start(a.id);
      const b = await issue(2); await start(b.id);
      await send(a.id, 'lost');
      expect(await send(b.id)).toEqual({ kind: 'verdict', verdict: { status: 'rejected', reason: 'disagree' } });
      expect(await booked(b.id)).toBe(0);
      expect(await m.read(f.proof, f.device, b.id)).toMatchObject({ status: 'rejected', result: null });
    });
    it('answers before the log is read', async () => {
      const { issue, start, send, m, f } = await setup();
      const a = await issue(1); await start(a.id);
      const b = await issue(2); await start(b.id);
      await send(a.id, 'lost');
      expect(await m.commit(f.proof, f.device, b.id, { ...input(1, null, { arrivedAt: 10_000 }), digest: null })).toMatchObject({ kind: 'verdict', verdict: { status: 'rejected' } });
    });
    it('takes one result for each match, also when two arrive together', async () => {
      const { issue, start, send, play, booked } = await setup();
      await play(1);
      const a = await issue(2), b = await issue(2);
      await start(a.id); await start(b.id);
      const kinds = (await Promise.all([send(a.id), send(b.id)])).map(r => r.kind === 'verdict' ? r.verdict.status : r.kind).sort();
      expect(kinds).toEqual(['accepted', 'rejected']);
      expect([await booked(a.id), await booked(b.id)].filter(n => n > 0)).toHaveLength(1);
    });
    it('answers a repeated upload as before', async () => {
      const { issue, start, m, f } = await setup();
      const { id } = await issue(1); await start(id);
      const log = input(7, outcome(id, 'won')), first = await m.commit(f.proof, f.device, id, log);
      expect(await m.commit(f.proof, f.device, id, log)).toEqual(first);
    });
    it('takes a match that was left and is played again', async () => {
      const { issue, start, play } = await setup();
      await play(1);
      const left = await issue(2); await start(left.id);
      await play(2); await play(3);
    });
    it('goes on over midnight and a day later', async () => {
      const { play, issue, start, send } = await setup();
      await play(1);
      const { id, res } = await issue(2, { at: 3 * DAY });
      expect(res).toMatchObject({ kind: 'ok' });
      await start(id, 3 * DAY + 50);
      expect(await send(id, 'won', 3 * DAY + 100)).toMatchObject({ kind: 'verdict', verdict: { status: 'accepted' } });
    });
    it('keeps two runs and two profiles apart', async () => {
      const { issue, play } = await setup();
      await play(1); await play(1, 'won', { seed: 7 }); await play(2);
      expect((await issue(3, { seed: 7 })).res).toMatchObject({ kind: 'run-order', from: 2 });
      expect((await issue(2, { profile: 'p2' })).res).toMatchObject({ kind: 'run-order', from: 1 });
      await play(2, 'won', { seed: 7 }); await play(3);
    });
    it('checks a client that names no run by step and picks', async () => {
      const { issue, play } = await setup(), old = { seed: null };
      await play(1, 'won', old); await play(2, 'won', old);
      expect((await issue(2, old)).res).toMatchObject({ kind: 'run-order' });
      expect((await issue(4, old)).res).toMatchObject({ kind: 'run-order' });
      await play(3, 'won', old);
    });
    it('goes on with a run that began before the client named it', async () => {
      const { issue, play } = await setup();
      await play(1, 'won', { seed: null }); await play(2, 'won', { seed: null });
      await play(3); await play(4);
      expect((await issue(3, { seed: null })).res).toMatchObject({ kind: 'run-order' });
    });
    it.each<RunCard>(['gold', 'xp'])('pays a %s card with its match, and the repeat of the Second Chance without it (#3093)', async card => {
      const { f, issue, play } = await setup(), full = picksAfter(41, 60).length, at = full + 2;
      const paid = async (id: string) => { const e = (await f.store.ledger.entries(f.proof.accountId)).find(x => x.ticketId === id && x.source === 'match')!; return { gold: e.gold, xp: e.xp }; };
      for (let step = 1; step < at; step++) await play(step);
      const first = await paid(await play(at, 'lost', { card }));
      expect((await issue(at, { card })).res).toMatchObject({ kind: 'run-order' });
      const repeat = await paid(await play(at, 'lost'));
      expect({ gold: first.gold - repeat.gold, xp: first.xp - repeat.xp }).toEqual(RUN_CARD_PAY[card]);
    });
    it('sends the client no field it did not know before', async () => {
      const { ticketOf } = await import('../src/match-store'), { issue } = await setup(), { res } = await issue(1);
      if (res.kind !== 'ok') throw new Error('no ticket');
      expect(res.ticket.rules.run).toMatchObject({ seed: 41 });
      expect(ticketOf(res.ticket, 0).rules.run).toEqual({ v: 1, step: 1, picks: [] });
    });
  });
}
