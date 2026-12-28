import { memoryWorld } from '../src/memory-world';
import { createHash, randomBytes } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CANONICAL_VERSION, decideAfk, startResimulation, type FramePair } from '@wobble/shared/match';
import { decodeFrames, driveLog, IDLE } from '../../../tests/fixtures/conformance/conformance';
import type { AppDeps } from '../src/app';
import { testApp } from './test-app';
import { MATCH_TICKET_TTL_MS } from '@wobble/shared';
import { matchDigest } from '../src/match-digest';
import { DEFAULT_ENDINGS, decide } from '../src/match-endings';
import type { StoredTicket } from '../src/match-store';
import { MATCH_BUDGET_BUCKETS } from '../src/match-verifier';
import { AuthBudgets } from '../src/http/auth-budgets';
import { authDeps, checksumOf, fixtureOf, joinBody, joinUrl, login, logOf, request, resultUrl, submissionOf, TICKETS, type Account } from './match-http';

// Non-normal endings of an online ticket (#1078, slice 3): server checkpoints, evidence, one receipt, departure and AFK.
// Rule: design note section 9 (the design on #1078, approved 2026-11-19): decision table 9.4, threats 9.6, bounds 9.7.
const closers: (() => Promise<void>)[] = [];
afterEach(async () => { vi.restoreAllMocks(); for (const close of closers.splice(0)) await close(); });

/** Captures the `result-rejected` lines (#1469). */
function rejectedLines(): () => unknown[] {
  const lines: string[] = [];
  vi.spyOn(console, 'info').mockImplementation((...args: unknown[]) => { lines.push(args.map(String).join(' ')); });
  return () => lines.filter(l => l.startsWith('{')).map(l => JSON.parse(l) as { event?: string }).filter(l => l.event === 'result-rejected');
}

const SECOND = 1000;
const fx = fixtureOf('online-turbo-bo3');
const frames = decodeFrames(fx.frames);
const head = { seed: fx.seed, rules: { ...fx.rules } };
/** The state after `n` frames of `log`, as the client's checkpoint (and a re-simulation of the log) sees it. */
function stateAt(log: readonly FramePair[], n: number) {
  const out = startResimulation(head, log.slice(0, n)[Symbol.iterator]()).advance(Infinity)!;
  return { checksum: out.checksum >>> 0, out };
}
/**
 * The checkpoint digest of the wire contract (design note 9.3), written apart from the server's code as a slice 5 client
 * would: a SHA-256 chain over the ticket id and 16 bytes per frame pair, one link per 30 frames, sent as 128-bit hex.
 */
function digestAt(id: string, log: readonly FramePair[], tick: number): string {
  let d = createHash('sha256').update('wobble-match-chain/1').update(Buffer.from([0])).update(id, 'utf8').digest();
  for (let k = 0; k < tick / 30; k++) {
    const block = Buffer.alloc(30 * 16);
    for (let i = 0; i < 30; i++) {
      log[k * 30 + i]!.forEach((f, side) => {
        const o = i * 16 + side * 8;
        block.writeUInt8((f.left ? 1 : 0) | (f.right ? 2 : 0) | (f.jump ? 4 : 0) | (f.jumpPressed ? 8 : 0), o);
        block.writeInt16LE(Math.round(f.axis * 1024), o + 1);
        block.writeUInt8(f.dragX === null ? 0 : 1, o + 3);
        block.writeInt32LE(f.dragX === null ? 0 : Math.round(f.dragX), o + 4);
      });
    }
    d = createHash('sha256').update(d).update(block).digest();
  }
  return d.subarray(0, 16).toString('hex');
}
const junk = (): string => randomBytes(16).toString('hex');
const checkpointUrl = (id: string): string => `/account/matches/tickets/${id}/checkpoint`;
const statusUrl = (id: string): string => `/account/matches/tickets/${id}`;

