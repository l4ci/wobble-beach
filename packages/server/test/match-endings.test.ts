import { createHash, randomBytes } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { CANONICAL_VERSION, decideAfk, startResimulation, type FramePair } from '@wobble/shared/match';
import { decodeFrames, driveLog, IDLE } from '../../../tests/fixtures/conformance/conformance';
import { buildApp, type AppDeps } from '../src/app';
import { memoryAuthStore } from '../src/auth-store';
import { memoryStore } from '../src/memory-store';
import { authDeps, checksumOf, fixtureOf, joinBody, joinUrl, login, logOf, request, resultUrl, submissionOf, TICKETS, type Account } from './match-http';

// Non-normal endings of an online ticket (#1078, slice 3): server checkpoints, deadlines, one receipt, departure and AFK.
// Rule: design note section 9 (the complete log wins; maintainer decision on #1078, 2026-11-19).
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
    /** A checkpoint of `log` after `tick` frames; `digest` overrides the honest one. The u32 checksum rides along as the client's desync hint. */
    checkpoint: (who: Account, log: readonly FramePair[], tick: number, digest = digestAt(id, log, tick)) => post(who, checkpointUrl(id), { tick, digest, checksum: stateAt(log, tick).checksum }),
    junkCheckpoint: (who: Account, tick: number) => post(who, checkpointUrl(id), { tick, digest: junk(), checksum: 1 }),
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
    // 10 s at 60 ticks/s, 5 % slack and 300 ticks allowance: 930 ticks are the most a real client can have played.
    expect((await r.checkpoint(r.a, frames, 960)).json()).toEqual({ error: 'checkpoint-ahead' });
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
 * side 1 that no longer moves. The fixture's side 1 leads from its first point on, so side 0 wins only this way.
 */
const comeback = (from: number): FramePair[] => driveLog(fx.seed, head.rules, [2, null], 60 * 60 * 30, undefined, frames.slice(0, from)).frames as FramePair[];
/** Side 1 leads here (0:2 in the first set); the latest state both seats confirm before seat 1 goes silent. */
const LEADING = 1530;
const won = comeback(LEADING), wonEnd = stateAt(won, won.length);

describe('the complete log wins: one seat goes silent, the other sends its finished log', () => {
  it('fixture: side 1 leads at the confirmed state, and the finished log of side 0 wins from there', () => {
    expect(winner).toBe(1);
    expect(leaderAt(LEADING)).toBe(1);
    expect(wonEnd.out.finish?.winner).toBe(0);
    expect(won.length).toBeLessThan(frames.length);
  });

  it('settles from the finished log when the objection time ends without an objection', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.a, frames, 1200)).statusCode).toBe(204);
    expect((await r.checkpoint(r.b, frames, 1200)).statusCode).toBe(204);
    expect((await r.post(r.b, resultUrl(r.id), submissionOf(fx))).statusCode).toBe(202);
    r.advance(60 * SECOND);
    expect((await r.checkpoint(r.a, frames, 1230)).statusCode).toBe(204); // presence: no objection, no extension
    r.advance(29 * SECOND);
    expect(resultOf(await r.status(r.a))).toMatchObject({ status: 'open', verdict: { status: 'pending' } });
    r.advance(2 * SECOND);
    expect(resultOf(await r.status(r.a))).toMatchObject({ status: 'settled', verdict: { status: 'accepted', result: { ending: 'one-receipt', winner, ticks: fx.expected.ticks, checksum: checksumOf(fx) } } });
    expect((await r.post(r.b, resultUrl(r.id), submissionOf(fx))).statusCode).toBe(200);
    expect((await r.post(r.a, resultUrl(r.id), submissionOf(fx))).statusCode).toBe(409);
  });

  it('attack: the seat that led at the last confirmed state goes silent; the finished log of the other seat wins', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.a, frames, LEADING)).statusCode).toBe(204);
    expect((await r.checkpoint(r.b, frames, LEADING)).statusCode).toBe(204);
    expect((await r.submit(r.a, won)).statusCode).toBe(202);
    r.advance(91 * SECOND);
    expect(resultOf(await r.status(r.b))).toMatchObject({ status: 'settled', verdict: { result: { ending: 'one-receipt', winner: 0, ticks: won.length, checksum: wonEnd.checksum } } });
  });

  it('attack: level at the last confirmed state, the silent seat cannot void the finished log of the other', async () => {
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

  it('without any state both seats confirmed, a finished log alone settles nothing', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.b, frames, 1200)).statusCode).toBe(204);
    expect((await r.post(r.b, resultUrl(r.id), submissionOf(fx))).statusCode).toBe(202);
    r.advance(91 * SECOND);
    expect(resultOf(await r.status(r.a))).toEqual({ status: 'void', reason: 'unattested' });
  });

  it('objection with the same log: the normal agreed result', async () => {
    const r = await playing();
    expect((await r.post(r.a, resultUrl(r.id), submissionOf(fx))).statusCode).toBe(202);
    const second = await r.post(r.b, resultUrl(r.id), submissionOf(fx));
    expect(second.statusCode).toBe(200);
    expect((second.json() as { result: Record<string, unknown> }).result.ending).toBeUndefined();
  });

  it('objection with another finished log: the two disagree', async () => {
    const r = await playing();
    expect((await r.post(r.b, resultUrl(r.id), submissionOf(fx))).statusCode).toBe(202);
    const res = await r.submit(r.a, won);
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({ status: 'rejected', reason: 'disagree' });
  });

  it('objection with a shorter unfinished log: the finished log still wins, at once', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.a, frames, LEADING)).statusCode).toBe(204);
    expect((await r.checkpoint(r.b, frames, LEADING)).statusCode).toBe(204);
    expect((await r.submit(r.a, won)).statusCode).toBe(202);
    const objection = await r.submit(r.b, frames.slice(0, won.length - 300));
    expect(objection.statusCode).toBe(200);
    expect(objection.json()).toMatchObject({ status: 'accepted', result: { ending: 'one-receipt', winner: 0, checksum: wonEnd.checksum } });
  });

  it('objection with an unfinished log that runs past the game over of the finished one: the two disagree', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.a, frames, LEADING)).statusCode).toBe(204);
    expect((await r.checkpoint(r.b, frames, LEADING)).statusCode).toBe(204);
    expect((await r.submit(r.a, won)).statusCode).toBe(202);
    const res = await r.submit(r.b, frames.slice(0, won.length + 30));
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({ status: 'rejected', reason: 'disagree' });
  });

  it('a log after the objection time finds the ticket settled', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.a, frames, 1200)).statusCode).toBe(204);
    expect((await r.checkpoint(r.b, frames, 1200)).statusCode).toBe(204);
    expect((await r.post(r.b, resultUrl(r.id), submissionOf(fx))).statusCode).toBe(202);
    r.advance(91 * SECOND);
    expect((await r.submit(r.a, frames.slice(0, 3000))).json()).toEqual({ error: 'ticket-used' });
  });
});

