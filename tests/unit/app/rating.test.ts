import { afterEach, describe, expect, it, vi } from 'vitest';
import { RATING_DEADLINE_MS, createRating, readRating, type RatingDeps } from '../../../src/app/rating';
import type { OnlineRating } from '../../../src/config/online-view';
import type { AccountSession } from '../../../src/ui/contracts/account';

const session: AccountSession = { accountId: 'a-1', isAdmin: false, csrfToken: 'csrf-1' };
interface Req { method: string; path: string; headers: Record<string, string>; signal: AbortSignal | null | undefined }
type Reply = { status: number; body?: unknown; raw?: string } | 'throw' | 'hang';

afterEach(() => { vi.useRealTimers(); });

/** A fake account API that answers `GET /account/rating` with `reply`. */
function rig(reply: Reply, opts: { signedIn?: boolean; device?: string | null; origin?: string | null } = {}) {
  const requests: Req[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    requests.push({ method: init.method ?? 'GET', path: new URL(url, 'https://x.test').pathname, headers: init.headers as Record<string, string>, signal: init.signal });
    if (reply === 'throw') throw new TypeError('network down');
    if (reply === 'hang') return new Promise<never>(() => {});
    return new Response(reply.raw ?? JSON.stringify(reply.body ?? {}), { status: reply.status });
  }) as unknown as typeof globalThis.fetch;
  const deps: RatingDeps = {
    origin: opts.origin === undefined ? '/api' : opts.origin, fetch,
    deviceToken: () => (opts.device === undefined ? 'device' : opts.device),
    session: () => (opts.signedIn === false ? null : session),
  };
  return { deps, requests, read: (signal = new AbortController().signal) => readRating(deps, signal) };
}

describe('readRating', () => {
  it('{rating: null} before the first rated game reads as unrated', async () => {
    expect(await rig({ status: 200, body: { rating: null } }).read()).toEqual({ state: 'unrated' });
  });
  it('a rating reads as rated with its provisional flag, over GET /account/rating with the device token', async () => {
    const r = rig({ status: 200, body: { rating: 1012, games: 4, provisional: true } });
    expect(await r.read()).toEqual({ state: 'rated', rating: 1012, provisional: true });
    expect(r.requests).toHaveLength(1);
    expect(r.requests[0]).toMatchObject({ method: 'GET', path: '/api/account/rating', headers: { Authorization: 'Bearer device' } });
  });
  it.each<[string, Reply]>([
    ['network', 'throw'], ['5xx', { status: 503 }], ['401', { status: 401 }],
    ['invalid body', { status: 200, body: { rating: 'high' } }], ['no JSON', { status: 200, raw: 'nope' }],
  ])('%s reads as error', async (_name, reply) => {
    expect(await rig(reply).read()).toEqual({ state: 'error' });
  });
  it('no session, no device token or no API: error without a request', async () => {
    for (const r of [rig({ status: 200, body: { rating: null } }, { signedIn: false }), rig({ status: 200, body: { rating: null } }, { device: null }), rig({ status: 200, body: { rating: null } }, { origin: null })]) {
      expect(await r.read()).toEqual({ state: 'error' });
      expect(r.requests).toHaveLength(0);
    }
  });
  it(`gives up after ${RATING_DEADLINE_MS} ms with error`, async () => {
    vi.useFakeTimers();
    const r = rig('hang');
    const pending = r.read();
    await vi.advanceTimersByTimeAsync(RATING_DEADLINE_MS);
    expect(await pending).toEqual({ state: 'error' });
    expect(r.requests[0].signal?.aborted).toBe(true);
  });
  it('the caller\'s abort reaches the request', async () => {
    const r = rig('hang');
    const caller = new AbortController();
    const pending = r.read(caller.signal);
    await Promise.resolve();
    caller.abort();
    expect(r.requests[0].signal?.aborted).toBe(true);
    expect(await pending).toEqual({ state: 'error' });
  });
});

// #1449: the ranked end screen hands its new rating to the next search, which shows it without a read.
describe('createRating: the hand-over from a rated result', () => {
  const SERVER = { status: 200, body: { rating: 1100, games: 12, provisional: false } };
  function cache(opts: { accountId?: () => string | null } = {}) {
    const r = rig(SERVER);
    const deps: RatingDeps = { ...r.deps, session: () => { const id = opts.accountId ? opts.accountId() : 'a-1'; return id === null ? null : { ...session, accountId: id }; } };
    const rating = createRating(deps);
    return { rating, requests: r.requests, read: () => rating.read(new AbortController().signal) };
  }

  it('AC-1: the next read after a rated result answers with its new rating, without a request', async () => {
    const c = cache();
    c.rating.handOver({ kind: 'rated', before: 1000, after: 1016.4, provisional: true });
    expect(await c.read()).toEqual({ state: 'rated', rating: 1016.4, provisional: true });
    expect(c.requests).toHaveLength(0);
  });

  it('AC-2: the hand-over serves one read; the read after it asks the server again and takes its value', async () => {
    const c = cache();
    c.rating.handOver({ kind: 'rated', before: 1000, after: 1016, provisional: false });
    await c.read();
    expect(await c.read()).toEqual({ state: 'rated', rating: 1100, provisional: false });
    expect(c.requests).toHaveLength(1);
  });

  it('a later result replaces an earlier hand-over that no search used', async () => {
    const c = cache();
    c.rating.handOver({ kind: 'rated', before: 1000, after: 1016, provisional: false });
    c.rating.handOver({ kind: 'rated', before: 1016, after: 1031, provisional: false });
    expect(await c.read()).toEqual({ state: 'rated', rating: 1031, provisional: false });
  });

  it.each<[string, OnlineRating]>([
    ['unrated (void, rejected, unranked)', { kind: 'unrated' }],
    ['unknown', { kind: 'unknown' }],
    ['pending', { kind: 'pending' }],
  ])('AC-3: %s hands over nothing: the read asks the server', async (_name, step) => {
    const c = cache();
    c.rating.handOver(step);
    expect(await c.read()).toEqual({ state: 'rated', rating: 1100, provisional: false });
    expect(c.requests).toHaveLength(1);
  });

  it('a hand-over belongs to its account: after a switch of account the read asks the server', async () => {
    let id: string | null = 'a-1';
    const c = cache({ accountId: () => id });
    c.rating.handOver({ kind: 'rated', before: 1000, after: 1016, provisional: false });
    id = 'a-2';
    expect(await c.read()).toEqual({ state: 'rated', rating: 1100, provisional: false });
    expect(c.requests).toHaveLength(1);
  });

  it('a signed-out result hands over nothing', async () => {
    let id: string | null = null;
    const c = cache({ accountId: () => id });
    c.rating.handOver({ kind: 'rated', before: 1000, after: 1016, provisional: false });
    id = 'a-1';
    await c.read();
    expect(c.requests).toHaveLength(1);
  });
});