async function setup(matches: Partial<NonNullable<AppDeps['matches']>> = {}, ticket: Record<string, unknown> = request(fx)) {
  let now = 10_000_000;
  const { store, auth: authStore } = memoryWorld(() => now);
  const auth = authDeps(authStore, () => now);
  const app = await testApp({ store, ...auth.deps, matches: { enabled: true, newSeed: () => fx.seed, sweepMs: 0, ...matches } } as AppDeps);
  closers.push(() => app.close());
  const post = (a: Account, url: string, payload: unknown) => app.inject({ method: 'POST', url, headers: { ...a.headers, 'content-type': 'application/json' }, payload: JSON.stringify(payload) });
  const get = (a: Account, url: string) => app.inject({ method: 'GET', url, headers: a.headers });
  const a = await login(app, store, auth.token, 'host'), b = await login(app, store, auth.token, 'guest');
  const issued = await post(a, TICKETS, ticket);
  expect(issued.statusCode).toBe(201);
  const id = (issued.json() as { id: string }).id;
  return {
    app, store, post, get, a, b, id,
    advance: (ms: number) => { now += ms; },
    now: () => now,
    join: async () => { expect((await post(b, joinUrl(id), joinBody())).statusCode).toBe(200); },
    /** A checkpoint of `log` after `tick` frames; `digest` overrides the honest one. The u32 checksum rides along as the client's desync hint. */
    checkpoint: (who: Account, log: readonly FramePair[], tick: number, digest = digestAt(id, log, tick)) => post(who, checkpointUrl(id), { tick, digest, checksum: stateAt(log, tick).checksum }),
    junkCheckpoint: (who: Account, tick: number) => post(who, checkpointUrl(id), { tick, digest: junk(), checksum: 1 }),
    submit: (who: Account, log: readonly FramePair[], checksum = stateAt(log, log.length).checksum) => post(who, resultUrl(id), { ...logOf([...log]), checksum }),
    status: (who: Account) => get(who, statusUrl(id)),
    /** The status read of another server on the same store: a deploy with another canonical version. */
    statusOn: async (version: string, who: Account) => {
      const other = await testApp({ store, ...auth.deps, matches: { enabled: true, newSeed: () => fx.seed, sweepMs: 0, version } } as AppDeps);
      closers.push(() => other.close());
      return other.inject({ method: 'GET', url: statusUrl(id), headers: who.headers });
    },
    disabled: async (sweepMs: number) => {
      const off = await testApp({ store, ...auth.deps, matches: { enabled: false, sweepMs } } as AppDeps);
      closers.push(() => off.close());
      return off;
    },
  };
}
type Rig = Awaited<ReturnType<typeof setup>>;
/** Joined, and five minutes of play behind it, so the complete Turbo fixture is not ahead of the server's clock. */
async function playing(m: Partial<NonNullable<AppDeps['matches']>> = {}): Promise<Rig> {
  const r = await setup(m);
  await r.join();
  r.advance(300 * SECOND);
  return r;
}

describe('match checkpoints', () => {
  it('a seat of a joined online ticket reports its tick and digest; the ticket shows it to that seat', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.a, frames, 1200)).statusCode).toBe(204);
    expect((await r.checkpoint(r.b, frames, 1170)).statusCode).toBe(204);
    const seen = await r.status(r.a);
    expect(seen.statusCode).toBe(200);
    expect(seen.json()).toMatchObject({ status: 'open', verdict: { status: 'pending' } });
  });

  it('refuses before the join, on a local ticket, for a stranger and on a malformed body', async () => {
    const r = await setup();
    expect((await r.checkpoint(r.a, frames, 30)).statusCode).toBe(409);
    expect((await r.checkpoint(r.a, frames, 30)).json()).toEqual({ error: 'ticket-unjoined' });
    expect((await r.checkpoint(r.b, frames, 30)).statusCode).toBe(404);
    const digest = junk();
    for (const body of [{}, { tick: 30 }, { tick: -30, digest }, { tick: 0, digest }, { tick: 31, digest }, { tick: 30.5, digest }, { tick: 30, digest: 'XYZ' }, { tick: 30, digest: digest.slice(1) },
      { tick: 30, digest, checksum: 2 ** 32 }, { tick: 30, digest, extra: 1 }]) {
      expect((await r.post(r.a, checkpointUrl(r.id), body)).statusCode, JSON.stringify(body)).toBe(400);
    }
    const bot = fixtureOf('bot-hard-win');
    const local = await r.post(r.a, TICKETS, request(bot));
    expect((await r.post(r.a, checkpointUrl((local.json() as { id: string }).id), { tick: 30, digest })).json()).toEqual({ error: 'ticket-not-online' });
  });

  it('a tick never goes back, a repeated tick keeps its digest, and no tick runs ahead of the server clock', async () => {
    const r = await setup();
    await r.join();
    r.advance(10 * SECOND);
    // Turbo: 10 s at 75 ticks/s, 5 % slack and 300 ticks allowance: 1087 ticks are the most a real client can have played.
    expect((await r.checkpoint(r.a, frames, 1110)).json()).toEqual({ error: 'checkpoint-ahead' });
    expect((await r.checkpoint(r.a, frames, 600)).statusCode).toBe(204);
    expect((await r.checkpoint(r.a, frames, 570)).json()).toEqual({ error: 'checkpoint-regress' });
    const conflict = await r.checkpoint(r.a, frames, 600, junk());
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json()).toEqual({ error: 'checkpoint-conflict' });
    expect((await r.checkpoint(r.a, frames, 600)).statusCode).toBe(204);
  });
});

/** The state after every 30th tick of the honest fixture, from one re-simulation. */
const STRIDE = 30;
const trail = startResimulation(head, frames[Symbol.iterator](), Array.from({ length: Math.floor(frames.length / STRIDE) }, (_, i) => (i + 1) * STRIDE)).advance(Infinity)!.marks;
const lead = (v: readonly [number, number]): 0 | 1 | null => (v[0] === v[1] ? null : v[0] > v[1] ? 0 : 1);
/** The rule of an early end: won sets decide, then points of the running set. */
const leaderAt = (tick: number): 0 | 1 | null => { const m = trail.find(k => k.tick === tick)!; return lead(m.evidence.sets) ?? lead(m.evidence.score); };
const winner = fx.expected.winner as 0 | 1;
const resultOf = (res: { json(): unknown }) => (res.json() as { status: string; verdict?: { status: string; result: Record<string, unknown> }; reason?: string });

/**
 * The match as seat 0 (side 0) finishes it alone: the honest fixture up to `from`, then side 0 played by a bot against a
 * side 1 that no longer moves. Side 1 leads at the checkpoint and wins the honest log; side 0 can win by continuing alone.
 */
