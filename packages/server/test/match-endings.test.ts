import { afterEach, describe, expect, it } from 'vitest';
import { CANONICAL_VERSION, decideAfk, startResimulation, type FramePair } from '@wobble/shared/match';
import { decodeFrames, driveLog, IDLE } from '../../../tests/fixtures/conformance/conformance';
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
    /** The status read of another server on the same store: a deploy with another canonical version. */
    statusOn: async (version: string, who: Account) => {
      const other = await buildApp({ store, ...auth.deps, matches: { enabled: true, now: () => now, newSeed: () => fx.seed, sweepMs: 0, version } } as AppDeps);
      closers.push(() => other.close());
      return other.inject({ method: 'GET', url: statusUrl(id), headers: who.headers });
    },
    disabled: async (sweepMs: number) => {
      const off = await buildApp({ store, ...auth.deps, matches: { enabled: false, now: () => now, sweepMs } } as AppDeps);
      closers.push(() => off.close());
      return off;
    },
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

/** The state after every 30th tick of the honest fixture, from one re-simulation. */
const STRIDE = 30;
const trail = startResimulation(head, frames[Symbol.iterator](), Array.from({ length: Math.floor(frames.length / STRIDE) }, (_, i) => (i + 1) * STRIDE)).advance(Infinity)!.marks;
const lead = (v: readonly [number, number]): 0 | 1 | null => (v[0] === v[1] ? null : v[0] > v[1] ? 0 : 1);
/** The rule of an early end: won sets decide, then points of the running set. */
const leaderAt = (tick: number): 0 | 1 | null => { const m = trail.find(k => k.tick === tick)!; return lead(m.evidence.sets) ?? lead(m.evidence.score); };
const strideWhere = (pred: (m: (typeof trail)[number]) => boolean): number => trail.find(pred)!.tick;
const end = frames.length, winner = fx.expected.winner as 0 | 1, loser = (1 - winner) as 0 | 1;
const resultOf = (res: { json(): unknown }) => (res.json() as { status: string; verdict?: { status: string; result: Record<string, unknown> }; reason?: string });

describe('one receipt: the other seat never sends its log', () => {
  it('counts a finished log when the silent seat confirmed its final state at the game-over tick', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.b, frames, end)).statusCode).toBe(204);
    expect((await r.post(r.a, resultUrl(r.id), submissionOf(fx))).statusCode).toBe(202);
    r.advance(60 * SECOND);
    expect(resultOf(await r.status(r.a))).toMatchObject({ status: 'open', verdict: { status: 'pending' } });
    r.advance(31 * SECOND);
    expect(resultOf(await r.status(r.a))).toMatchObject({ status: 'settled', verdict: { status: 'accepted', result: { ending: 'one-receipt', winner, ticks: fx.expected.ticks, checksum: checksumOf(fx) } } });
    expect((await r.post(r.a, resultUrl(r.id), submissionOf(fx))).statusCode).toBe(200);
    expect(resultOf(await r.status(r.b))).toMatchObject({ status: 'settled', verdict: { status: 'accepted' } });
  });

  it('attack: ten unconfirmed seconds at the end decide nothing; only the state the silent seat confirmed counts', async () => {
    const r = await playing();
    const t = Math.floor((end - 120) / STRIDE) * STRIDE, at = stateAt(frames, t);
    expect((await r.checkpoint(r.b, frames, t)).statusCode).toBe(204);
    expect((await r.post(r.a, resultUrl(r.id), submissionOf(fx))).statusCode).toBe(202);
    r.advance(91 * SECOND);
    const res = resultOf(await r.status(r.a));
    expect(res.verdict?.result.ending).not.toBe('one-receipt');
    expect(res).toMatchObject({ status: 'settled', verdict: { result: { ending: 'departure', ticks: t, checksum: at.checksum, score: at.out.state.score, sets: at.out.state.sets, winner: leaderAt(t) } } });
  });

  it('attack: a late checkpoint still confirms a finished log sent before it', async () => {
    const r = await playing();
    expect((await r.post(r.a, resultUrl(r.id), submissionOf(fx))).statusCode).toBe(202);
    r.advance(10 * SECOND);
    expect((await r.checkpoint(r.b, frames, end)).statusCode).toBe(204);
    r.advance(91 * SECOND);
    expect(resultOf(await r.status(r.a))).toMatchObject({ status: 'settled', verdict: { result: { ending: 'one-receipt', winner } } });
  });

  it('attack: a confirmation found in one log never authorises a different finished log', async () => {
    const r = await playing();
    // Seat 0 sends a finished log of its own making (it wins against a standing opponent) ...
    const forged = driveLog(fx.seed, head.rules, [2, null]).frames;
    const forgedEnd = stateAt(forged, forged.length);
    expect(forgedEnd.out.finish?.winner).toBe(0);
    // ... after both played the honest match to tick t, close to the forged log's end.
    const t = Math.ceil((forged.length - 600) / STRIDE) * STRIDE, at = stateAt(frames, t);
    expect(t).toBeLessThan(end);
    expect((await r.checkpoint(r.a, frames, t)).statusCode).toBe(204);
    expect((await r.submit(r.b, frames.slice(0, t + 10))).statusCode).toBe(202);
    expect((await r.submit(r.a, forged)).statusCode).toBe(202);
    r.advance(91 * SECOND);
    const res = resultOf(await r.status(r.a));
    expect(res.verdict?.result.ending).not.toBe('one-receipt');
    expect(res.verdict?.result.checksum).not.toBe(forgedEnd.checksum);
    expect(res).toMatchObject({ status: 'settled', verdict: { result: { ending: 'departure', ticks: t, score: at.out.state.score, winner: leaderAt(t) } } });
  });

  it('without any confirmation of the silent seat, nothing is settled', async () => {
    const r = await playing();
    expect((await r.post(r.a, resultUrl(r.id), submissionOf(fx))).statusCode).toBe(202);
    r.advance(91 * SECOND);
    expect(resultOf(await r.status(r.a))).toEqual({ status: 'void', reason: 'unattested' });
  });

  it('two different finished logs disagree', async () => {
    const r = await playing();
    const forged = driveLog(fx.seed, head.rules, [2, null]).frames;
    expect((await r.post(r.a, resultUrl(r.id), submissionOf(fx))).statusCode).toBe(202);
    const res = await r.submit(r.b, forged);
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({ status: 'rejected', reason: 'disagree' });
  });
});

