import { expect, it } from 'vitest';
import { ROUTES, weeklyEventAt, type MatchTicket } from '@wobble/shared/protocol';
import type { AppDeps } from '../../../packages/server/src/app';
import { tickHz } from '../../../packages/server/src/match-endings';
import { memoryWorld } from '../../../packages/server/src/memory-world';
import { DECLARED, authDeps, logOf, login, origin, resultUrl, type Account } from '../../../packages/server/test/match-http';
import { testApp } from '../../../packages/server/test/test-app';
import { createAccountRequests } from '../../../src/app/account-request';
import { createTicketClient } from '../../../src/app/online/match-ticket';
import { createSeatTickets } from '../../../src/app/online/seat-tickets';
import { createTicketIssuer, ONLINE_BACKOFF } from '../../../src/app/ticket-issuer';
import { eventRuleInputs } from '../../../src/config/weekly-event';
import type { HandshakePreview } from '../../../src/net/handshake';
import { checksumMatch } from '../../../src/sim/checksum';
import { replayMatch } from '../../../src/sim/replay';
import { driveLog } from '../../fixtures/conformance/conformance';

// The client half against the real match routes: both seats take their ticket through `createSeatTickets` (#2886).
it('books a weekly event match for the named profile of both players', async () => {
  let now = 10_000_000;
  const { store, auth: authStore } = memoryWorld(() => now), auth = authDeps(authStore, () => now);
  const app = await testApp({ store, ...auth.deps, matches: { enabled: true, newSeed: () => 11, sweepMs: 0 } } as AppDeps);
  try {
    const event = weeklyEventAt(now), rules = eventRuleInputs(event, 'online');
    const post = (a: Account, url: string, payload: unknown) => app.inject({ method: 'POST', url, headers: { ...a.headers, 'content-type': 'application/json' }, payload: JSON.stringify(payload) });
    const player = async (name: string, profileId: string) => {
      const a = await login(app, store, auth.token, name);
      const accountId = ((await app.inject({ method: 'GET', url: ROUTES.accountSession.path, headers: a.headers })).json() as { accountId: string }).accountId;
      const read = await app.inject({ method: 'GET', url: ROUTES.accountSavesRead.path, headers: a.headers });
      const doc = { key: `profile:${profileId}`, body: { id: profileId, name: 'A', color: 'Orange', ball: 'standard', ballEquipmentVersion: 2, country: '', skin: {}, inventory: [] }, updatedAt: now };
      expect((await post(a, ROUTES.accountSavesSelect.path, { local: [doc], accountRevision: 0, deviceRevision: (read.json() as { device: { revision: number } }).device.revision, choice: 'local' })).statusCode).toBe(200);
      const fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
        const res = await app.inject({ method: (init.method ?? 'GET') as 'GET', url: new URL(String(input)).pathname, headers: { ...(init.headers as Record<string, string>), cookie: a.cookie, origin }, ...(init.body ? { payload: String(init.body) } : {}) });
        return new Response(res.body, { status: res.statusCode, headers: { 'content-type': 'application/json' } });
      }) as typeof globalThis.fetch;
      const client = createTicketClient({ api: createAccountRequests({ origin: 'https://wobble-beach.gg', fetch, identity: () => ({ accountId, csrfToken: a.headers['x-csrf-token']! }), deviceToken: () => a.bearer }) });
      const timers = { set: (fn: () => void, ms: number) => setTimeout(fn, ms), clear: (h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>) };
      const log = { info() {}, warn(line: string) { throw new Error(line); } };
      const issuer = createTicketIssuer({ client, now: () => now, timers, deadlineMs: 3000, backsOff: ONLINE_BACKOFF });
      return { a, accountId, profileId, seats: createSeatTickets({ issuer, usable: () => true, profile: () => profileId, declared: () => DECLARED, log, timers }) };
    };
    const host = await player('event-host', 'pa'), guest = await player('event-guest', 'pb');
    const t0 = await host.seats.forHost('issued', rules, event, () => Promise.reject(new Error('casual'))) as MatchTicket;
    const t1 = (await guest.seats.forGuest({ rules, seed: t0.seed, ticket: t0.id } as HandshakePreview))!;
    expect([t0.event, t1.event]).toEqual([expect.objectContaining({ eventId: event.eventId }), expect.objectContaining({ eventId: event.eventId })]);
    const played = driveLog(t0.seed!, { ...rules, mode: 'online', level: t0.rules.level } as Parameters<typeof driveLog>[1], [2, 0]);
    const submission = { ...logOf(played.frames as Parameters<typeof logOf>[0]), checksum: checksumMatch(replayMatch(played)) };
    now += Math.ceil(played.frames.length / tickHz(t0.rules) * 1000) + 5000;
    expect((await post(host.a, resultUrl(t0.id), submission)).statusCode).toBe(202);
    const verdict = await post(guest.a, resultUrl(t0.id), submission);
    expect([verdict.statusCode, verdict.json()]).toEqual([200, expect.objectContaining({ status: 'accepted' })]);
    for (const p of [host, guest]) {
      const rows = await store.ledger.entries(p.accountId);
      expect(rows.filter(r => r.source === 'match' && r.profileId === p.profileId && r.ticketId === t0.id)).toHaveLength(1);
      expect((await store.ledger.balance(p.accountId, p.profileId))!.xp).toBeGreaterThan(0);
    }
  } finally { await app.close(); }
});
