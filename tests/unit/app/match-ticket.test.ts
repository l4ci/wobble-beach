import { describe, expect, it, onTestFinished, vi } from 'vitest';
import type { MatchTicket, MatchTicketStatus, MatchVerdict, VerifiedResult } from '@wobble/shared/protocol';
import { createAccountRequests } from '../../../src/app/account-request';
import { createMatchSeat, createTicketClient, STATUS_EVERY_MS, STATUS_READS_MAX, type Reply, type SeatTimers, type TicketClient } from '../../../src/app/online/match-ticket';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { IDLE } from '../../../src/sim/input-frame';

// #1329, design note 9.9 and 9.10 rule 26: the seat's presence, its log upload and how it reads the verdict.
const TICKET: MatchTicket = {
  id: 'T1', side: 0, mode: 'online', seed: 7, rules: { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT }, level: 1 }, initialFrame: 0, version: 'v', expiresAt: 0,
  declared: { loadout: { skin: 'plain', parts: [], color: 'Blau', ball: 'standard' }, questPeriod: { daily: '2026-11-21', weekly: '2026-11-16' } },
};
const ok = <T>(body: T, status = 200): Reply<T> => ({ ok: true, status, body });
const refused = (status: number, error: string | null = null, retryAfterMs: number | null = null, reason: string | null = null): Reply<never> => ({ ok: false, status, error, reason, retryAfterMs });
const OPEN: MatchTicketStatus = { status: 'open', verdict: { status: 'pending' } };
const SETTLED: MatchTicketStatus = { status: 'settled', verdict: { status: 'accepted', result: { ticketId: 'T1', mode: 'online', version: 'v', winner: 0, score: [0, 0], sets: [1, 0], setScores: [[15, 3]], smashes: [0, 0], ticks: 90, playSeconds: 1, checksum: 1, ending: 'departure' } } };
const frames = (n: number) => Array.from({ length: n }, () => [IDLE, IDLE] as const);

/** Timers run by hand, with the delay each was set for. */
function timers(): SeatTimers & { delays: number[]; run(): Promise<void>; pending(): number } {
  let id = 0;
  const due = new Map<number, { fn: () => void; ms: number }>();
  const delays: number[] = [];
  return {
    delays,
    set(fn, ms) { delays.push(ms); due.set(++id, { fn, ms }); return id; },
    clear(h) { due.delete(h as number); },
    async run() { const all = [...due.values()]; due.clear(); for (const t of all) t.fn(); await Promise.resolve(); },
    pending: () => due.size,
  };
}

/**
 * The chain's digests resolve on Node's thread pool, not as microtasks: a busy machine answers them after the next timer turn.
 * Slowing each digest past that turn makes the load case run every time.
 */
function slowDigests(): void {
  const subtle = globalThis.crypto.subtle, digest = subtle.digest.bind(subtle);
  const slow = vi.spyOn(subtle, 'digest').mockImplementation((...a: Parameters<SubtleCrypto['digest']>) =>
    new Promise<ArrayBuffer>(resolve => { setTimeout(resolve, 5); }).then(() => digest(...a)));
  onTestFinished(() => { slow.mockRestore(); });
}

