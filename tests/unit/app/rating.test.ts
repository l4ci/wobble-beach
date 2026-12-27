import { describe, expect, it } from 'vitest';
import { RATING_DEADLINE_MS, createRating, readRating, type RatingDeps } from '../../../src/app/rating';
import type { AccountReply, AccountRequestOptions } from '../../../src/app/account-request';
import type { OnlineRating } from '../../../src/config/online-view';
import type { AccountSession } from '../../../src/ui/contracts/account';
import { memoryAccount, replyOf } from './memory-account';

const session: AccountSession = { accountId: 'a-1', isAdmin: false, csrfToken: 'csrf-1' };
type Reply = AccountReply | 'hang';

/** An in-memory account API that answers `GET /account/rating` with `reply`; `signals` holds the `opts.signal` of each send. */
function rig(reply: Reply, opts: { signedIn?: boolean; usable?: boolean; api?: boolean } = {}) {
  const mem = memoryAccount(() => reply === 'hang' ? new Promise<never>(() => {}) : reply, () => opts.usable !== false);
  const signals: (AbortSignal | undefined)[] = [], send = mem.api.send.bind(mem.api);
  const api = { ...mem.api, send: (route: { method: string; path: string }, o?: AccountRequestOptions) => { signals.push(o?.signal); return send(route, o); } };
  const deps: RatingDeps = { api: opts.api === false ? null : api, session: () => (opts.signedIn === false ? null : session) };
  return { deps, requests: mem.requests, signals, read: (signal = new AbortController().signal) => readRating(deps, signal, 'classic') };
}
const ok = (body: unknown) => replyOf(200, body);

describe('readRating', () => {
  it('{rating: null} before the first rated game reads as unrated', async () => {
    expect(await rig(ok({ rating: null })).read()).toEqual({ state: 'unrated' });
  });
  it('a rating reads as rated with its provisional flag, over GET /account/rating', async () => {
    const r = rig(ok({ rating: 1012, games: 4, provisional: true }));
    expect(await r.read()).toEqual({ state: 'rated', rating: 1012, provisional: true });
    expect(r.requests).toEqual([{ method: 'GET', path: '/account/rating', body: null }]);
  });
  it.each<[string, Reply]>([
    ['network or deadline', replyOf(0)], ['5xx', replyOf(503)], ['401', replyOf(401)],
    ['invalid body', ok({ rating: 'high' })], ['no JSON', ok(undefined)],
  ])('%s reads as error', async (_name, reply) => {
    expect(await rig(reply).read()).toEqual({ state: 'error' });
  });
  it('no session, no usable credentials or no API: error without a request', async () => {
    const answer = ok({ rating: null });
    for (const r of [rig(answer, { signedIn: false }), rig(answer, { usable: false }), rig(answer, { api: false })]) {
      expect(await r.read()).toEqual({ state: 'error' });
      expect(r.requests).toHaveLength(0);
    }
  });
  it('the rating deadline is 5 s (the adapter in wire/account.ts enforces it)', () => {
    expect(RATING_DEADLINE_MS).toBe(5000);
  });
  it('passes the caller\'s abort signal to the adapter', async () => {
    const r = rig(ok({ rating: null })), caller = new AbortController();
    await r.read(caller.signal);
    expect(r.signals).toEqual([caller.signal]);
  });
  it('an abort before the read sends nothing', async () => {
    const r = rig(ok({ rating: null })), caller = new AbortController();
    caller.abort();
    expect(await r.read(caller.signal)).toEqual({ state: 'error' });
    expect(r.requests).toHaveLength(0); expect(r.signals).toHaveLength(0);
  });
});

