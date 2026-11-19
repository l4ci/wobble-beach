import { afterEach, describe, expect, it } from 'vitest';
import { decideAfk, startResimulation, type FramePair } from '@wobble/shared/match';
import { decodeFrames, IDLE } from '../../../tests/fixtures/conformance/conformance';
import { buildApp, type AppDeps } from '../src/app';
import { memoryAuthStore } from '../src/auth-store';
import { memoryStore } from '../src/memory-store';
import { authDeps, checksumOf, fixtureOf, joinBody, joinUrl, login, logOf, request, resultUrl, submissionOf, TICKETS, type Account } from './match-http';

// Non-normal endings of an online ticket (#1078, slice 3): server checkpoints, deadlines, one receipt, departure and AFK.
const closers: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closers.splice(0)) await close(); });

const SECOND = 1000;
const fx = fixtureOf('online-turbo-bo3');
const frames = decodeFrames(fx.frames);
const head = { seed: fx.seed, rules: { ...fx.rules } };
/** The state after `n` frames of `log`, as the client's checkpoint (and a re-simulation of the log) sees it. */
function stateAt(log: readonly FramePair[], n: number) {
  const out = startResimulation(head, log.slice(0, n)[Symbol.iterator]()).advance(Infinity)!;
  return { checksum: out.checksum >>> 0, out };
}
const checkpointUrl = (id: string): string => `/account/matches/tickets/${id}/checkpoint`;
const statusUrl = (id: string): string => `/account/matches/tickets/${id}`;

async function setup(matches: Partial<NonNullable<AppDeps['matches']>> = {}) {
  let now = 10_000_000;
  const store = memoryStore(() => now), auth = authDeps(memoryAuthStore(), () => now);
  const app = await buildApp({ store, ...auth.deps, matches: { enabled: true, now: () => now, newSeed: () => fx.seed, sweepMs: 0, ...matches } } as AppDeps);
  closers.push(() => app.close());
  const post = (a: Account, url: string, payload: unknown) => app.inject({ method: 'POST', url, headers: { ...a.headers, 'content-type': 'application/json' }, payload: JSON.stringify(payload) });
  const get = (a: Account, url: string) => app.inject({ method: 'GET', url, headers: a.headers });
  const a = await login(app, store, auth.token, 'host'), b = await login(app, store, auth.token, 'guest');
  const issued = await post(a, TICKETS, request(fx));
  expect(issued.statusCode).toBe(201);
  const id = (issued.json() as { id: string }).id;
  return {
    app, store, post, get, a, b, id,
    advance: (ms: number) => { now += ms; },
    now: () => now,
    join: async () => { expect((await post(b, joinUrl(id), joinBody())).statusCode).toBe(200); },
    checkpoint: (who: Account, log: readonly FramePair[], tick: number, checksum = stateAt(log, tick).checksum) => post(who, checkpointUrl(id), { tick, checksum }),
    submit: (who: Account, log: readonly FramePair[], checksum = stateAt(log, log.length).checksum) => post(who, resultUrl(id), { ...logOf([...log]), checksum }),
    status: (who: Account) => get(who, statusUrl(id)),
  };
}
type Rig = Awaited<ReturnType<typeof setup>>;
/** Joined, and five minutes of play behind it, so the whole 16 831-tick fixture is not ahead of the server's clock. */
async function playing(m: Partial<NonNullable<AppDeps['matches']>> = {}): Promise<Rig> {
  const r = await setup(m);
  await r.join();
  r.advance(300 * SECOND);
  return r;
}

describe('match checkpoints', () => {
  it('a seat of a joined online ticket reports its tick and checksum; the ticket shows it to that seat', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.a, frames, 1200)).statusCode).toBe(204);
    expect((await r.checkpoint(r.b, frames, 1170)).statusCode).toBe(204);
    const seen = await r.status(r.a);
    expect(seen.statusCode).toBe(200);
    expect(seen.json()).toMatchObject({ status: 'open', verdict: { status: 'pending' } });
  });

  it('refuses before the join, on a local ticket, for a stranger and on a malformed body', async () => {
    const r = await setup();
    expect((await r.checkpoint(r.a, frames, 0)).statusCode).toBe(409);
    expect((await r.checkpoint(r.a, frames, 0)).json()).toEqual({ error: 'ticket-unjoined' });
    expect((await r.checkpoint(r.b, frames, 0)).statusCode).toBe(404);
    for (const body of [{}, { tick: -1, checksum: 1 }, { tick: 1.5, checksum: 1 }, { tick: 1, checksum: 2 ** 32 }, { tick: 1, checksum: 1, extra: 1 }]) {
      expect((await r.post(r.a, checkpointUrl(r.id), body)).statusCode, JSON.stringify(body)).toBe(400);
    }
    const bot = fixtureOf('bot-hard-win');
    const local = await r.post(r.a, TICKETS, request(bot));
    expect((await r.post(r.a, checkpointUrl((local.json() as { id: string }).id), { tick: 0, checksum: 0 })).json()).toEqual({ error: 'ticket-not-online' });
  });

  it('a tick never goes back, a repeated tick keeps its checksum, and no tick runs ahead of the server clock', async () => {
    const r = await setup();
    await r.join();
    r.advance(10 * SECOND);
    // 10 s at 60 ticks/s, 5 % slack and 300 ticks allowance: 930 ticks are the most a real client can have played.
    expect((await r.checkpoint(r.a, frames, 1500)).json()).toEqual({ error: 'checkpoint-ahead' });
    expect((await r.checkpoint(r.a, frames, 600)).statusCode).toBe(204);
    expect((await r.checkpoint(r.a, frames, 599)).json()).toEqual({ error: 'checkpoint-regress' });
    expect((await r.checkpoint(r.a, frames, 600, 12345)).json()).toEqual({ error: 'checkpoint-conflict' });
    expect((await r.checkpoint(r.a, frames, 600)).statusCode).toBe(204);
  });
});