describe('evidence: what both seats confirmed stays, and nothing may contradict it', () => {
  it('attack: 32 junk checkpoints after the confirmed state do not push it out', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.a, frames, LEADING)).statusCode).toBe(204);
    expect((await r.checkpoint(r.b, frames, LEADING)).statusCode).toBe(204);
    for (let i = 1; i <= 32; i++) expect((await r.junkCheckpoint(r.a, LEADING + i * STRIDE)).statusCode).toBe(204);
    expect((await r.submit(r.b, frames.slice(0, 3000))).statusCode).toBe(202);
    r.advance(91 * SECOND);
    const at = stateAt(frames, LEADING);
    expect(resultOf(await r.status(r.a))).toMatchObject({ status: 'settled', verdict: { result: { ending: 'departure', winner: 1, ticks: LEADING, score: at.out.state.score, sets: at.out.state.sets } } });
  });

  it('attack: a log that contradicts the confirmed state is refused and the ticket stays open', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.a, frames, LEADING)).statusCode).toBe(204);
    expect((await r.checkpoint(r.b, frames, LEADING)).statusCode).toBe(204);
    const forged = driveLog(fx.seed, head.rules, [2, null]).frames as FramePair[];
    expect(forged.length).toBeGreaterThan(LEADING);
    const res = await r.submit(r.a, forged);
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({ status: 'rejected', reason: 'contradicts' });
    r.advance(91 * SECOND);
    expect(resultOf(await r.status(r.b))).toMatchObject({ status: 'open' });
    expect((await r.submit(r.b, frames.slice(0, 3000))).statusCode).toBe(202);
  });

  it('attack: a log shorter than its own seat\'s checkpoint, or another than it, is refused', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.a, frames, 1800)).statusCode).toBe(204);
    expect((await r.submit(r.a, frames.slice(0, 1500))).json()).toEqual({ status: 'rejected', reason: 'contradicts' });
    expect((await r.submit(r.a, won)).json()).toEqual({ status: 'rejected', reason: 'contradicts' });
    expect((await r.submit(r.a, frames.slice(0, 2000))).statusCode).toBe(202);
  });

  it('attack: a checkpoint that contradicts a stored log is refused', async () => {
    const r = await playing();
    expect((await r.submit(r.a, frames.slice(0, 3000))).statusCode).toBe(202);
    const conflict = await r.checkpoint(r.b, frames, LEADING, junk());
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json()).toEqual({ error: 'checkpoint-conflict' });
    expect((await r.checkpoint(r.b, frames, LEADING)).statusCode).toBe(204);
    expect((await r.checkpoint(r.a, frames, 3030)).json()).toEqual({ error: 'checkpoint-past-end' });
  });
});

describe('no finished log: the latest state both seats confirmed decides at the deadline', () => {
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

  it('a checkpoint that does not match the log confirms nothing', async () => {
    const r = await playing();
    expect((await r.junkCheckpoint(r.b, 1800)).statusCode).toBe(204);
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

  it('only progress moves the deadline: a repeated checkpoint does not', async () => {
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

  it('progress keeps moving the deadline, but ten minutes after the first log decides', async () => {
    const r = await playing();
    expect((await r.checkpoint(r.b, frames, 1800)).statusCode).toBe(204);
    expect((await r.submit(r.a, left)).statusCode).toBe(202);
    for (let i = 1; i <= 9; i++) {
      r.advance(60 * SECOND);
      expect((await r.checkpoint(r.b, frames, 1800 + i * STRIDE)).statusCode).toBe(204);
    }
    // The last progress came 540 s after the first log: 90 s more would be 630 s, the cap is 600 s.
    r.advance(59 * SECOND);
    expect(resultOf(await r.status(r.a))).toMatchObject({ status: 'open' });
    r.advance(2 * SECOND);
    expect(resultOf(await r.status(r.a))).toMatchObject({ status: 'settled', verdict: { result: { ending: 'departure', ticks: 1980 } } });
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
  /** Both seats confirmed tick 1200, then seat 1 sent the finished match: one receipt once the objection time is over. */
  async function oneReceipt(m: Partial<NonNullable<AppDeps['matches']>> = {}): Promise<Rig> {
    const r = await playing(m);
    expect((await r.checkpoint(r.a, frames, 1200)).statusCode).toBe(204);
    expect((await r.checkpoint(r.b, frames, 1200)).statusCode).toBe(204);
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
