import { describe, expect, it, vi } from 'vitest';
import { readResultQueue } from '../../../src/storage/account-economy';
import type { KeyValueStore } from '../../../src/storage/kv-repository';
import { createServerEconomy } from '../../../src/app/server-economy';
import { economyApi, economyRig, fetchVia } from './economy-rig';

// #1346 review: "a result could not be booked" is news only where the server owns the economy. With the switch off the client
// paid the gold itself, so a queued result that later expires or is refused shows nothing (AC-6).
const memory = (): KeyValueStore => {
  const map = new Map<string, string>();
  return { get: k => map.get(k) ?? null, set: (k, v) => { map.set(k, v); }, remove: k => { map.delete(k); } };
};

async function expiredResult(economyLive: boolean) {
  const r = await economyRig({ economyLive });
  const a = await r.account('notice', 'p1');
  const { ticket, submission } = await r.ticketAndLog(a, 'p1');
  let down = true, notices = 0;
  const f = fetchVia(r.app, a, { fail: (_u, m) => (down && m === 'POST' ? 'before' : null) });
  const { economy, queue } = createServerEconomy({
    kv: memory(), api: economyApi(f, a), online: () => true, newRequestId: () => 'req', client: r.client(a, f),
    session: () => ({ accountId: a.id, csrfToken: a.headers['x-csrf-token']! }),
    now: r.now, schedule: () => undefined, changed: () => undefined, notBooked: () => { notices++; },
  });
  await economy.refresh('p1');
  queue.enqueue({ accountId: a.id, ticketId: ticket.id, submission, expiresAt: ticket.expiresAt, participants: [{ profileId: 'p1', estimate: { gold: 30, xp: 20 } }] });
  await queue.drain();
  expect(queue.pending('p1')).toBe(30);
  r.advance(25 * 60 * 60 * 1000);
  down = false;
  await queue.drain();
  expect(queue.pending('p1')).toBe(0);
  return { live: economy.live('p1'), notices };
}

// #1478 review: with the switch off a failed final upload is handled as before the queue: nothing is kept and nothing is sent
// later, so a late log can never settle (and rate) a ticket that would otherwise expire.
describe('server economy: switch off, no queue', () => {
  it('a failed upload is not queued and never sent later', async () => {
    const r = await economyRig({ economyLive: false });
    const a = await r.account('dark', 'p1');
    const { ticket, submission } = await r.ticketAndLog(a, 'p1');
    let down = true, posts = 0;
    const base = fetchVia(r.app, a, { fail: (_u, m) => (down && m === 'POST' ? 'before' : null) });
    const f: typeof fetch = (u, init) => { if (!down && init?.method === 'POST') posts++; return base(u, init); };
    const { economy, queue } = createServerEconomy({
      kv: memory(), api: economyApi(f, a), online: () => true, newRequestId: () => 'req', client: r.client(a, f),
      session: () => ({ accountId: a.id, csrfToken: a.headers['x-csrf-token']! }),
      now: r.now, schedule: () => undefined, changed: () => undefined, notBooked: () => undefined,
    });
    await economy.refresh('p1');
    expect(economy.live('p1')).toBe(false);
    queue.enqueue({ accountId: a.id, ticketId: ticket.id, submission, expiresAt: ticket.expiresAt, participants: [{ profileId: 'p1', estimate: { gold: 30, xp: 20 } }] });
    await queue.drain();
    expect(queue.pending('p1'), 'expected nothing queued with the switch off').toBe(0);
    down = false;
    await queue.drain();
    expect(posts, 'expected no later send with the switch off').toBe(0);
  });
});

