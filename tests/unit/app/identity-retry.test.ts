import { describe, expect, it } from 'vitest';
import type { AccountReply } from '../../../src/app/account-request';
import { createIdentity, type IdentitySnapshot } from '../../../src/app/identity';
import { IDENTITY_RETRY_MS, retryIdentity } from '../../../src/app/identity-retry';
import { memoryAccount, replyOf } from './memory-account';

// #2520: a failed identity read at boot (429, 503, network) is tried again by itself; a 401 stays a sign-out.

const SESSION = { accountId: 'player', isAdmin: false, csrfToken: 'csrf' };

/** An injected clock: timers fire only on `advance`, in time order. */
function clock() {
  let t = 0;
  const timers = new Set<{ at: number; fn: () => void }>();
  return {
    now: () => t,
    schedule(ms: number, fn: () => void) { const e = { at: t + ms, fn }; timers.add(e); return () => { timers.delete(e); }; },
    waits: () => [...timers].map(e => e.at - t),
    async advance(ms: number) {
      const end = t + ms;
      for (;;) {
        const next = [...timers].filter(e => e.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!next) break;
        timers.delete(next); t = next.at; next.fn();
        for (let i = 0; i < 20; i++) await Promise.resolve();
      }
      t = end;
    },
  };
}

/** A real identity on the in-memory adapter: the boot read answers `boot`, later reads answer from `then`. */
async function boot(first: AccountReply, then: AccountReply[]) {
  const answers = [first, ...then];
  const mem = memoryAccount(() => answers.shift() ?? replyOf(200, SESSION));
  const identity = createIdentity({ requests: mem.for, cloud: null });
  const seen: IdentitySnapshot[] = [];
  identity.subscribe(who => { seen.push(who); });
  await identity.refresh();
  const c = clock();
  let wake: (() => void) | null = null;
  retryIdentity({ identity, now: c.now, schedule: c.schedule, wake: fn => { wake = fn; return () => { wake = null; }; } });
  const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
  return { identity, mem, seen, c, wake: async () => { wake?.(); await flush(); }, woken: () => wake !== null };
}

describe('identity retry after a failed boot read (#2520)', () => {
  it('429: waits the Retry-After, then the identity change runs once with the session', async () => {
    const b = await boot(replyOf(429, { error: 'rate-limit' }, 60_000), [replyOf(200, SESSION)]);
    expect(b.identity.view).toMatchObject({ status: 'rate-limited', session: null });
    expect(b.seen).toEqual([]);
    expect(b.c.waits()).toEqual([60_000]);
    await b.c.advance(59_999);
    expect(b.mem.requests).toHaveLength(1);
    // A wake before the Retry-After passed sends nothing: the server would refuse it.
    await b.wake();
    expect(b.mem.requests).toHaveLength(1);
    await b.c.advance(1);
    expect(b.mem.requests).toHaveLength(2);
    expect(b.identity.view.session).toMatchObject({ accountId: 'player' });
    expect(b.seen).toEqual([expect.objectContaining({ accountId: 'player' })]);
    expect(b.c.waits()).toEqual([]);
    expect(b.woken()).toBe(false);
  });

  it('429 without Retry-After uses the backoff', async () => {
    const b = await boot(replyOf(429, {}), []);
    expect(b.c.waits()).toEqual([IDENTITY_RETRY_MS[0]]);
  });

  it('503: backs off step by step until the server answers', async () => {
    const b = await boot(replyOf(503), [replyOf(503), replyOf(200, SESSION)]);
    expect(b.identity.view.status).toBe('unavailable');
    expect(b.c.waits()).toEqual([IDENTITY_RETRY_MS[0]]);
    await b.c.advance(IDENTITY_RETRY_MS[0]);
    expect(b.mem.requests).toHaveLength(2);
    expect(b.identity.view).toMatchObject({ status: 'unavailable', session: null });
    expect(b.seen).toEqual([]);
    expect(b.c.waits()).toEqual([IDENTITY_RETRY_MS[1]]);
    await b.c.advance(IDENTITY_RETRY_MS[1]);
    expect(b.mem.requests).toHaveLength(3);
    expect(b.seen).toEqual([expect.objectContaining({ accountId: 'player' })]);
    expect(b.c.waits()).toEqual([]);
  });

  it('network error: the last wait repeats while the reads fail', async () => {
    const fails = IDENTITY_RETRY_MS.length + 1;
    const b = await boot(replyOf(0), Array.from({ length: fails }, () => replyOf(0)));
    expect(b.identity.view.status).toBe('error');
    for (let i = 0; i < fails; i++) {
      expect(b.c.waits()).toEqual([IDENTITY_RETRY_MS[Math.min(i, IDENTITY_RETRY_MS.length - 1)]]);
      await b.c.advance(b.c.waits()[0]!);
    }
    expect(b.mem.requests).toHaveLength(fails + 1);
    expect(b.seen).toEqual([]);
    await b.c.advance(IDENTITY_RETRY_MS[IDENTITY_RETRY_MS.length - 1]);
    expect(b.seen).toEqual([expect.objectContaining({ accountId: 'player' })]);
  });

  it('network error: going online or visible tries at once and drops the pending timer', async () => {
    const b = await boot(replyOf(0), [replyOf(200, SESSION)]);
    expect(b.woken()).toBe(true);
    await b.wake();
    expect(b.mem.requests).toHaveLength(2);
    expect(b.identity.view.session).toMatchObject({ accountId: 'player' });
    expect(b.c.waits()).toEqual([]);
    expect(b.woken()).toBe(false);
  });

  it('401 at boot keeps today\'s behaviour: signed out, a guest, no retry', async () => {
    const b = await boot(replyOf(401), []);
    expect(b.identity.view.session).toBeNull();
    expect(b.seen).toEqual([null]);
    expect(b.c.waits()).toEqual([]);
    expect(b.woken()).toBe(false);
  });

  it('a 401 on a retry ends the retry as a sign-out; the failed reads before it never announced a guest', async () => {
    const b = await boot(replyOf(503), [replyOf(401)]);
    expect(b.seen).toEqual([]);
    await b.c.advance(IDENTITY_RETRY_MS[0]);
    expect(b.seen).toEqual([null]);
    expect(b.c.waits()).toEqual([]);
  });

  it('a successful boot read starts no retry', async () => {
    const b = await boot(replyOf(200, SESSION), []);
    expect(b.c.waits()).toEqual([]);
    expect(b.woken()).toBe(false);
  });
});