const comeback = (from: number): FramePair[] => driveLog(fx.seed, head.rules, [2, null], 60 * 60 * 30, undefined, frames.slice(0, from)).frames as FramePair[];
/** Version-5 fixture: side 1 leads here (1:2 in the first set), before either seat goes silent. */
const LEADING = 2610;
const won = comeback(LEADING), wonEnd = stateAt(won, won.length);
/** The last stride tick of the honest fixture: the remaining tail is shorter than one stride. */
const LAST = Math.floor(frames.length / STRIDE) * STRIDE;
/** A stride tick whose tail to the fixture's end is still within `MAX_TAIL_TICKS` (240). */
const NEAR = LAST - 7 * STRIDE;
/** The fixture up to NEAR, then both sides hold right to its full length: an unfinished equal-length log that differs inside the tail. */
const junkTail: FramePair[] = [...frames.slice(0, NEAR), ...Array.from({ length: frames.length - NEAR }, () => [{ ...IDLE, right: true }, { ...IDLE, right: true }] as FramePair)];

describe('fixtures', () => {
  it('side 1 leads at the confirmed state; the finished log of side 0 wins from there; the junk tail does not finish', () => {
    expect(winner).toBe(1);
    expect(leaderAt(LEADING)).toBe(1);
    expect(wonEnd.out.finish?.winner).toBe(0);
    expect(won.length).toBeLessThan(frames.length);
    expect(frames.length - NEAR).toBeLessThanOrEqual(240);
    expect(stateAt(junkTail, junkTail.length).out.finish).toBeNull();
  });
});