function rig(over: Partial<TicketClient> = {}) {
  const client = {
    usable: vi.fn(() => true), issue: vi.fn(), join: vi.fn(),
    checkpoint: vi.fn(() => Promise.resolve(ok(null, 204))),
    submit: vi.fn((): Promise<Reply<MatchVerdict>> => Promise.resolve(ok({ status: 'pending' }, 202))),
    status: vi.fn((): Promise<Reply<MatchTicketStatus>> => Promise.resolve(ok(OPEN))),
    ...over,
  } as unknown as TicketClient & Record<'checkpoint' | 'submit' | 'status', ReturnType<typeof vi.fn>>;
  const t = timers(), log = { info: vi.fn(), warn: vi.fn() }, onRating = vi.fn(), onUnsent = vi.fn(), onPlayed = vi.fn();
  const seat = createMatchSeat({ client, ticket: TICKET, timers: t, log, onRating, onUnsent, onPlayed });
  /** Lets the seat's queued requests answer (a retry may be waiting on a timer, so not `flush`). */
  const settle = () => new Promise<void>(resolve => { setTimeout(resolve, 0); });
  /** Runs every due timer and lets the seat's requests answer. */
  const step = async (n = 1) => { for (let i = 0; i < n; i++) { await settle(); await t.run(); } await settle(); };
  /**
   * Plays `n` ticks in real-time order: each stride's requests answer before the next stride (2 s of play apart). It waits on
   * the seat's queue, not on a timer turn: a link's digest can answer after any number of turns on a busy machine (#1638).
   */
  const play = async (n: number) => { for (let i = 0; i < n; i++) { seat.confirmed(i, frames(1)[0]!); if ((i + 1) % 30 === 0) await seat.flush(); } await seat.flush(); };
  return { client, t, log, seat, step, play, onRating, onUnsent, onPlayed };
}

describe('the match counts as played (#2794)', () => {
  it('from its first tick, once', async () => {
    const r = rig();
    await r.play(3);
    expect(r.onPlayed).toHaveBeenCalledTimes(1);
  });
  it('never when it ends before a tick ran', async () => {
    const r = rig();
    r.seat.idle(true); r.seat.ended({ frames: [], checksum: 0, leaving: false }); await r.seat.flush();
    expect(r.onPlayed).not.toHaveBeenCalled();
  });
});

describe('presence while the match stands', () => {
  it('reads status every 15 s while the link is down or the match paused, and stops when play resumes', async () => {
    const r = rig();
    r.seat.idle(true);
    await r.step(4);
    expect(r.client.status).toHaveBeenCalledTimes(4);
    expect(r.t.delays.every(ms => ms === STATUS_EVERY_MS)).toBe(true);
    r.seat.idle(false);
    await r.step(4);
    expect(r.client.status).toHaveBeenCalledTimes(4);
  });

  it('a refused read (429) is no presence and is never retried faster: the next waits for Retry-After', async () => {
    const r = rig({ status: vi.fn(() => Promise.resolve(refused(429, 'rate-limit', 60_000))) });
    r.seat.idle(true);
    await r.step(2);
    expect(r.client.status).toHaveBeenCalledTimes(2);
    expect(r.t.delays).toEqual([STATUS_EVERY_MS, 60_000, 60_000]);
  });

  it('no reads while the match plays: the checkpoints keep the seat present', async () => {
    const r = rig();
    await r.play(240);
    await r.step(3);
    expect(r.client.status).not.toHaveBeenCalled();
    expect(r.client.checkpoint.mock.calls.map(c => (c[1] as { tick: number }).tick)).toEqual([120, 240]);
  });
});