describe('one receipt: the other seat never sends its log', () => {
  it('settles the finished log after the deadline when the silent seat checkpointed the state near the end', async () => {
    const r = await playing();
    const end = frames.length;
    expect((await r.checkpoint(r.b, frames, end - 120)).statusCode).toBe(204);
    const sent = await r.post(r.a, resultUrl(r.id), submissionOf(fx));
    expect(sent.statusCode).toBe(202);
    r.advance(60 * SECOND);
    expect((await r.status(r.a)).json()).toMatchObject({ status: 'open', verdict: { status: 'pending' } });
    r.advance(31 * SECOND);
    const settled = (await r.status(r.a)).json() as { status: string; verdict: { status: string; result: Record<string, unknown> } };
    expect(settled.status).toBe('settled');
    expect(settled.verdict.status).toBe('accepted');
    expect(settled.verdict.result).toMatchObject({ ending: 'one-receipt', winner: fx.expected.winner, ticks: fx.expected.ticks, checksum: checksumOf(fx) });
    // The submitter's repeat replays the settlement; the silent seat sees it too.
    expect((await r.post(r.a, resultUrl(r.id), submissionOf(fx))).statusCode).toBe(200);
    expect((await r.status(r.b)).json()).toMatchObject({ status: 'settled', verdict: { status: 'accepted' } });
  });

  it('without any checkpoint of the silent seat, nothing confirms its inputs: the ticket closes without a result', async () => {
    const r = await playing();
    expect((await r.post(r.a, resultUrl(r.id), submissionOf(fx))).statusCode).toBe(202);
    r.advance(91 * SECOND);
    expect((await r.status(r.a)).json()).toEqual({ status: 'void', reason: 'unattested' });
  });

  it('a silent seat that checkpointed long before the end left: the finished log counts only as a departure at that tick', async () => {
    const r = await playing();
    const at = stateAt(frames, 1500);
    expect((await r.checkpoint(r.b, frames, 1500)).statusCode).toBe(204);
    r.advance(20 * SECOND);
    expect((await r.post(r.a, resultUrl(r.id), submissionOf(fx))).statusCode).toBe(202);
    r.advance(91 * SECOND);
    const settled = (await r.status(r.a)).json() as { status: string; verdict: { result: Record<string, unknown> } };
    expect(settled.status).toBe('settled');
    expect(settled.verdict.result).toMatchObject({ ending: 'departure', winner: 0, ticks: 1500, checksum: at.checksum, score: at.out.state.score, sets: at.out.state.sets });
  });
});