describe('design threats (section 9.6): each attack of one seat alone', () => {
  it('A: the leader goes silent; the staying seat polls for 90 s and wins departure with its own log', async () => {
    const r = await playing();
    const ticks = LEADING + 270;
    expect((await r.checkpoint(r.a, frames, LEADING)).statusCode).toBe(204);
    expect((await r.checkpoint(r.b, frames, LEADING)).statusCode).toBe(204);
    expect((await r.submit(r.a, frames.slice(0, ticks))).statusCode).toBe(202);
    r.advance(60 * SECOND);
    expect(resultOf(await r.status(r.a))).toMatchObject({ status: 'open' });
    r.advance(31 * SECOND);
    const end = stateAt(frames, ticks);
    expect(resultOf(await r.status(r.a))).toMatchObject({ status: 'settled', verdict: { result: { ending: 'departure', winner: 0, ticks, checksum: end.checksum, score: end.out.state.score, longest: end.out.state.stats.longest } } });
    expect(end.out.state.stats.longest).toBeGreaterThan(0);
  });

  it('B: 32 junk checkpoints after the confirmed state do not push it out; the staying seat wins on it', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.a, frames, LEADING)).statusCode).toBe(204);
    expect((await r.checkpoint(r.b, frames, LEADING)).statusCode).toBe(204);
    for (let i = 1; i <= 32; i++) expect((await r.junkCheckpoint(r.a, LEADING + i * STRIDE)).statusCode).toBe(204);
    // The staying seat's log ends before the junk ticks, so only the kept mutual state lets R5 decide (no divergence).
    expect((await r.submit(r.b, frames.slice(0, LEADING + 15))).statusCode).toBe(202);
    r.advance(91 * SECOND);
    expect(resultOf(await r.status(r.b))).toMatchObject({ status: 'settled', verdict: { result: { ending: 'departure', winner: 1, ticks: LEADING + 15 } } });
  });

  it('C: a checkpoint with the right u32 checksum but another link confirms nothing; it is evidence, never a win', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.b, frames, 1800, junk())).statusCode).toBe(204);
    expect((await r.submit(r.a, frames.slice(0, 2000))).statusCode).toBe(202);
    r.advance(91 * SECOND);
    expect(resultOf(await r.status(r.a))).toEqual({ status: 'void', reason: 'diverged' });
  });

  it('D: a fabricated finished log after the first mutual checkpoint, while the other seat plays on, never settles for its sender', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.a, frames, LEADING)).statusCode).toBe(204);
    expect((await r.checkpoint(r.b, frames, LEADING)).statusCode).toBe(204);
    expect((await r.submit(r.a, won)).statusCode).toBe(202);
    for (let i = 1; i <= 2; i++) {
      r.advance(30 * SECOND);
      expect((await r.checkpoint(r.b, frames, LEADING + i * 120)).statusCode).toBe(204); // diverges from the log: stored as evidence
    }
    r.advance(31 * SECOND);
    expect(resultOf(await r.status(r.a))).toMatchObject({ status: 'open' });
    r.advance(30 * SECOND);
    expect(resultOf(await r.status(r.a))).toEqual({ status: 'void', reason: 'diverged' });
  });

  it('D2: a finished log longer than the wall clock allows is refused as too-fast; the ticket stays open', async () => {
    const rejected = rejectedLines();
    const r = await setup();
    await r.join();
    r.advance(10 * SECOND);
    const res = await r.post(r.a, resultUrl(r.id), submissionOf(fx));
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({ status: 'rejected', reason: 'too-fast' });
    expect(rejected()).toEqual([{ event: 'result-rejected', ticket: r.id, seat: 0, reason: 'too-fast' }]);
    expect(resultOf(await r.status(r.a))).toMatchObject({ status: 'open' });
  });

  it('E: a consistent shorter objection from a live seat does not lose at once', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.a, frames, 1200)).statusCode).toBe(204);
    expect((await r.checkpoint(r.b, frames, 1200)).statusCode).toBe(204);
    expect((await r.post(r.a, resultUrl(r.id), submissionOf(fx))).statusCode).toBe(202);
    const objection = await r.submit(r.b, frames.slice(0, 3000));
    expect(objection.statusCode).toBe(202);
    expect(objection.json()).toEqual({ status: 'pending' });
    expect(resultOf(await r.status(r.b))).toMatchObject({ status: 'open' });
  });

  it('F: a junk log of equal length after a finished log with a short tail does not close the ticket; the finished log wins at its objection end', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.a, frames, NEAR)).statusCode).toBe(204);
    expect((await r.checkpoint(r.b, frames, NEAR)).statusCode).toBe(204);
    expect((await r.post(r.a, resultUrl(r.id), submissionOf(fx))).statusCode).toBe(202);
    const junkLog = await r.submit(r.b, junkTail);
    expect(junkLog.statusCode).toBe(202);
    r.advance(89 * SECOND);
    expect(resultOf(await r.status(r.b))).toMatchObject({ status: 'open' });
    r.advance(2 * SECOND);
    expect(resultOf(await r.status(r.b))).toMatchObject({ status: 'settled', verdict: { result: { ending: 'one-receipt', winner, ticks: frames.length, checksum: checksumOf(fx) } } });
  });

  it('G: an objection received before the objection end but stored after it counts', async () => {
    let slow = 0;
    const r = await playing({ digest: async (...args: Parameters<typeof matchDigest>) => { r.advance(slow); return matchDigest(...args); } });
    expect((await r.checkpoint(r.a, frames, 1200)).statusCode).toBe(204);
    expect((await r.checkpoint(r.b, frames, 1200)).statusCode).toBe(204);
    r.advance(5 * SECOND);
    expect((await r.post(r.a, resultUrl(r.id), submissionOf(fx))).statusCode).toBe(202);
    r.advance(89 * SECOND);
    expect(resultOf(await r.status(r.a))).toMatchObject({ status: 'open' }); // seat 1 is silent for 94 s, the objection time has 1 s left
    r.advance(SECOND / 2);
    slow = 2 * SECOND; // the verifier queue: received at 89.5 s, stored at 91.5 s
    const objection = await r.submit(r.b, frames.slice(0, 3000));
    expect(objection.statusCode).toBe(202);
    expect(resultOf(await r.status(r.a))).toMatchObject({ status: 'open' });
    // Final outcome: seat 1 stays in contact and the finished log's tail is long, so no seat wins: void at the cap.
    for (let i = 1; i <= 8; i++) {
      r.advance(60 * SECOND);
      expect(resultOf(await r.status(r.b))).toMatchObject({ status: 'open' });
    }
    r.advance(30 * SECOND);
    expect(resultOf(await r.status(r.b))).toEqual({ status: 'void', reason: 'unconfirmed' });
  });

  it('H: a finished log 10 s before expiry; an objection after expiry is accepted', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.a, frames, 1200)).statusCode).toBe(204);
    expect((await r.checkpoint(r.b, frames, 1200)).statusCode).toBe(204);
    r.advance(MATCH_TICKET_TTL_MS - 300 * SECOND - 10 * SECOND);
    expect((await r.post(r.a, resultUrl(r.id), submissionOf(fx))).statusCode).toBe(202);
    r.advance(20 * SECOND);
    const objection = await r.submit(r.b, frames.slice(0, 3000));
    expect(objection.statusCode).toBe(202);
    expect((await r.checkpoint(r.b, frames, 3000)).statusCode).toBe(204);
    // Final outcome: seat 1 stays in contact, the tail is long: void at the cap, 10 min after the finished log.
    for (let i = 1; i <= 9; i++) {
      r.advance(60 * SECOND);
      expect(resultOf(await r.status(r.b))).toMatchObject({ status: 'open' });
    }
    r.advance(41 * SECOND);
    expect(resultOf(await r.status(r.b))).toEqual({ status: 'void', reason: 'unconfirmed' });
  });

  it('I: without any state both seats confirmed, a finished log alone settles nothing: void unattested at the cap', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.b, frames, 1200)).statusCode).toBe(204);
    expect((await r.post(r.b, resultUrl(r.id), submissionOf(fx))).statusCode).toBe(202);
    r.advance(91 * SECOND);
    expect(resultOf(await r.status(r.b))).toMatchObject({ status: 'open' });
    r.advance(509 * SECOND);
    expect(resultOf(await r.status(r.b))).toEqual({ status: 'void', reason: 'unattested' });
  });

  it('K: an online log with a wrong end checksum is refused; the ticket stays open and the seat may send again', async () => {
    const r = await playing();
    const res = await r.submit(r.a, frames.slice(0, 2000), 1);
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({ status: 'rejected', reason: 'checksum' });
    expect(resultOf(await r.status(r.a))).toMatchObject({ status: 'open' });
    expect((await r.submit(r.a, frames.slice(0, 2000))).statusCode).toBe(202);
  });

  it('L: custom speed 1.5 checkpoints at 90 ticks/s are not ahead; the bound counts from the join', async () => {
    const base = request(fx);
    const fast = await setup({}, { ...base, rules: { ...base.rules, custom: { ...base.rules.custom, on: true, speed: 1.5 } } });
    await fast.join();
    fast.advance(60 * SECOND);
    // 60 s at 90 ticks/s: 5400 ticks; the bound is 60 × 90 × 1.05 + 300 = 5970.
    expect((await fast.junkCheckpoint(fast.a, 5400)).statusCode).toBe(204);
    expect((await fast.junkCheckpoint(fast.a, 6000)).json()).toEqual({ error: 'checkpoint-ahead' });
    const late = await setup();
    late.advance(100 * SECOND);
    await late.join();
    late.advance(10 * SECOND);
    // Turbo, 10 s since the join: 10 × 75 × 1.05 + 300 = 1087.
    expect((await late.junkCheckpoint(late.a, 1260)).json()).toEqual({ error: 'checkpoint-ahead' });
  });

  it('X: both seats keep polling without agreement: void at the cap, never a win', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.a, frames, LEADING)).statusCode).toBe(204);
    expect((await r.checkpoint(r.b, frames, LEADING)).statusCode).toBe(204);
    expect((await r.submit(r.a, frames.slice(0, LEADING + 470))).statusCode).toBe(202);
    expect((await r.submit(r.b, frames.slice(0, LEADING + 1470))).statusCode).toBe(202);
    for (let i = 1; i <= 9; i++) {
      r.advance(60 * SECOND);
      expect(resultOf(await r.status(r.a))).toMatchObject({ status: 'open' });
      expect(resultOf(await r.status(r.b))).toMatchObject({ status: 'open' });
    }
    r.advance(61 * SECOND);
    expect(resultOf(await r.status(r.a))).toEqual({ status: 'void', reason: 'interrupted' });
  });
});