describe('the log at the end', () => {
  it('sends the last whole stride, uploads once, then reads until the ticket closes and logs the verdict once', async () => {
    slowDigests();
    const r = rig({ status: vi.fn().mockResolvedValueOnce(ok(OPEN)).mockResolvedValue(ok(SETTLED)) });
    await r.play(100);
    r.seat.ended({ frames: frames(100), checksum: 5, leaving: false });
    await r.seat.flush();   // waits for the final link's digest, the checkpoint and the upload, however late the digest answers
    expect(r.client.checkpoint.mock.calls.map(c => (c[1] as { tick: number }).tick)).toEqual([90]);
    expect(r.client.submit).toHaveBeenCalledTimes(1);
    expect(r.client.submit.mock.calls[0]![1]).toMatchObject({ length: 100, checksum: 5 });
    await r.step(3);
    expect(r.client.status).toHaveBeenCalledTimes(2);
    expect(r.seat.state).toBe('closed');
    expect(r.log.info).toHaveBeenCalledTimes(1);
    expect(r.log.info.mock.calls[0]![0]).toBe('match ticket T1: settled (winner 0, sets 1:0, 90 ticks, departure)');
  });

  it('a leaver uploads its log and then sends nothing more: its presence would hold the staying seat\'s win', async () => {
    const r = rig();
    await r.play(60);
    r.seat.ended({ frames: frames(60), checksum: 5, leaving: true });
    await r.seat.flush();
    await r.step(10);
    expect(r.client.submit).toHaveBeenCalledTimes(1);
    expect(r.client.status).not.toHaveBeenCalled();
    expect(r.t.pending()).toBe(0);
  });

  it('retries the upload after Retry-After on 503, and three times on a network error, then gives up', async () => {
    const busy = rig({ submit: vi.fn().mockResolvedValueOnce(refused(503, 'verifier-busy', 5_000)).mockResolvedValue(ok({ status: 'accepted', result: (SETTLED as { verdict: { result: unknown } }).verdict.result })) });
    busy.seat.ended({ frames: frames(30), checksum: 1, leaving: false });
    await busy.step(1);
    expect(busy.client.submit).toHaveBeenCalledTimes(2);
    expect(busy.t.delays[0]).toBe(5_000);
    expect(busy.seat.state).toBe('closed');

    const net = rig({ submit: vi.fn(() => Promise.resolve(refused(0, 'network'))) });
    net.seat.ended({ frames: frames(30), checksum: 1, leaving: false });
    await net.step(5);
    expect(net.client.submit).toHaveBeenCalledTimes(4);
    expect(net.log.warn).toHaveBeenCalledWith('match ticket T1: log upload failed (network)');
  });

  it('logs a rejected log with its reason and keeps reading: a refusal never closes an online ticket', async () => {
    const r = rig({ submit: vi.fn(() => Promise.resolve(ok({ status: 'rejected', reason: 'checksum' } as MatchVerdict, 422))) });
    r.seat.ended({ frames: frames(30), checksum: 1, leaving: false });
    await r.seat.flush();
    expect(r.log.warn).toHaveBeenCalledWith('match ticket T1: rejected (checksum)');
    await r.step(1);
    expect(r.client.status).toHaveBeenCalledTimes(1);
  });

  it('logs a void ticket with its one reason and stops', async () => {
    const r = rig({ status: vi.fn(() => Promise.resolve(ok({ status: 'void', reason: 'diverged' } as MatchTicketStatus))) });
    r.seat.ended({ frames: frames(30), checksum: 1, leaving: false });
    await r.step(3);
    expect(r.client.status).toHaveBeenCalledTimes(1);
    expect(r.log.warn).toHaveBeenCalledWith('match ticket T1: void (diverged)');
    expect(r.seat.state).toBe('closed');
  });

  it('gives up reading after the cap with a warning', async () => {
    const r = rig();
    r.seat.ended({ frames: frames(30), checksum: 1, leaving: false });
    await r.step(STATUS_READS_MAX + 5);
    expect(r.client.status).toHaveBeenCalledTimes(STATUS_READS_MAX);
    expect(r.seat.state).toBe('closed');
    expect(r.log.warn.mock.calls.at(-1)![0]).toContain('no verdict');
  });
});