describe('departure: one seat leaves before the game over', () => {
  const cut = 2000, left = frames.slice(0, cut);

  it('an unfinished online log is no rejection: it waits, then settles for the seat that stayed, on the state the leaver confirmed', async () => {
    const r = await playing();
    const at = stateAt(frames, 1800);
    expect(at.out.state.score.some(n => n > 0) || at.out.state.sets.some(n => n > 0)).toBe(true);
    expect((await r.checkpoint(r.b, frames, 1800)).statusCode).toBe(204);
    r.advance(20 * SECOND);
    const sent = await r.submit(r.a, left);
    expect(sent.statusCode).toBe(202);
    expect(sent.json()).toEqual({ status: 'pending' });
    r.advance(91 * SECOND);
    const settled = (await r.status(r.b)).json() as { status: string; verdict: { result: Record<string, unknown> } };
    expect(settled).toMatchObject({ status: 'settled', verdict: { status: 'accepted' } });
    expect(settled.verdict.result).toMatchObject({ ending: 'departure', winner: 0, ticks: 1800, checksum: at.checksum, score: at.out.state.score, setScores: at.out.state.setScores });
  });

  it('the seat that stayed must be seen well after the leaver: without that gap nobody wins', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.b, frames, 1800)).statusCode).toBe(204);
    r.advance(5 * SECOND);
    expect((await r.submit(r.a, left)).statusCode).toBe(202);
    r.advance(91 * SECOND);
    expect((await r.status(r.a)).json()).toEqual({ status: 'void', reason: 'unwitnessed' });
  });

  it('a checkpoint that does not match the log confirms nothing', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.b, frames, 1800, 777)).statusCode).toBe(204);
    r.advance(20 * SECOND);
    expect((await r.submit(r.a, left)).statusCode).toBe(202);
    r.advance(91 * SECOND);
    expect((await r.status(r.a)).json()).toEqual({ status: 'void', reason: 'unattested' });
  });

  it('a leave before any point is no result', async () => {
    const r = await playing();
    const early = frames.slice(0, 60);
    expect(stateAt(frames, 30).out.state.score).toEqual([0, 0]);
    expect((await r.checkpoint(r.b, frames, 30)).statusCode).toBe(204);
    r.advance(20 * SECOND);
    expect((await r.submit(r.a, early)).statusCode).toBe(202);
    r.advance(91 * SECOND);
    expect((await r.status(r.a)).json()).toEqual({ status: 'void', reason: 'untouched' });
  });

  it('a seat that keeps checkpointing pushes the deadline out, but never past ten minutes after the first log', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.b, frames, 1800)).statusCode).toBe(204);
    r.advance(20 * SECOND);
    expect((await r.submit(r.a, left)).statusCode).toBe(202);
    for (let i = 0; i < 12; i++) {
      r.advance(60 * SECOND);
      if (i < 9) expect((await r.checkpoint(r.a, left, cut)).statusCode, `heartbeat ${i}`).toBe(204);
      if (i === 3) expect((await r.status(r.a)).json(), 'still waiting').toMatchObject({ status: 'open' });
    }
    expect((await r.status(r.a)).json()).toMatchObject({ status: 'settled', verdict: { result: { ending: 'departure' } } });
  });

  it('an unfinished log whose end state differs from the claim is rejected like any other', async () => {
    const r = await playing();
    const res = await r.submit(r.a, left, 1);
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({ status: 'rejected', reason: 'checksum' });
  });

  it('an unfinished log longer than the time since the ticket allows is rejected', async () => {
    const r = await setup();
    await r.join();
    r.advance(10 * SECOND);
    const res = await r.submit(r.a, left);
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({ status: 'rejected', reason: 'too-fast' });
  });
});

describe('AFK: both seats send the same log that ends in a long idle stretch', () => {
  const quiet = 1200, idle: FramePair[] = [...frames.slice(0, quiet), ...Array.from({ length: 1900 }, (_, i) => [frames[quiet + i]?.[0] ?? IDLE, IDLE] as const)];

  it('settles at the second log with the client AFK rule, read from the log in ticks', async () => {
    const r = await playing();
    const end = stateAt(idle, idle.length);
    expect(end.out.finish).toBeNull();
    expect((await r.submit(r.a, idle)).json()).toEqual({ status: 'pending' });
    const second = await r.submit(r.b, idle);
    expect(second.statusCode).toBe(200);
    const expected = decideAfk('x', { sets: end.out.state.sets, score: end.out.state.score, setScores: end.out.state.setScores }, [null, end.out.activity.lastActive[1]! + 1800]);
    expect(expected.kind).toBe('scored');
    expect(second.json()).toMatchObject({ status: 'accepted', result: { ending: 'afk', ticks: idle.length, checksum: end.checksum, winner: expected.kind === 'scored' ? expected.winner : -1, basis: expected.kind === 'scored' ? expected.basis : '' } });
  });

  it('the same unfinished log without an idle side waits for the deadline and the departure rule', async () => {
    const r = await playing();
    const short = frames.slice(0, 2000);
    expect((await r.submit(r.a, short)).statusCode).toBe(202);
    expect((await r.submit(r.b, short)).statusCode).toBe(202);
    r.advance(91 * SECOND);
    expect((await r.status(r.a)).json()).toEqual({ status: 'void', reason: 'unwitnessed' });
  });
});

describe('due tickets settle without a request', () => {
  it('the sweep closes a ticket whose deadline passed', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.b, frames, frames.length - 60)).statusCode).toBe(204);
    expect((await r.post(r.a, resultUrl(r.id), submissionOf(fx))).statusCode).toBe(202);
    r.advance(91 * SECOND);
    expect(await r.store.matches.settleDue(r.now(), 50)).toBe(1);
    expect(await r.store.matches.settleDue(r.now(), 50)).toBe(0);
    expect((await r.status(r.b)).json()).toMatchObject({ status: 'settled' });
  });
  it('with MATCH_VERIFY on, a timer runs the same sweep', async () => {
    const r = await playing({ sweepMs: 5 });
    expect((await r.checkpoint(r.b, frames, frames.length - 60)).statusCode).toBe(204);
    expect((await r.post(r.a, resultUrl(r.id), submissionOf(fx))).statusCode).toBe(202);
    r.advance(91 * SECOND);
    await new Promise(resolve => { setTimeout(resolve, 60); });
    expect(await r.store.matches.settleDue(r.now(), 50)).toBe(0);
    expect((await r.status(r.a)).json()).toMatchObject({ status: 'settled', verdict: { result: { ending: 'one-receipt' } } });
  });
});
