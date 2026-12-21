import { memoryWorld } from '../src/memory-world';
import { afterEach, describe, expect, it } from 'vitest';
import { ROUTES } from '@wobble/shared/protocol';
import type { AppDeps } from '../src/app';
import { testApp } from './test-app';
import { TICKETS, authDeps, fixtureOf, login, request, resultUrl, startUrl, submissionOf, type Account } from './match-http';
import { decodeFrames } from '../../../tests/fixtures/conformance/conformance';

// Review follow-ups of #1495 (#1497): a server-issued bracket binds the tournament tickets and pays its podium once, for the
// complete winner path only (AC-1); a local log is bounded by the wall clock since its ticket was issued (AC-2).
const closers: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closers.splice(0)) await close(); });
const PODIUM = ROUTES.tournamentRegistration.path, BRACKETS = '/account/tournaments/brackets';
const fx = fixtureOf('tournament-match');
/** Wall time an honest client needs for the recorded match: its ticks at 60 Hz (the fixture plays at normal speed), plus a minute. */
const MATCH_MS = Math.ceil(decodeFrames(fx.frames).length / 60 * 1000) + 60_000;

async function setup() {
  let now = 10_000_000;
  const { store, auth: authStore } = memoryWorld(() => now);
  const auth = authDeps(authStore, () => now);
  const app = await testApp({ store, ...auth.deps, matches: { enabled: true, newSeed: () => fx.seed, sweepMs: 0 } } as AppDeps);
  closers.push(() => app.close());
  const post = (a: Account, url: string, payload: unknown) => app.inject({ method: 'POST', url, headers: { ...a.headers, 'content-type': 'application/json' }, payload: JSON.stringify(payload) });
  const a = await login(app, store, auth.token, 'bracket-red');
  const id = ((await app.inject({ method: 'GET', url: ROUTES.accountSession.path, headers: a.headers })).json() as { accountId: string }).accountId;
  const read = await app.inject({ method: 'GET', url: ROUTES.accountSavesRead.path, headers: a.headers });
  const docs = ['p1', 'p2'].map(id => ({ key: `profile:${id}`, body: { id, name: 'A', color: 'Orange', ball: 'standard', ballEquipmentVersion: 2, country: '', skin: {}, inventory: [] }, updatedAt: now }));
  expect((await app.inject({ method: 'POST', url: ROUTES.accountSavesSelect.path, headers: { ...a.headers, 'content-type': 'application/json' },
    payload: JSON.stringify({ local: docs, accountRevision: 0, deviceRevision: (read.json() as { device: { revision: number } }).device.revision, choice: 'local' }) })).statusCode).toBe(200);
  return { app, store, post, a, id, advance: (ms: number) => { now += ms; } };
}

describe('#1497 review follow-ups', () => {
  it('AC-1: issues a bracket with its format and size', async () => {
    const r = await setup();
    const res = await r.post(r.a, BRACKETS, { format: 'single', players: 4 });
    expect([res.statusCode, res.json()]).toMatchObject([201, { format: 'single', players: 4 }]);
  });

  it('AC-1: a single won tournament ticket registered alone books nothing', async () => {
    const r = await setup();
    const bracket = ((await r.post(r.a, BRACKETS, { format: 'single', players: 4 })).json() as { bracketId: string }).bracketId;
    const issued = await r.post(r.a, TICKETS, { ...request(fx), profiles: ['p1', null], bracketId: bracket });
    expect(issued.statusCode).toBe(201);
    const id = (issued.json() as { id: string }).id;
    await r.post(r.a, startUrl(id), {});   // a local log counts from its start mark (#2706)
    r.advance(MATCH_MS);
    expect((await r.post(r.a, resultUrl(id), submissionOf(fx))).statusCode).toBe(200);
    const res = await r.post(r.a, PODIUM, { profileId: 'p1', bracketId: bracket, matches: [{ ticketId: id, winnerSide: 0 }] });
    expect(res.statusCode).not.toBe(201);
    expect((await r.store.ledger.entries(r.id)).filter(e => e.source === 'tournament')).toEqual([]);
  });

  it('AC-2: a local log longer than the time since its ticket was issued allows is refused as too-fast', async () => {
    const r = await setup();
    // The recorded tournament match asked for as a local two-player ticket, its log sent right after the issue.
    const base = request(fx);
    const issued = await r.post(r.a, TICKETS, { ...base, mode: '2p', rules: { ...base.rules, mode: '2p' }, profiles: ['p1', null] });
    expect(issued.statusCode).toBe(201);
    const res = await r.post(r.a, resultUrl((issued.json() as { id: string }).id), submissionOf(fx));
    expect([res.statusCode, res.json()]).toEqual([422, { status: 'rejected', reason: 'too-fast' }]);
  });

  it('AC-2: a tournament log sent right after the issue is refused as too-fast', async () => {
    const r = await setup();
    const bracket = ((await r.post(r.a, BRACKETS, { format: 'single', players: 4 })).json() as { bracketId: string }).bracketId;
    const issued = await r.post(r.a, TICKETS, { ...request(fx), profiles: ['p1', null], bracketId: bracket });
    expect(issued.statusCode).toBe(201);
    const id = (issued.json() as { id: string }).id;
    await r.post(r.a, startUrl(id), {});
    r.advance(1_000);
    const early = await r.post(r.a, resultUrl(id), submissionOf(fx));
    expect([early.statusCode, early.json()]).toEqual([422, { status: 'rejected', reason: 'too-fast' }]);
  });

  it('AC-2: a tournament log sent after the wall time of the match is accepted', async () => {
    const r = await setup();
    const bracket = ((await r.post(r.a, BRACKETS, { format: 'single', players: 4 })).json() as { bracketId: string }).bracketId;
    const issued = await r.post(r.a, TICKETS, { ...request(fx), profiles: ['p1', null], bracketId: bracket });
    await r.post(r.a, startUrl((issued.json() as { id: string }).id), {});
    r.advance(MATCH_MS);
    const res = await r.post(r.a, resultUrl((issued.json() as { id: string }).id), submissionOf(fx));
    expect([res.statusCode, res.json()]).toMatchObject([200, { status: 'accepted' }]);
  });
});
