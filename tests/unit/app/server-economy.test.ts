import { describe, expect, it } from 'vitest';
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
  queue.enqueue({ accountId: a.id, profileId: 'p1', ticketId: ticket.id, submission, expiresAt: ticket.expiresAt, estimate: { gold: 30, xp: 20 } });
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
    queue.enqueue({ accountId: a.id, profileId: 'p1', ticketId: ticket.id, submission, expiresAt: ticket.expiresAt, estimate: { gold: 30, xp: 20 } });
    await queue.drain();
    expect(queue.pending('p1'), 'expected nothing queued with the switch off').toBe(0);
    down = false;
    await queue.drain();
    expect(posts, 'expected no later send with the switch off').toBe(0);
  });
});

describe('server economy: the not-booked notice', () => {
  it('switch on, live profile: an expired queued result is told once', async () => {
    const out = await expiredResult(true);
    expect(out.live).toBe(true);
    expect(out.notices).toBe(1);
  });
});