describe('a log the server never took (#1346)', () => {
  const body = { length: 30, body: expect.any(String), checksum: 1 };
  it('hands the log over once when the network gives up', async () => {
    const r = rig({ submit: vi.fn(() => Promise.resolve(refused(0, 'network'))) });
    r.seat.ended({ frames: frames(30), checksum: 1, leaving: false });
    await r.step(5);
    expect(r.onUnsent).toHaveBeenCalledTimes(1);
    expect(r.onUnsent).toHaveBeenCalledWith(body);
  });
  it.each([[503, 'verifier-busy'], [429, 'rate-limit']])('hands the log over once when %s outlasts the busy retries', async (status, error) => {
    const r = rig({ submit: vi.fn(() => Promise.resolve(refused(status, error, 1))) });
    r.seat.ended({ frames: frames(30), checksum: 1, leaving: false });
    await r.step(14);
    expect(r.client.submit).toHaveBeenCalledTimes(11);
    expect(r.onUnsent).toHaveBeenCalledTimes(1);
    expect(r.onUnsent).toHaveBeenCalledWith(body);
  });
  it('keeps the log when a later try lands, and for refusals no retry can change', async () => {
    const late = rig({ submit: vi.fn().mockResolvedValueOnce(refused(0, 'network')).mockResolvedValue(ok({ status: 'pending' }, 202)) });
    late.seat.ended({ frames: frames(30), checksum: 1, leaving: false });
    await late.step(3);
    expect(late.onUnsent).not.toHaveBeenCalled();
    for (const error of ['ticket-void', 'ticket-expired', 'ticket-used']) {
      const r = rig({ submit: vi.fn(() => Promise.resolve(refused(409, error, null, 'version'))) });
      r.seat.ended({ frames: frames(30), checksum: 1, leaving: false });
      await r.step(2);
      expect(r.onUnsent, error).not.toHaveBeenCalled();
    }
  });
});

describe('refusals', () => {
  it('a host whose guest never joined drops the ticket: no upload, no reads', async () => {
    const r = rig({ checkpoint: vi.fn(() => Promise.resolve(refused(409, 'ticket-unjoined'))) });
    await r.play(120);
    r.seat.ended({ frames: frames(120), checksum: 1, leaving: false });
    await r.step(3);
    expect(r.seat.state).toBe('dropped');
    expect(r.client.submit).not.toHaveBeenCalled();
    expect(r.client.status).not.toHaveBeenCalled();
  });

  it('a refused checkpoint is logged and not retried; the next link supersedes it', async () => {
    slowDigests();
    const r = rig({ checkpoint: vi.fn().mockResolvedValueOnce(refused(409, 'checkpoint-conflict')).mockResolvedValue(ok(null, 204)) });
    await r.play(240);
    expect(r.client.checkpoint).toHaveBeenCalledTimes(2);
    expect(r.log.warn).toHaveBeenCalledWith('match ticket T1: checkpoint 120 refused (checkpoint-conflict)');
  });
});