describe('contact is a request the store handles (rule narrowed by the maintainer, 2026-11-19)', () => {
  it('a request the route refuses does not count as contact; an accepted status poll does', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.a, frames, LEADING)).statusCode).toBe(204);
    expect((await r.checkpoint(r.b, frames, LEADING)).statusCode).toBe(204);
    expect((await r.submit(r.a, frames.slice(0, LEADING + 470))).statusCode).toBe(202);
    expect((await r.submit(r.b, frames.slice(0, LEADING + 1470))).statusCode).toBe(202);
    r.advance(30 * SECOND);
    expect((await r.status(r.b)).statusCode).toBe(200); // accepted at 30 s: contact
    r.advance(30 * SECOND);
    expect((await r.post(r.b, checkpointUrl(r.id), { tick: 31, digest: junk() })).statusCode).toBe(400); // refused by the route at 60 s: no contact
    r.advance(59 * SECOND);
    expect(resultOf(await r.status(r.a))).toMatchObject({ status: 'open' }); // 119 s: 89 s after the poll (so the poll counted)
    r.advance(SECOND);
    expect(resultOf(await r.status(r.a))).toMatchObject({ status: 'settled', verdict: { result: { ending: 'departure', winner: 0 } } }); // 120 s: 90 s after the poll (so the refusal did not count)
  });
});

describe('relay 9: the limits never refuse an honest cadence', () => {
  it('a checkpoint every 2 s and a status read every 15 s for 61 minutes are never refused', async () => {
    const r = await setup();
    await r.join();
    const codes: Record<number, number> = {};
    // The clock moves 30 s at a time and the 17 requests due by then are in flight together: the same count in every minute and hour.
    // One at a time, each request costs its own event loop turns, and a busy machine takes the core away at each turn (#2908).
    for (let half = 1; half <= 61 * 2; half++) {
      r.advance(30 * SECOND);
      const checkpoints = Array.from({ length: 15 }, (_, k) => r.junkCheckpoint(r.a, ((half - 1) * 15 + k + 1) * 120));
      for (const { statusCode } of await Promise.all([...checkpoints, r.status(r.a), r.status(r.a)])) codes[statusCode] = (codes[statusCode] ?? 0) + 1;
    }
    expect(codes).toEqual({ 204: 1830, 200: 244 });
  });

  it('two online matches at once on one account keep half of the checkpoint limit free (design 9.9, rule 24)', async () => {
    const r = await setup();
    await r.join();
    // Two matches checkpoint 60 a minute together, and a bursty minute may carry half as many again.
    let refused = 0;
    for (let i = 1; i <= 90; i++) if ((await r.junkCheckpoint(r.a, i * 120)).statusCode === 429) refused++;
    expect(refused).toBe(0);
  });

  it('the budget table holds the checkpoint and status keys of 10 000 playing accounts within the hour', () => {
    const budgets = new AuthBudgets(MATCH_BUDGET_BUCKETS), MINUTE = 60_000, HOUR = 3_600_000;
    let refused = 0;
    for (let a = 0; a < 10_000; a++) {
      const id = `account-${a}`;
      if (!budgets.take([[`m:c:m:${id}`, 120, MINUTE], [`m:c:h:${id}`, 7200, HOUR]], a)) refused++;
      if (!budgets.take([[`m:st:m:${id}`, 20, MINUTE], [`m:st:h:${id}`, 1200, HOUR]], a)) refused++;
    }
    expect(refused).toBe(0);
  });
});

