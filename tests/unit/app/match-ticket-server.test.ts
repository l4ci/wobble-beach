import { memoryWorld } from '../../../packages/server/src/memory-world';
import { afterEach, describe, expect, it } from 'vitest';
import { CANONICAL_VERSION } from '@wobble/shared/match';
import { ROUTES, routePath, type MatchCheckpoint, type MatchTicket } from '@wobble/shared/protocol';
import { buildApp, type AppDeps } from '../../../packages/server/src/app';
import { testApp } from '../../../packages/server/test/test-app';
import { DECLARED, authDeps, checksumOf, fixtureOf, login, origin, request, type Account } from '../../../packages/server/test/match-http';
import { decodeFrames } from '../../fixtures/conformance/conformance';
import { checksumMatch } from '../../../src/sim/checksum';
import { replayMatch } from '../../../src/sim/replay';
import { createMatchSeat, createTicketClient, type MatchSeat, type SeatTimers, type TicketClient } from '../../../src/app/online/match-ticket';
import { createAccountRequests } from '../../../src/app/account-request';

// The client half of #1078 slice 5 against the real match routes (#1329): seat 0 takes a ticket, seat 1 joins it, both feed
// the confirmed frames of a recorded online match one at a time, checkpoint, upload and read the server's verdict.
const closers: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closers.splice(0)) await close(); });

type App = Awaited<ReturnType<typeof buildApp>>;

/** `fetch` over `app.inject`, as the browser sends it: same-origin cookie and `Origin`. */
const fetchVia = (app: App, a: Account): typeof fetch => (async (input: string | URL | Request, init: RequestInit = {}) => {
  const u = new URL(String(input));
  const res = await app.inject({
    method: (init.method ?? 'GET') as 'GET', url: u.pathname + u.search,
    headers: { ...(init.headers as Record<string, string>), cookie: a.cookie, origin },
    ...(init.body ? { payload: String(init.body) } : {}),
  });
  const headers = new Headers();
  for (const [k, v] of Object.entries(res.headers)) if (typeof v === 'string') headers.set(k, v);
  return new Response(res.statusCode === 204 ? null : res.body, { status: res.statusCode, headers });
}) as typeof fetch;

/** Timers the test runs by hand. */
function manualTimers(): SeatTimers & { run(): void; count(): number } {
  let next = 0;
  const due = new Map<number, () => void>();
  return {
    set(fn) { due.set(++next, fn); return next; },
    clear(h) { due.delete(h as number); },
    run() { const fns = [...due.values()]; due.clear(); for (const fn of fns) fn(); },
    count: () => due.size,
  };
}

async function rig() {
  const fx = fixtureOf('online-turbo-bo3');
  let now = 10_000_000;
  const { store, auth: authStore } = memoryWorld(() => now);
  const auth = authDeps(authStore, () => now);
  const app = await testApp({ store, ...auth.deps, matches: { enabled: true, newSeed: () => fx.seed, sweepMs: 0 } } as AppDeps);
  closers.push(() => app.close());
  const seat = async (name: string) => {
    const a = await login(app, store, auth.token, name);
    const client = createTicketClient({ api: createAccountRequests({ origin: 'https://wobble-beach.gg', fetch: fetchVia(app, a), identity: () => ({ accountId: name, csrfToken: a.headers['x-csrf-token']! }), deviceToken: () => a.bearer }) });
    return { a, client };
  };
  const status = async (a: Account, id: string) => (await app.inject({ method: 'GET', url: routePath(ROUTES.matchStatus.path, { id }), headers: a.headers })).json() as { status: string; verdict?: { status: string; result?: Record<string, unknown> } };
  return { fx, app, seat, status, advance: (ms: number) => { now += ms; } };
}

/** Records every checkpoint a seat sends. */
function spy(client: TicketClient): { client: TicketClient; sent: MatchCheckpoint[] } {
  const sent: MatchCheckpoint[] = [];
  return { sent, client: { ...client, checkpoint: (id, cp) => { sent.push(cp); return client.checkpoint(id, cp); } } };
}