// #1424: the seat reports how the ticket closed for the end screen: the seat's own rating step, "no change", or "unknown".
describe('the rating outcome', () => {
  const RESULT = (SETTLED as { verdict: { result: VerifiedResult } }).verdict.result;
  const accepted = (rating?: unknown): MatchVerdict => ({ status: 'accepted', result: RESULT, ...(rating === undefined ? {} : { rating }) }) as MatchVerdict;
  const settled = (rating?: unknown): MatchTicketStatus => ({ status: 'settled', verdict: accepted(rating) });
  const STEP = { kind: 'rated', before: 1012, after: 1030, games: 7, provisional: false };
  const end = async (r: ReturnType<typeof rig>, leaving = false) => { r.seat.ended({ frames: frames(30), checksum: 1, leaving }); await r.step(3); };

  it('an accepted upload reply with a step reports rated, from the upload, once', async () => {
    const r = rig({ submit: vi.fn(() => Promise.resolve(ok(accepted(STEP)))) });
    await end(r);
    expect(r.onRating.mock.calls).toEqual([[{ kind: 'rated', before: 1012, after: 1030, provisional: false }]]);
  });

  it('a first rating (before null) and a provisional mark pass through', async () => {
    const r = rig({ submit: vi.fn(() => Promise.resolve(ok(accepted({ ...STEP, before: null, provisional: true })))) });
    await end(r);
    expect(r.onRating).toHaveBeenCalledWith({ kind: 'rated', before: null, after: 1030, provisional: true });
  });

  it('a status read that closes the ticket settled reports its step', async () => {
    const r = rig({ status: vi.fn().mockResolvedValueOnce(ok(OPEN)).mockResolvedValue(ok(settled(STEP))) });
    await end(r);
    expect(r.onRating.mock.calls).toEqual([[{ kind: 'rated', before: 1012, after: 1030, provisional: false }]]);
  });

  it('a verdict of kind unrated reports unrated', async () => {
    const r = rig({ submit: vi.fn(() => Promise.resolve(ok(accepted({ kind: 'unrated' })))) });
    await end(r);
    expect(r.onRating.mock.calls).toEqual([[{ kind: 'unrated' }]]);
  });

  it.each([
    ['void', ok({ status: 'void', reason: 'diverged' } as MatchTicketStatus)],
    ['expired', ok({ status: 'expired' } as MatchTicketStatus)],
    ['rejected', ok({ status: 'rejected', verdict: { status: 'rejected', reason: 'checksum' } } as MatchTicketStatus)],
    ['not found', refused(404, 'not-found')],
  ])('a ticket that closes %s reports unrated', async (_name, reply) => {
    const r = rig({ status: vi.fn(() => Promise.resolve(reply)) });
    await end(r);
    expect(r.onRating.mock.calls).toEqual([[{ kind: 'unrated' }]]);
  });

  it.each([['void', 'ticket-void'], ['expired', 'ticket-expired']])('an upload refused as %s reports unrated', async (_name, error) => {
    const r = rig({ submit: vi.fn(() => Promise.resolve(refused(409, error, null, 'diverged'))) });
    await end(r);
    expect(r.onRating.mock.calls).toEqual([[{ kind: 'unrated' }]]);
  });

  it('a guest that never joined (ticket-unjoined) reports unrated', async () => {
    const r = rig({ submit: vi.fn(() => Promise.resolve(refused(409, 'ticket-unjoined'))) });
    await end(r);
    expect(r.seat.state).toBe('dropped');
    expect(r.onRating.mock.calls).toEqual([[{ kind: 'unrated' }]]);
  });

  it('an accepted verdict with no step (an older server) reports unknown', async () => {
    const r = rig({ submit: vi.fn(() => Promise.resolve(ok(accepted()))) });
    await end(r);
    expect(r.onRating.mock.calls).toEqual([[{ kind: 'unknown' }]]);
  });

  it.each([
    ['wrong kind', { kind: 'bonus' }], ['after missing', { kind: 'rated', before: 1, games: 1, provisional: false }],
    ['a string', 'rated'], ['null', null], ['after is text', { ...STEP, after: '1030' }],
  ])('an accepted verdict with a malformed step (%s) reports unknown', async (_name, bad) => {
    const r = rig({ submit: vi.fn(() => Promise.resolve(ok(accepted(bad)))) });
    await end(r);
    expect(r.onRating.mock.calls).toEqual([[{ kind: 'unknown' }]]);
  });

  it('the leaver reports unknown after its log, and makes no status read', async () => {
    const r = rig({ submit: vi.fn(() => Promise.resolve(ok(accepted(STEP)))) });
    await end(r, true);
    await r.step(10);
    expect(r.client.status).not.toHaveBeenCalled();
    expect(r.onRating.mock.calls).toEqual([[{ kind: 'unknown' }]]);
  });

  it('a seat that gives up reading after the cap reports nothing: the row stays pending', async () => {
    const r = rig();
    await end(r);
    await r.step(STATUS_READS_MAX + 5);
    expect(r.seat.state).toBe('closed');
    expect(r.onRating).not.toHaveBeenCalled();
  });

  it('a seat that breaks its own chain (a frame out of order) stops reading and reports unknown, never pending forever', async () => {
    const r = rig();
    r.seat.confirmed(0, frames(1)[0]!);
    r.seat.confirmed(2, frames(1)[0]!);
    expect(r.seat.state).toBe('dropped');
    expect(r.onRating.mock.calls).toEqual([[{ kind: 'unknown' }]]);
  });

  it('a verdict still pending reports nothing yet', async () => {
    const r = rig();
    await end(r);
    expect(r.onRating).not.toHaveBeenCalled();
  });
});