describe('relay 6: a ticket that never held evidence ends at its expiry (orchestrator ruling, round 22)', () => {
  it('status answers expired, with no result, once the 24 h pass; uploads answer ticket-expired', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.a, frames, 1200)).statusCode).toBe(204);
    expect((await r.checkpoint(r.b, frames, 1200)).statusCode).toBe(204); // agreeing checkpoints: no evidence
    r.advance(MATCH_TICKET_TTL_MS);
    expect(resultOf(await r.status(r.a))).toEqual({ status: 'expired' });
    expect((await r.submit(r.b, frames.slice(0, 1500))).json()).toEqual({ error: 'ticket-expired' });
    expect(resultOf(await r.status(r.b))).toEqual({ status: 'expired' });
  });
});

describe('a finished log: R3 with a short tail, R4 against a silent seat', () => {
  it('R3: settles from the finished log when the objection time ends; presence does not extend it', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.a, frames, LAST)).statusCode).toBe(204);
    expect((await r.checkpoint(r.b, frames, LAST)).statusCode).toBe(204);
    expect((await r.post(r.b, resultUrl(r.id), submissionOf(fx))).statusCode).toBe(202);
    r.advance(60 * SECOND);
    expect((await r.checkpoint(r.a, frames, LAST)).statusCode).toBe(204); // a repeat: presence only
    r.advance(29 * SECOND);
    expect(resultOf(await r.status(r.a))).toMatchObject({ status: 'open', verdict: { status: 'pending' } });
    r.advance(2 * SECOND);
    expect(resultOf(await r.status(r.a))).toMatchObject({ status: 'settled', verdict: { status: 'accepted', result: { ending: 'one-receipt', winner, ticks: fx.expected.ticks, checksum: checksumOf(fx) } } });
    expect((await r.post(r.b, resultUrl(r.id), submissionOf(fx))).statusCode).toBe(200);
    expect((await r.post(r.a, resultUrl(r.id), submissionOf(fx))).statusCode).toBe(409);
  });

  it('R4: the seat that led at the last confirmed state goes silent; the finished log of the staying seat wins (accepted risk)', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.a, frames, LEADING)).statusCode).toBe(204);
    expect((await r.checkpoint(r.b, frames, LEADING)).statusCode).toBe(204);
    expect((await r.submit(r.a, won)).statusCode).toBe(202);
    r.advance(91 * SECOND);
    expect(resultOf(await r.status(r.a))).toMatchObject({ status: 'settled', verdict: { result: { ending: 'one-receipt', winner: 0, ticks: won.length, checksum: wonEnd.checksum } } });
  });

  it('R4: level at the last confirmed state, the silent seat cannot void the finished log of the other', async () => {
    const r = await playing();
    const level = 600, early = comeback(level), earlyEnd = stateAt(early, early.length);
    expect(stateAt(frames, level).out.state.score).toEqual([0, 0]);
    expect(earlyEnd.out.finish?.winner).toBe(0);
    expect((await r.checkpoint(r.b, frames, level)).statusCode).toBe(204);
    expect((await r.checkpoint(r.a, frames, level)).statusCode).toBe(204);
    expect((await r.submit(r.a, early)).statusCode).toBe(202);
    r.advance(91 * SECOND);
    expect(resultOf(await r.status(r.a))).toMatchObject({ status: 'settled', verdict: { result: { ending: 'one-receipt', winner: 0, checksum: earlyEnd.checksum } } });
  });

  it('a live seat against a finished log with a long tail: void unconfirmed at the cap', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.a, frames, LEADING)).statusCode).toBe(204);
    expect((await r.checkpoint(r.b, frames, LEADING)).statusCode).toBe(204);
    expect((await r.submit(r.a, won)).statusCode).toBe(202);
    for (let i = 1; i <= 9; i++) {
      r.advance(60 * SECOND);
      expect(resultOf(await r.status(r.b))).toMatchObject({ status: 'open' });
    }
    r.advance(61 * SECOND);
    expect(resultOf(await r.status(r.a))).toEqual({ status: 'void', reason: 'unconfirmed' });
  });

  it('objection with the same log: the normal agreed result', async () => {
    const r = await playing();
    expect((await r.post(r.a, resultUrl(r.id), submissionOf(fx))).statusCode).toBe(202);
    const second = await r.post(r.b, resultUrl(r.id), submissionOf(fx));
    expect(second.statusCode).toBe(200);
    expect((second.json() as { result: Record<string, unknown> }).result.ending).toBeUndefined();
  });

  it('objection with another finished log: stored as a divergence, void after one objection time', async () => {
    const r = await playing();
    expect((await r.post(r.b, resultUrl(r.id), submissionOf(fx))).statusCode).toBe(202);
    const res = await r.submit(r.a, won);
    expect(res.statusCode).toBe(202);
    r.advance(89 * SECOND);
    expect(resultOf(await r.status(r.a))).toMatchObject({ status: 'open' });
    r.advance(2 * SECOND);
    expect(resultOf(await r.status(r.b))).toEqual({ status: 'void', reason: 'diverged' });
  });

  it('objection with an unfinished log that runs past the game over of the finished one: a divergence, void', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.a, frames, LEADING)).statusCode).toBe(204);
    expect((await r.checkpoint(r.b, frames, LEADING)).statusCode).toBe(204);
    expect((await r.submit(r.a, won)).statusCode).toBe(202);
    expect((await r.submit(r.b, frames.slice(0, won.length + 30))).statusCode).toBe(202);
    r.advance(91 * SECOND);
    expect(resultOf(await r.status(r.b))).toEqual({ status: 'void', reason: 'diverged' });
  });

  it('a log after the ticket closed finds it settled', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.a, frames, 1200)).statusCode).toBe(204);
    expect((await r.checkpoint(r.b, frames, 1200)).statusCode).toBe(204);
    expect((await r.post(r.b, resultUrl(r.id), submissionOf(fx))).statusCode).toBe(202);
    r.advance(91 * SECOND);
    expect(resultOf(await r.status(r.b))).toMatchObject({ status: 'settled', verdict: { result: { ending: 'one-receipt' } } });
    expect((await r.submit(r.a, frames.slice(0, 3000))).json()).toEqual({ error: 'ticket-used' });
  });
});

