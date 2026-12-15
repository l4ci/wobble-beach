import { describe, expect, it } from 'vitest';

/** A reply the test sends when it chooses: a request in flight. */
function gate() {
  let open!: (r: AccountReply) => void;
  const reply = new Promise<AccountReply>(res => { open = res; });
  return { reply, open };
}
import type { AccountReply } from '../../../src/app/account-request';
import { createIdentity, type IdentitySnapshot } from '../../../src/app/identity';
import { IDENTITY_RETRY_MS, noAnswer, retryIdentity } from '../../../src/app/identity-retry';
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
    /** Fires the next timer `early` ms before its time, as a browser timer or a clock step back can. */
    fireEarly(early: number) {
      const next = [...timers].sort((a, b) => a.at - b.at)[0]!;
      timers.delete(next); t = next.at - early; next.fn();
    },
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
async function boot(first: AccountReply, then: (AccountReply | Promise<AccountReply>)[]) {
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
  return { identity, mem, seen, c, flush, wake: async () => { wake?.(); await flush(); }, wakeNow: () => { wake?.(); }, woken: () => wake !== null };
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

  it('a 429 timer that fires early still reads (the Retry-After was waited), and a failed read arms the next timer', async () => {
    const b = await boot(replyOf(429, {}, 60_000), [replyOf(503), replyOf(200, SESSION)]);
    b.c.fireEarly(1);
    await b.flush();
    expect(b.mem.requests).toHaveLength(2);
    expect(b.identity.view.status).toBe('unavailable');
    expect(b.c.waits()).toEqual([IDENTITY_RETRY_MS[1]]);
    await b.c.advance(IDENTITY_RETRY_MS[1]);
    expect(b.seen).toEqual([expect.objectContaining({ accountId: 'player' })]);
  });

  it('another path that gets the session first (account screen refresh) ends the retry: no extra read, no wake listener', async () => {
    const b = await boot(replyOf(503), [replyOf(200, SESSION)]);
    await b.identity.refresh();
    expect(b.mem.requests).toHaveLength(2);
    expect(b.seen).toEqual([expect.objectContaining({ accountId: 'player' })]);
    expect(b.c.waits()).toEqual([]);
    expect(b.woken()).toBe(false);
    await b.c.advance(10 * 60_000);
    await b.wake();
    expect(b.mem.requests).toHaveLength(2);
  });

  it('another path that gets a 401 first ends the retry as a sign-out', async () => {
    const b = await boot(replyOf(429, {}, 60_000), [replyOf(401)]);
    await b.identity.refresh();
    expect(b.seen).toEqual([null]);
    expect(b.c.waits()).toEqual([]);
    expect(b.woken()).toBe(false);
  });

  it('another path\'s failed read sets one timer again, from its own answer', async () => {
    const b = await boot(replyOf(503), [replyOf(503)]);
    await b.identity.refresh();
    expect(b.mem.requests).toHaveLength(2);
    expect(b.c.waits()).toEqual([IDENTITY_RETRY_MS[1]]);
  });

  it('another path\'s 429 moves the pending timer to its Retry-After; a wake before it sends nothing', async () => {
    const b = await boot(replyOf(503), [replyOf(429, {}, 60_000), replyOf(200, SESSION)]);
    expect(b.c.waits()).toEqual([IDENTITY_RETRY_MS[0]]);
    await b.identity.refresh();
    expect(b.c.waits()).toEqual([60_000]);
    await b.c.advance(IDENTITY_RETRY_MS[0]);
    await b.wake();
    expect(b.mem.requests).toHaveLength(2);
    await b.c.advance(60_000 - IDENTITY_RETRY_MS[0]);
    expect(b.mem.requests).toHaveLength(3);
    expect(b.seen).toEqual([expect.objectContaining({ accountId: 'player' })]);
  });

  it('a 410 this device did not apply is an answer: no retry at boot', async () => {
    const b = await boot(replyOf(410), []);
    expect(b.identity.view.status).toBe('error');
    expect(b.identity.sessionRead().failed).toBe(false);
    expect(b.c.waits()).toEqual([]);
    expect(b.woken()).toBe(false);
  });

  it('a 410 on a retry ends the retry', async () => {
    const b = await boot(replyOf(503), [replyOf(410)]);
    await b.c.advance(IDENTITY_RETRY_MS[0]);
    expect(b.mem.requests).toHaveLength(2);
    expect(b.c.waits()).toEqual([]);
    expect(b.woken()).toBe(false);
  });

  it('race: the timer and a wake at the same moment send one read and run one identity change', async () => {
    const b = await boot(replyOf(503), [replyOf(200, SESSION)]);
    b.c.fireEarly(0);
    b.wakeNow();
    await b.flush();
    expect(b.mem.requests).toHaveLength(2);
    expect(b.seen).toEqual([expect.objectContaining({ accountId: 'player' })]);
    expect(b.c.waits()).toEqual([]);
  });

  it('race: a manual refresh while a retry read is in flight sends nothing more and the change runs once', async () => {
    const g = gate();
    const b = await boot(replyOf(503), [g.reply]);
    await b.c.advance(IDENTITY_RETRY_MS[0]);
    expect(b.mem.requests).toHaveLength(2);
    const manual = b.identity.refresh();
    b.wakeNow();
    g.open(replyOf(200, SESSION));
    await manual; await b.flush();
    expect(b.mem.requests).toHaveLength(2);
    expect(b.seen).toEqual([expect.objectContaining({ accountId: 'player' })]);
    expect(b.c.waits()).toEqual([]);
    expect(b.woken()).toBe(false);
  });

  it('race: the timer during a manual refresh in flight sends nothing more; a failed manual read arms the next timer', async () => {
    const g = gate();
    const b = await boot(replyOf(503), [g.reply, replyOf(200, SESSION)]);
    const manual = b.identity.refresh();
    expect(b.mem.requests).toHaveLength(2);
    await b.c.advance(IDENTITY_RETRY_MS[0]);
    expect(b.mem.requests).toHaveLength(2);
    g.open(replyOf(503));
    await manual; await b.flush();
    expect(b.c.waits()).toEqual([IDENTITY_RETRY_MS[1]]);
    await b.c.advance(IDENTITY_RETRY_MS[1]);
    expect(b.mem.requests).toHaveLength(3);
    expect(b.seen).toEqual([expect.objectContaining({ accountId: 'player' })]);
  });
});