// #1449: the ranked end screen hands its new rating to the next search, which shows it without a read.
describe('createRating: the hand-over from a rated result', () => {
  const SERVER = ok({ rating: 1100, games: 12, provisional: false });
  function cache(opts: { accountId?: () => string | null } = {}) {
    const r = rig(SERVER);
    const deps: RatingDeps = { ...r.deps, session: () => { const id = opts.accountId ? opts.accountId() : 'a-1'; return id === null ? null : { ...session, accountId: id }; } };
    const rating = createRating(deps);
    return { rating, requests: r.requests, read: () => rating.read(new AbortController().signal, 'classic') };
  }

  it('AC-1: the next read after a rated result answers with its new rating, without a request', async () => {
    const c = cache();
    c.rating.handOver({ kind: 'rated', before: 1000, after: 1016.4, provisional: true }, 'classic');
    expect(await c.read()).toEqual({ state: 'rated', rating: 1016.4, provisional: true });
    expect(c.requests).toHaveLength(0);
  });

  it('AC-2: the hand-over serves one read; the read after it asks the server again and takes its value', async () => {
    const c = cache();
    c.rating.handOver({ kind: 'rated', before: 1000, after: 1016, provisional: false }, 'classic');
    await c.read();
    expect(await c.read()).toEqual({ state: 'rated', rating: 1100, provisional: false });
    expect(c.requests).toHaveLength(1);
  });

  it('a later result replaces an earlier hand-over that no search used', async () => {
    const c = cache();
    c.rating.handOver({ kind: 'rated', before: 1000, after: 1016, provisional: false }, 'classic');
    c.rating.handOver({ kind: 'rated', before: 1016, after: 1031, provisional: false }, 'classic');
    expect(await c.read()).toEqual({ state: 'rated', rating: 1031, provisional: false });
  });

  it.each<[string, OnlineRating]>([
    ['unrated (void, rejected, unranked)', { kind: 'unrated' }],
    ['unknown', { kind: 'unknown' }],
    ['pending', { kind: 'pending' }],
  ])('AC-3: %s hands over nothing: the read asks the server', async (_name, step) => {
    const c = cache();
    c.rating.handOver(step, 'classic');
    expect(await c.read()).toEqual({ state: 'rated', rating: 1100, provisional: false });
    expect(c.requests).toHaveLength(1);
  });

  it('a hand-over belongs to its account: after a switch of account the read asks the server', async () => {
    let id: string | null = 'a-1';
    const c = cache({ accountId: () => id });
    c.rating.handOver({ kind: 'rated', before: 1000, after: 1016, provisional: false }, 'classic');
    id = 'a-2';
    expect(await c.read()).toEqual({ state: 'rated', rating: 1100, provisional: false });
    expect(c.requests).toHaveLength(1);
  });

  it('a signed-out result hands over nothing', async () => {
    let id: string | null = null;
    const c = cache({ accountId: () => id });
    c.rating.handOver({ kind: 'rated', before: 1000, after: 1016, provisional: false }, 'classic');
    id = 'a-1';
    await c.read();
    expect(c.requests).toHaveLength(1);
  });
});

// #2926: Classic and Turbo are two ratings; none is ever shown as the other one.
describe('one rating per ranked mode', () => {
  const both = ok({ rating: 1100, games: 20, provisional: false, turbo: { rating: 1031, games: 4, provisional: true } });
  const CLASSIC = { state: 'rated', rating: 1100, provisional: false }, TURBO = { state: 'rated', rating: 1031, provisional: true };
  const signal = () => new AbortController().signal;
  const step = (after: number): OnlineRating => ({ kind: 'rated', before: 1000, after, provisional: false });

  it('reads the rating of the asked mode', async () => {
    expect(await readRating(rig(both).deps, signal(), 'classic')).toEqual(CLASSIC);
    expect(await readRating(rig(both).deps, signal(), 'turbo')).toEqual(TURBO);
  });
  it('Turbo is unrated before its first match, and an error on a server that does not know it: never the Classic rating', async () => {
    expect(await readRating(rig(ok({ rating: 1100, games: 20, provisional: false, turbo: { rating: null } })).deps, signal(), 'turbo')).toEqual({ state: 'unrated' });
    expect(await readRating(rig(ok({ rating: 1100, games: 20, provisional: false })).deps, signal(), 'turbo')).toEqual({ state: 'error' });
  });
  it.each([['turbo', 'classic', CLASSIC], ['classic', 'turbo', TURBO]] as const)('a %s result is not handed to a %s search', async (played, searched, own) => {
    const r = rig(both), c = createRating(r.deps);
    c.handOver(step(1777), played);
    expect(await c.read(signal(), searched)).toEqual(own);
    expect(r.requests).toHaveLength(1);
    expect(await c.read(signal(), played)).toEqual({ state: 'rated', rating: 1777, provisional: false });
    expect(r.requests).toHaveLength(1);
  });
  it.each([['turbo', 'classic'], ['classic', 'turbo']] as const)('a later %s result does not replace the kept %s one', async (later, kept) => {
    const c = createRating(rig(both).deps);
    c.handOver(step(1500), kept);
    c.handOver(step(1777), later);
    expect(await c.read(signal(), kept)).toMatchObject({ rating: 1500 });
    expect(await c.read(signal(), later)).toMatchObject({ rating: 1777 });
  });
});