describe('evidence: what both seats confirmed stays, and a seat cannot contradict itself', () => {
  it('attack: a log that contradicts the confirmed state is refused and the ticket stays open', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.a, frames, LEADING)).statusCode).toBe(204);
    expect((await r.checkpoint(r.b, frames, LEADING)).statusCode).toBe(204);
    const forged = driveLog(fx.seed, head.rules, [2, null]).frames as FramePair[];
    expect(forged.length).toBeGreaterThan(LEADING);
    const rejected = rejectedLines();
    const res = await r.submit(r.a, forged);
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({ status: 'rejected', reason: 'contradicts' });
    expect(rejected()).toEqual([{ event: 'result-rejected', ticket: r.id, seat: 0, reason: 'contradicts' }]);
    r.advance(91 * SECOND);
    expect(resultOf(await r.status(r.b))).toMatchObject({ status: 'open' });
    // The refused log counted as presence 91 s ago; the staying seat's own log then wins (R5).
    expect((await r.submit(r.b, frames.slice(0, 3000))).json()).toMatchObject({ status: 'accepted', result: { ending: 'departure', winner: 1, ticks: 3000 } });
  });

  it('attack: a log shorter than its own seat\'s checkpoint, or another than it, is refused', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.a, frames, LEADING + 270)).statusCode).toBe(204);
    expect((await r.submit(r.a, frames.slice(0, 1500))).json()).toEqual({ status: 'rejected', reason: 'contradicts' });
    expect((await r.submit(r.a, won)).json()).toEqual({ status: 'rejected', reason: 'contradicts' });
    expect((await r.submit(r.a, frames.slice(0, LEADING + 470))).statusCode).toBe(202);
  });

  it('a checkpoint that contradicts the other seat\'s log is stored as evidence; one that contradicts the seat itself is refused', async () => {
    const r = await playing();
    expect((await r.submit(r.a, frames.slice(0, 3000))).statusCode).toBe(202);
    expect((await r.checkpoint(r.b, frames, LEADING, junk())).statusCode).toBe(204);
    const conflict = await r.checkpoint(r.b, frames, LEADING);
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json()).toEqual({ error: 'checkpoint-conflict' });
    expect((await r.checkpoint(r.a, frames, 3030)).json()).toEqual({ error: 'checkpoint-past-end' });
    r.advance(91 * SECOND);
    expect(resultOf(await r.status(r.a))).toEqual({ status: 'void', reason: 'diverged' });
  });
});

describe('no finished log: the staying seat wins against a silent one (R5)', () => {
  it('a leave before any point is no result', async () => {
    const r = await playing();
    expect(stateAt(frames, 30).out.state.score).toEqual([0, 0]);
    expect((await r.checkpoint(r.b, frames, 30)).statusCode).toBe(204);
    expect((await r.submit(r.a, frames.slice(0, 60))).statusCode).toBe(202);
    r.advance(91 * SECOND);
    expect(resultOf(await r.status(r.a))).toEqual({ status: 'void', reason: 'untouched' });
  });

  it('presence keeps a seat in: a repeated checkpoint 60 s later stops the other from outlasting it', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.b, frames, 1800)).statusCode).toBe(204);
    expect((await r.submit(r.a, frames.slice(0, 2000))).statusCode).toBe(202);
    r.advance(60 * SECOND);
    expect((await r.checkpoint(r.b, frames, 1800)).statusCode).toBe(204); // a repeat: presence
    r.advance(31 * SECOND);
    expect(resultOf(await r.status(r.a))).toMatchObject({ status: 'open' });
    r.advance(59 * SECOND);
    expect(resultOf(await r.status(r.a))).toMatchObject({ status: 'settled', verdict: { result: { ending: 'departure', winner: 0, ticks: 2000 } } });
  });

  it('the seat that sent nothing does not win: a seat with no log stays open until the cap', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.b, frames, 1800)).statusCode).toBe(204);
    expect((await r.submit(r.a, frames.slice(0, 2000))).statusCode).toBe(202);
    r.advance(91 * SECOND);
    expect(resultOf(await r.status(r.b))).toMatchObject({ status: 'open' });
    r.advance(510 * SECOND);
    expect(resultOf(await r.status(r.b))).toEqual({ status: 'void', reason: 'interrupted' });
  });

  it('an unfinished log longer than the time since the join allows is rejected', async () => {
    const r = await setup();
    await r.join();
    r.advance(10 * SECOND);
    const res = await r.submit(r.a, frames.slice(0, 2000));
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({ status: 'rejected', reason: 'too-fast' });
  });
});