describe('noAnswer: the last finished identity read got no answer (#2520)', () => {
  async function watched(first: AccountReply | Promise<AccountReply>) {
    const answers = [first];
    const mem = memoryAccount(() => answers.shift() ?? replyOf(200, SESSION));
    const identity = createIdentity({ requests: mem.for, cloud: null });
    return { identity, answerless: noAnswer(identity) };
  }

  it('false while the first read is pending (a normal boot), true once it failed', async () => {
    const g = gate();
    const w = await watched(g.reply);
    const boot = w.identity.refresh();
    expect(w.identity.view.busy).toBe(true);
    expect(w.answerless()).toBe(false);
    g.open(replyOf(429, {}, 60_000)); await boot;
    expect(w.answerless()).toBe(true);
  });

  it('a retry in flight keeps true; the session ends it', async () => {
    const r = gate();
    const answers: (AccountReply | Promise<AccountReply>)[] = [replyOf(503), r.reply];
    const mem = memoryAccount(() => answers.shift() ?? replyOf(200, SESSION));
    const identity = createIdentity({ requests: mem.for, cloud: null });
    const answerless = noAnswer(identity);
    await identity.refresh();
    expect(answerless()).toBe(true);
    const retry = identity.refresh();
    expect(identity.view.busy).toBe(true);
    expect(answerless()).toBe(true);
    r.open(replyOf(200, SESSION)); await retry;
    expect(answerless()).toBe(false);
  });

  it('a 401 or an unapplied 410 is an answer: false', async () => {
    for (const reply of [replyOf(401), replyOf(410)]) {
      const w = await watched(reply);
      await w.identity.refresh();
      expect(w.answerless()).toBe(false);
    }
  });
});

describe('sign-in steps during a retry settle nothing about the session (#2520)', () => {
  const LOGIN = { status: 'sent' };
  it('a malformed code, a mail sent and a wrong code keep the retry, its step and the unconfirmed state; a confirmed code ends them', async () => {
    const b = await boot(replyOf(503), [replyOf(202, LOGIN), replyOf(401, { error: 'wrong-code' }), replyOf(200, SESSION)]);
    const answerless = noAnswer(b.identity);
    expect(answerless()).toBe(true);
    expect(b.c.waits()).toEqual([IDENTITY_RETRY_MS[0]]);
    // Not six digits: no request, the status says wrong-code.
    await b.identity.submitCode('12'); await b.flush();
    expect(b.identity.view.status).toBe('wrong-code');
    await b.identity.requestLink('player@example.test'); await b.flush();
    expect(b.identity.view.status).toBe('sent');
    await b.identity.submitCode('123456'); await b.flush();
    expect(b.identity.view.status).toBe('wrong-code');
    expect(b.mem.requests).toHaveLength(3);
    expect(answerless()).toBe(true);
    // Still the first wait: nothing moved the backoff a step, and the timer is armed.
    expect(b.c.waits()).toEqual([IDENTITY_RETRY_MS[0]]);
    expect(b.woken()).toBe(true);
    await b.identity.submitCode('654321'); await b.flush();
    expect(b.identity.view.session).toMatchObject({ accountId: 'player' });
    expect(answerless()).toBe(false);
    expect(b.c.waits()).toEqual([]);
    expect(b.woken()).toBe(false);
    expect(b.seen).toEqual([expect.objectContaining({ accountId: 'player' })]);
  });

  it('the timer during a sign-in request in flight reads once that request ends', async () => {
    const g = gate();
    const b = await boot(replyOf(503), [g.reply, replyOf(200, SESSION)]);
    const link = b.identity.requestLink('player@example.test');
    await b.c.advance(IDENTITY_RETRY_MS[0]);
    expect(b.mem.requests).toHaveLength(2);
    g.open(replyOf(202, LOGIN)); await link; await b.flush();
    expect(b.c.waits()).toEqual([IDENTITY_RETRY_MS[0]]);
    await b.c.advance(IDENTITY_RETRY_MS[0]);
    expect(b.mem.requests).toHaveLength(3);
    expect(b.identity.view.session).toMatchObject({ accountId: 'player' });
  });
});