describe('tournament registration client (#1346 AC-7)', () => {
  const reg = { profileId: 'p0', bracketId: 'br-1', matches: [{ ticketId: 'T1', winnerSide: 0 as const }] };
  const clientFor = (res: { status: number; body: unknown }) => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response(JSON.stringify(res.body), { status: res.status, headers: { 'Content-Type': 'application/json' } })));
    const client = createTicketClient({ api: createAccountRequests({ origin: 'https://x.test', fetch: fetchMock as unknown as typeof fetch, identity: () => ({ accountId: 'a', csrfToken: 'c' }), deviceToken: () => 'dev' }) });
    return { client, fetchMock };
  };
  it('posts the registration to /account/tournaments with the account headers and returns the reply', async () => {
    const { client, fetchMock } = clientFor({ status: 200, body: { status: 'booked' } });
    const reply = await client.register(reg);
    expect(reply).toEqual({ ok: true, status: 200, body: { status: 'booked' } });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://x.test/account/tournaments');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual(reg);
    expect(init.headers).toMatchObject({ Authorization: 'Bearer dev', 'X-CSRF-Token': 'c' });
  });
  it('maps 409 unsettled and 422 refused to refusals, and a bad reply to bad-reply', async () => {
    expect(await clientFor({ status: 409, body: { error: 'unsettled' } }).client.register(reg)).toMatchObject({ ok: false, status: 409, error: 'unsettled' });
    expect(await clientFor({ status: 422, body: { error: 'refused' } }).client.register(reg)).toMatchObject({ ok: false, status: 422, error: 'refused' });
    expect(await clientFor({ status: 200, body: { status: 'weird' } }).client.register(reg)).toMatchObject({ ok: false, error: 'bad-reply' });
  });
});

describe('tournament bracket client (#1497)', () => {
  const clientFor = (res: { status: number; body: unknown }) => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response(JSON.stringify(res.body), { status: res.status, headers: { 'Content-Type': 'application/json' } })));
    const client = createTicketClient({ api: createAccountRequests({ origin: 'https://x.test', fetch: fetchMock as unknown as typeof fetch, identity: () => ({ accountId: 'a', csrfToken: 'c' }), deviceToken: () => 'dev' }) });
    return { client, fetchMock };
  };
  it('posts the format and size to /account/tournaments/brackets and returns the bracket', async () => {
    const { client, fetchMock } = clientFor({ status: 201, body: { bracketId: 'br-1', format: 'double', players: 5 } });
    expect(await client.bracket({ format: 'double', players: 5 })).toEqual({ ok: true, status: 201, body: { bracketId: 'br-1', format: 'double', players: 5 } });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://x.test/account/tournaments/brackets');
    expect(JSON.parse(init.body as string)).toEqual({ format: 'double', players: 5 });
    expect(init.headers).toMatchObject({ Authorization: 'Bearer dev', 'X-CSRF-Token': 'c' });
  });
  it('maps a refusal and a bad reply', async () => {
    expect(await clientFor({ status: 400, body: { error: 'invalid-bracket' } }).client.bracket({ format: 'single', players: 4 })).toMatchObject({ ok: false, status: 400, error: 'invalid-bracket' });
    expect(await clientFor({ status: 201, body: { bracketId: 7 } }).client.bracket({ format: 'single', players: 4 })).toMatchObject({ ok: false, error: 'bad-reply' });
  });
  it('passes the caller\'s abort of issue, join and bracket to the request (#1599 AC-1)', async () => {
    const signal = AbortSignal.abort();
    for (const ask of [(c: TicketClient) => c.issue({} as never, { signal }), (c: TicketClient) => c.join('T1', {} as never, { signal }), (c: TicketClient) => c.bracket({ format: 'single', players: 4 }, { signal })]) {
      const { client, fetchMock } = clientFor({ status: 201, body: {} });
      expect(await ask(client)).toMatchObject({ ok: false, status: 0 });
      expect(fetchMock).not.toHaveBeenCalled();
    }
  });
});