describe('AFK: both seats send the same log that ends in a long idle stretch', () => {
  // Turbo: 75 ticks/s, so the client's 30 s expiry is 2250 ticks; side 1 idles 2400 ticks (32 s).
  const quiet = 1200, idle: FramePair[] = [...frames.slice(0, quiet), ...Array.from({ length: 2400 }, (_, i) => [frames[quiet + i]?.[0] ?? IDLE, IDLE] as const)];

  it('settles at the second log with the client AFK rule, read from the log in ticks', async () => {
    const r = await playing();
    const fin = stateAt(idle, idle.length);
    expect(fin.out.finish).toBeNull();
    expect((await r.submit(r.a, idle)).json()).toEqual({ status: 'pending' });
    const second = await r.submit(r.b, idle);
    expect(second.statusCode).toBe(200);
    const expected = decideAfk('x', { sets: fin.out.state.sets, score: fin.out.state.score, setScores: fin.out.state.setScores }, [null, fin.out.activity.lastActive[1]! + 2250]);
    expect(expected.kind).toBe('scored');
    expect(second.json()).toMatchObject({ status: 'accepted', result: { ending: 'afk', ticks: idle.length, checksum: fin.checksum, winner: expected.kind === 'scored' ? expected.winner : -1, basis: expected.kind === 'scored' ? expected.basis : '' } });
  });

  it('the same unfinished log without an idle side: the seat that stays wins once the other is silent for 90 s', async () => {
    const r = await playing();
    const t = 1800, short = frames.slice(0, t);
    expect((await r.submit(r.b, short)).statusCode).toBe(202);
    expect((await r.submit(r.a, short)).statusCode).toBe(202);
    r.advance(91 * SECOND);
    expect(resultOf(await r.status(r.a))).toMatchObject({ status: 'settled', verdict: { result: { ending: 'departure', ticks: t, winner: 0 } } });
  });
});

describe('version, switch and sweep', () => {
  /** Both seats confirmed the last stride, then seat 1 sent the finished match: R3 once the objection time is over. */
  async function oneReceipt(m: Partial<NonNullable<AppDeps['matches']>> = {}): Promise<Rig> {
    const r = await playing(m);
    expect((await r.checkpoint(r.a, frames, LAST)).statusCode).toBe(204);
    expect((await r.checkpoint(r.b, frames, LAST)).statusCode).toBe(204);
    expect((await r.post(r.b, resultUrl(r.id), submissionOf(fx))).statusCode).toBe(202);
    return r;
  }

  it('attack: a deploy with another version voids a due ticket before any deadline decision', async () => {
    const r = await oneReceipt();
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
    expect((await off.inject({ method: 'POST', url: checkpointUrl(r.id), headers: { ...r.a.headers, 'content-type': 'application/json' }, payload: JSON.stringify({ tick: 30, digest: junk() }) })).statusCode).toBe(404);
    expect((await off.inject({ method: 'GET', url: statusUrl(r.id), headers: r.a.headers })).statusCode).toBe(404);
    await new Promise(resolve => { setTimeout(resolve, 40); });
    expect(swept).toBe(0);
  });

  it('the sweep closes a ticket whose deadline passed, once', async () => {
    const r = await oneReceipt();
    r.advance(91 * SECOND);
    const [first, second] = await Promise.all([r.store.matches.settleDue(r.now(), 50, CANONICAL_VERSION), r.store.matches.settleDue(r.now(), 50, CANONICAL_VERSION)]);
    expect(first + second).toBe(1);
    expect(resultOf(await r.status(r.b))).toMatchObject({ status: 'settled' });
  });

  it('with MATCH_VERIFY on, a timer runs the same sweep', async () => {
    const r = await oneReceipt({ sweepMs: 5 });
    r.advance(91 * SECOND);
    await new Promise(resolve => { setTimeout(resolve, 60); });
    expect(await r.store.matches.settleDue(r.now(), 50, CANONICAL_VERSION)).toBe(0);
    expect(resultOf(await r.status(r.a))).toMatchObject({ status: 'settled', verdict: { result: { ending: 'one-receipt' } } });
  });
});

describe('decide on a finished log whose verified result is not stored yet', () => {
  const lim = DEFAULT_ENDINGS;
  const ticket = (pending: unknown) => ({
    ends: [{ finished: true, length: 100, at: 0 }, null], mutual: { tick: 90 }, pending, seen: [null, null], received: [[], []], diverged: null, evidenceAt: 0,
  }) as unknown as StoredTicket;

  it('leaves the ticket open while the cap is ahead, so a settle before the verifier stored the result retries instead of voiding', () => {
    expect(decide(ticket(null), lim.objectionMs + 1_000, lim)).toBeNull();
    // A result that belongs to another log (other tick count) is treated the same way.
    expect(decide(ticket({ ticks: 99 }), lim.objectionMs + 1_000, lim)).toBeNull();
  });

  it('voids it as interrupted once the cap is reached, so an orphaned log does not stay open for ever', () => {
    expect(decide(ticket(null), lim.decideMaxMs, lim)).toMatchObject({ closing: { status: 'void', reason: expect.any(String) } });
  });
});