describe('early end: the mutually confirmed score decides, presence never does', () => {
  const cut = 2000, left = frames.slice(0, cut);

  it('an unfinished online log waits, then settles from the latest state both seats confirmed', async () => {
    const r = await playing();
    const t = 1800, at = stateAt(frames, t);
    expect(leaderAt(t)).not.toBeNull();
    expect((await r.checkpoint(r.b, frames, t)).statusCode).toBe(204);
    const sent = await r.submit(r.a, left);
    expect(sent.statusCode).toBe(202);
    expect(sent.json()).toEqual({ status: 'pending' });
    r.advance(91 * SECOND);
    expect(resultOf(await r.status(r.b))).toMatchObject({ status: 'settled', verdict: { status: 'accepted', result: { ending: 'departure', winner: leaderAt(t), ticks: t, checksum: at.checksum, score: at.out.state.score, setScores: at.out.state.setScores } } });
  });

  it('attack: the trailing seat resends an old checkpoint after the leader left and still does not win', async () => {
    const r = await playing();
    const t = strideWhere(m => (lead(m.evidence.sets) ?? lead(m.evidence.score)) === winner);
    const trailing = winner === 0 ? r.b : r.a, leading = winner === 0 ? r.a : r.b;
    expect((await r.checkpoint(trailing, frames, t)).statusCode).toBe(204);
    expect((await r.post(leading, resultUrl(r.id), submissionOf(fx))).statusCode).toBe(202);
    r.advance(20 * SECOND);
    expect((await r.checkpoint(trailing, frames, t)).statusCode).toBe(204);
    r.advance(91 * SECOND);
    expect(resultOf(await r.status(r.a))).toMatchObject({ status: 'settled', verdict: { result: { winner, ticks: t } } });
    expect(loser).not.toBe(winner);
  });

  it('a checkpoint that does not match the log confirms nothing', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.b, frames, 1800, 777)).statusCode).toBe(204);
    expect((await r.submit(r.a, left)).statusCode).toBe(202);
    r.advance(91 * SECOND);
    expect(resultOf(await r.status(r.a))).toEqual({ status: 'void', reason: 'unattested' });
  });

  it('a leave before any point is no result', async () => {
    const r = await playing();
    expect(stateAt(frames, 30).out.state.score).toEqual([0, 0]);
    expect((await r.checkpoint(r.b, frames, 30)).statusCode).toBe(204);
    expect((await r.submit(r.a, frames.slice(0, 60))).statusCode).toBe(202);
    r.advance(91 * SECOND);
    expect(resultOf(await r.status(r.a))).toEqual({ status: 'void', reason: 'untouched' });
  });

  it('only progress moves the deadline: a repeated checkpoint does not, and ten minutes after the first log is the limit', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.b, frames, 1800)).statusCode).toBe(204);
    expect((await r.submit(r.a, left)).statusCode).toBe(202);
    r.advance(60 * SECOND);
    expect((await r.checkpoint(r.b, frames, 1830)).statusCode).toBe(204); // progress: due now 90 s from here
    r.advance(60 * SECOND);
    expect((await r.checkpoint(r.b, frames, 1830)).statusCode).toBe(204); // a repeat: due stays
    r.advance(29 * SECOND);
    expect(resultOf(await r.status(r.a))).toMatchObject({ status: 'open' });
    r.advance(2 * SECOND);
    expect(resultOf(await r.status(r.a))).toMatchObject({ status: 'settled', verdict: { result: { ticks: 1830 } } });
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
    const fin = stateAt(idle, idle.length);
    expect(fin.out.finish).toBeNull();
    expect((await r.submit(r.a, idle)).json()).toEqual({ status: 'pending' });
    const second = await r.submit(r.b, idle);
    expect(second.statusCode).toBe(200);
    const expected = decideAfk('x', { sets: fin.out.state.sets, score: fin.out.state.score, setScores: fin.out.state.setScores }, [null, fin.out.activity.lastActive[1]! + 1800]);
    expect(expected.kind).toBe('scored');
    expect(second.json()).toMatchObject({ status: 'accepted', result: { ending: 'afk', ticks: idle.length, checksum: fin.checksum, winner: expected.kind === 'scored' ? expected.winner : -1, basis: expected.kind === 'scored' ? expected.basis : '' } });
  });

  it('the same unfinished log without an idle side is decided at the deadline by its score', async () => {
    const r = await playing();
    const t = 1800, short = frames.slice(0, t);
    expect((await r.submit(r.a, short)).statusCode).toBe(202);
    expect((await r.submit(r.b, short)).statusCode).toBe(202);
    r.advance(91 * SECOND);
    expect(resultOf(await r.status(r.a))).toMatchObject({ status: 'settled', verdict: { result: { ending: 'departure', ticks: t, winner: leaderAt(t) } } });
  });
});