describe('match ticket client against the real match routes', () => {
  it('seat 0 takes, seat 1 joins, both checkpoint equal links and upload: the ticket settles with the recorded result', async () => {
    const r = await rig();
    const [host, guest] = [await r.seat('host'), await r.seat('guest')];
    const req = request(r.fx), rules = req.rules;
    const issued = await host.client.issue({ version: CANONICAL_VERSION, declared: DECLARED, mode: 'online', rules: { ...rules, mode: 'online' } });
    expect(issued.ok).toBe(true);
    const t0 = (issued as { body: MatchTicket }).body;
    expect(t0).toMatchObject({ side: 0, seed: r.fx.seed, mode: 'online' });
    const joined = await guest.client.join(t0.id, { version: CANONICAL_VERSION, profileId: null, declared: DECLARED });
    expect(joined).toMatchObject({ ok: true, body: { id: t0.id, side: 1, seed: r.fx.seed } });
    const t1 = (joined as { body: MatchTicket }).body;

    const logs: string[] = [];
    const log = { info: (l: string) => logs.push(l), warn: (l: string) => logs.push(l) };
    const timers = [manualTimers(), manualTimers()];
    const spies = [spy(host.client), spy(guest.client)];
    const seats: MatchSeat[] = [createMatchSeat({ client: spies[0]!.client, ticket: t0, timers: timers[0]!, log }), createMatchSeat({ client: spies[1]!.client, ticket: t1, timers: timers[1]!, log })];
    const frames = decodeFrames(r.fx.frames);
    for (let tick = 0; tick < frames.length; tick++) {
      for (const s of seats) s.confirmed(tick, frames[tick]!);
      if ((tick + 1) % 30 === 0) { r.advance(400); await Promise.all(seats.map(s => s.flush())); }   // turbo: 75 ticks a second
    }
    r.advance(1000);
    for (const s of seats) s.ended({ frames, checksum: checksumOf(r.fx), leaving: false });
    await Promise.all(seats.map(s => s.flush()));
    r.advance(15_000);
    for (const t of timers) t.run();
    await Promise.all(seats.map(s => s.flush()));

    // AC-2: every 4th stride (server tick = client key + 1) and the last whole stride at game over, the same links on both seats.
    const last = Math.floor(frames.length / 30) * 30;
    const ticks = spies[0]!.sent.map(c => c.tick);
    expect(ticks.slice(0, 3)).toEqual([120, 240, 360]);
    expect(ticks.at(-1)).toBe(last);
    expect(ticks.slice(0, -1).every(t => t % 120 === 0)).toBe(true);
    expect(spies[1]!.sent).toEqual(spies[0]!.sent);
    // AC-3: both logs uploaded, the ticket settled with the recorded result; AC-5: the verdict is logged.
    for (const a of [host.a, guest.a]) {
      expect(await r.status(a, t0.id)).toMatchObject({ status: 'settled', verdict: { status: 'accepted', result: { ticketId: t0.id, winner: r.fx.expected.winner, ticks: frames.length } } });
    }
    expect(seats.map(s => s.state)).toEqual(['closed', 'closed']);
    expect(logs.filter(l => l.includes('settled'))).toHaveLength(2);
  }, 60_000);

  it('the other seat goes silent mid-match: the staying seat keeps reading, uploads its unfinished log and wins by departure', async () => {
    const r = await rig();
    const [host, guest] = [await r.seat('host'), await r.seat('guest')];
    const rules = { ...request(r.fx).rules, mode: 'online' as const };
    const t0 = ((await host.client.issue({ version: CANONICAL_VERSION, declared: DECLARED, mode: 'online', rules })) as { body: MatchTicket }).body;
    const t1 = ((await guest.client.join(t0.id, { version: CANONICAL_VERSION, profileId: null, declared: DECLARED })) as { body: MatchTicket }).body;
    const logs: string[] = [];
    const log = { info: (l: string) => logs.push(l), warn: (l: string) => logs.push(l) };
    const timers = manualTimers();
    const stay = createMatchSeat({ client: host.client, ticket: t0, timers, log });
    const gone = createMatchSeat({ client: guest.client, ticket: t1, timers: manualTimers(), log });
    // Both play the first 6000 ticks (points were scored), then seat 1's tab dies: it never sends anything again.
    const all = decodeFrames(r.fx.frames), cut = 6000, frames = all.slice(0, cut);
    for (let tick = 0; tick < cut; tick++) {
      stay.confirmed(tick, frames[tick]!); gone.confirmed(tick, frames[tick]!);
      if ((tick + 1) % 30 === 0) { r.advance(400); await Promise.all([stay.flush(), gone.flush()]); }
    }
    // The link is down: reads every 15 s through the reconnect window, then the unfinished log, then reads until the verdict.
    stay.idle(true);
    for (let i = 0; i < 4; i++) { r.advance(15_000); timers.run(); await stay.flush(); }
    stay.ended({ frames, checksum: checksumMatch(replayMatch({ seed: r.fx.seed, rules: r.fx.rules, frames })), leaving: false });
    await stay.flush();
    for (let i = 0; i < 12 && stay.state === 'ended'; i++) { r.advance(15_000); timers.run(); await stay.flush(); }

    expect(stay.state).toBe('closed');
    expect(await r.status(host.a, t0.id)).toMatchObject({ status: 'settled', verdict: { status: 'accepted', result: { winner: 0, ending: 'departure' } } });
    expect(logs.filter(l => l.includes('departure'))).toHaveLength(1);
  }, 60_000);
});