describe('1533 server economy: waiting for the first read is not live', () => {
  it('filters a ticket to confirmed live participants before storing or refreshing it', async () => {
    const kv = memory();
    const { economy, queue } = createServerEconomy({
      kv, api: { usable: () => true, send: async () => ({ kind: 'ok', status: 200, body: { live: true, gold: 0, xp: 0, owned: [], revision: 0 } }) },
      client: { submit: vi.fn().mockResolvedValue({ ok: false, status: 503 }), status: vi.fn() },
      session: () => ({ accountId: 'a', csrfToken: 'csrf' }), online: () => true, newRequestId: () => 'req',
      now: () => 0, schedule: () => undefined, changed: () => undefined, notBooked: () => undefined,
    });
    await economy.refresh('p1');
    const live = { profileId: 'p1', estimate: { gold: 30, xp: 20 } };
    queue.enqueue({ accountId: 'a', ticketId: 'local', submission: { length: 1, body: 'AAAA', checksum: 1 }, expiresAt: 1000,
      participants: [live, { profileId: 'unconfirmed', estimate: { gold: 10, xp: 5 } }] });
    await queue.drain();
    expect(queue.pending('p1')).toBe(30); expect(queue.pending('unconfirmed')).toBe(0);
    expect(readResultQueue(kv).entries[0]?.participants).toEqual([live]);
  });

  it('with the switch off and no economy answer yet, a failed upload is not queued and never sent later; the award guard still holds', async () => {
    const r = await economyRig({ economyLive: false });
    const a = await r.account('waiting', 'p1');
    const { ticket, submission } = await r.ticketAndLog(a, 'p1');
    let down = true, posts = 0;
    const base = fetchVia(r.app, a, { fail: (_u, m) => (down && m === 'POST' ? 'before' : null) });
    const f: typeof fetch = (u, init) => { if (!down && init?.method === 'POST') posts++; return base(u, init); };
    const { economy, queue } = createServerEconomy({
      kv: memory(), api: economyApi(f, a), online: () => true, newRequestId: () => 'req', client: r.client(a, f),
      session: () => ({ accountId: a.id, csrfToken: a.headers['x-csrf-token']! }),
      now: r.now, schedule: () => undefined, changed: () => undefined, notBooked: () => undefined,
    });
    // No economy read has answered: the profile waits (no local pay), but the economy is not confirmed live.
    expect(economy.live('p1'), 'expected the wait not to count as live').toBe(false);
    expect(economy.guarded('p1')).toBe(true);
    queue.enqueue({ accountId: a.id, ticketId: ticket.id, submission, expiresAt: ticket.expiresAt, participants: [{ profileId: 'p1', estimate: { gold: 30, xp: 20 } }] });
    await queue.drain();
    expect(queue.pending('p1'), 'expected nothing queued while waiting').toBe(0);
    down = false;
    await queue.drain();
    expect(posts, 'expected no later send while waiting').toBe(0);
  });
});

describe('server economy: the not-booked notice', () => {
  it('switch on, live profile: an expired queued result is told once', async () => {
    const out = await expiredResult(true);
    expect(out.live).toBe(true);
    expect(out.notices).toBe(1);
  });
});

// #1515 review: offline must clear by itself. After a network error the wiring reads the economy again on its own timer,
// with no player action, no profile switch and no online event; a good answer ends offline and the retries.
describe('server economy: offline recovers without player action', () => {
  it('a network error schedules a bounded re-read; the first good answer clears offline', async () => {
    const r = await economyRig({ economyLive: true });
    const a = await r.account('recover', 'p1');
    let down = false;
    const timers: { ms: number; fn: () => void }[] = [];
    const f = fetchVia(r.app, a, { fail: () => (down ? 'before' : null) });
    const { economy } = createServerEconomy({
      kv: memory(), api: economyApi(f, a), online: () => true, newRequestId: () => 'req', client: r.client(a, f),
      session: () => ({ accountId: a.id, csrfToken: a.headers['x-csrf-token']! }),
      now: r.now, schedule: (ms, fn) => { timers.push({ ms, fn }); }, changed: () => undefined, notBooked: () => undefined,
    });
    await economy.refresh('p1');
    expect(economy.mode('p1')).toBe('live');
    down = true;
    expect((await economy.command({ kind: 'shop', profileId: 'p1', itemId: 'nothing' })).kind).toBe('offline');
    expect(economy.mode('p1')).toBe('offline');
    expect(timers.length, 'expected a re-read on a timer after the network error').toBe(1);
    // Still down: the next try waits longer, never shorter, and is capped.
    await timers.shift()!.fn(); await new Promise(res => setTimeout(res, 20));
    expect(economy.mode('p1')).toBe('offline');
    expect(timers.length).toBe(1);
    const delays = [timers[0]!.ms];
    for (let i = 0; i < 6; i++) { timers.shift()!.fn(); await new Promise(res => setTimeout(res, 20)); delays.push(timers[0]!.ms); }
    expect(delays.every((ms, i) => i === 0 || ms >= delays[i - 1]!)).toBe(true);
    expect(Math.max(...delays)).toBeLessThanOrEqual(60_000);
    down = false;
    timers.shift()!.fn(); await new Promise(res => setTimeout(res, 20));
    expect(economy.mode('p1'), 'expected the timer read to end offline').toBe('live');
    expect(timers.length, 'expected no more re-reads once connected').toBe(0);
  });
});