describe('version, switch and sweep', () => {
  it('attack: a deploy with another version voids a due ticket before any deadline decision', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.b, frames, end)).statusCode).toBe(204);
    expect((await r.post(r.a, resultUrl(r.id), submissionOf(fx))).statusCode).toBe(202);
    r.advance(91 * SECOND);
    expect(resultOf(await r.statusOn('sim-0.economy-0', r.a))).toEqual({ status: 'void', reason: 'version' });
    expect(resultOf(await r.status(r.a))).toEqual({ status: 'void', reason: 'version' });
  });

  it('with MATCH_VERIFY off, neither new route exists and no sweep runs', async () => {
    const r = await playing();
    let swept = 0;
    const real = r.store.matches.settleDue.bind(r.store.matches);
    r.store.matches.settleDue = async (...args) => { swept++; return real(...args); };
    const off = await r.disabled(5);
    expect((await off.inject({ method: 'POST', url: checkpointUrl(r.id), headers: { ...r.a.headers, 'content-type': 'application/json' }, payload: JSON.stringify({ tick: 0, checksum: 0 }) })).statusCode).toBe(404);
    expect((await off.inject({ method: 'GET', url: statusUrl(r.id), headers: r.a.headers })).statusCode).toBe(404);
    await new Promise(resolve => { setTimeout(resolve, 40); });
    expect(swept).toBe(0);
  });

  it('the sweep closes a ticket whose deadline passed, once', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.b, frames, end)).statusCode).toBe(204);
    expect((await r.post(r.a, resultUrl(r.id), submissionOf(fx))).statusCode).toBe(202);
    r.advance(91 * SECOND);
    const [first, second] = await Promise.all([r.store.matches.settleDue(r.now(), 50, CANONICAL_VERSION), r.store.matches.settleDue(r.now(), 50, CANONICAL_VERSION)]);
    expect(first + second).toBe(1);
    expect(resultOf(await r.status(r.b))).toMatchObject({ status: 'settled' });
  });

  it('with MATCH_VERIFY on, a timer runs the same sweep', async () => {
    const r = await playing({ sweepMs: 5 });
    expect((await r.checkpoint(r.b, frames, end)).statusCode).toBe(204);
    expect((await r.post(r.a, resultUrl(r.id), submissionOf(fx))).statusCode).toBe(202);
    r.advance(91 * SECOND);
    await new Promise(resolve => { setTimeout(resolve, 60); });
    expect(await r.store.matches.settleDue(r.now(), 50, CANONICAL_VERSION)).toBe(0);
    expect(resultOf(await r.status(r.a))).toMatchObject({ status: 'settled', verdict: { result: { ending: 'one-receipt' } } });
  });
});
