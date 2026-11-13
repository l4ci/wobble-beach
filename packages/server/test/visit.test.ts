import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app';
import { memoryStore } from '../src/memory-store';
import { memoryVisitStore, type VisitStore, type MemoryVisitStore } from '../src/visit-store';

const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222';
const T0 = Date.UTC(2026, 10, 3, 12), HOUR = 3_600_000;
let clock = T0;
const apps: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map(a => a.close())); });
async function make(over: { store?: VisitStore; cloudReady?: () => boolean; requestLog?: (l: string) => void; queueLimit?: number } = {}) {
  clock = T0;
  const store = over.store ?? memoryVisitStore();
  const app = await buildApp({
    store: memoryStore(), hashSecret: s => s, newSecret: () => 's', signal: { now: () => clock },
    visits: { store, flushEveryMs: 60_000, rollUpEveryMs: 1_000_000_000, waitMs: 50, ...(over.queueLimit ? { queueLimit: over.queueLimit } : {}) },
    ...(over.cloudReady ? { cloudReady: over.cloudReady } : {}), ...(over.requestLog ? { requestLog: over.requestLog } : {}),
  });
  apps.push(app);
  /** Finishes the pending writes (close flushes) and reads the store. */
  const stored = async () => { await app.close(); apps.splice(apps.indexOf(app), 1); return (store as MemoryVisitStore).dump(); };
  const post = (payload: unknown, remoteAddress = '192.0.2.7', headers: Record<string, string> = {}) => app.inject({ method: 'POST', url: '/visit', payload: payload as object, remoteAddress, headers });
  return { app, store, post, stored };
}
const first = { referrerHost: 'search.example', path: '/play' };

describe('948 POST /visit', () => {
  it('answers 204 and records the visit with the server clock', async () => {
    const { post, stored } = await make();
    const r = await post({ visit: A, first });
    expect(r.statusCode).toBe(204);
    expect(r.body).toBe('');
    expect((await stored()).visits).toEqual([{ id: A, startedAt: T0, lastSeenAt: T0, referrerHost: 'search.example', landingPath: '/play' }]);
  });
  it('records a direct visit with no referrer', async () => {
    const { post, stored } = await make();
    await post({ visit: A, first: { path: '/' } });
    expect((await stored()).visits[0]).toMatchObject({ referrerHost: null, landingPath: '/' });
  });
  it('drops query and fragment from the path even when the client sends them', async () => {
    const { post, stored } = await make();
    expect((await post({ visit: A, first: { path: '/play?code=SECRET#frag' } })).statusCode).toBe(204);
    expect((await stored()).visits[0]!.landingPath).toBe('/play');
  });
  it('a heartbeat moves last seen to the server time', async () => {
    const { post, stored } = await make();
    await post({ visit: A, first });
    clock = T0 + 30_000; await post({ visit: A });
    clock = T0 + 60_000; await post({ visit: A });
    expect((await stored()).visits[0]).toMatchObject({ startedAt: T0, lastSeenAt: T0 + 60_000 });
  });
  it('coalesces heartbeats: one last-seen write per visit and flush', async () => {
    const batches: { seen: unknown[] }[] = [], store = memoryVisitStore();
    const { post, stored } = await make({ store: { ...store, persist: async b => { batches.push(b); await store.persist(b); } } });
    await post({ visit: A, first }); for (let i = 1; i <= 5; i++) { clock = T0 + i * 1000; await post({ visit: A }); }
    await stored();
    expect(batches.flatMap(b => b.seen)).toHaveLength(1);
  });
  it('a message with first for a known visit does not create a second visit', async () => {
    const { post, stored } = await make();
    await post({ visit: A, first }); clock = T0 + 5; await post({ visit: A, first: { path: '/other' } });
    const { visits } = await stored();
    expect(visits).toHaveLength(1); expect(visits[0]).toMatchObject({ landingPath: '/play', startedAt: T0, lastSeenAt: T0 + 5 });
  });
  it('a heartbeat for a visit from before a restart updates only the existing row', async () => {
    const store = memoryVisitStore();
    await store.persist({ visits: [{ id: A, startedAt: T0 - HOUR, referrerHost: null, landingPath: '/' }], seen: [], events: [] });
    const { post, stored } = await make({ store });
    await post({ visit: A }); await post({ visit: B });
    const { visits } = await stored();
    expect(visits.map(v => [v.id, v.lastSeenAt])).toEqual([[A, T0]]);
  });

  describe('events', () => {
    it('stores events with the server clock and the visit mode', async () => {
      const { post, stored } = await make();
      await post({ visit: A, first, events: [{ seq: 1, kind: 'match-start', mode: 'solo' }] });
      clock = T0 + 5000; await post({ visit: A, events: [{ seq: 2, kind: 'match-end' }, { seq: 3, kind: 'registered' }] });
      expect((await stored()).events).toEqual([
        { visitId: A, seq: 1, at: T0, kind: 'match-start', mode: 'solo' },
        { visitId: A, seq: 2, at: T0 + 5000, kind: 'match-end', mode: null },
        { visitId: A, seq: 3, at: T0 + 5000, kind: 'registered', mode: null },
      ]);
    });
    it('counts a repeated (visit, seq) once', async () => {
      const { post, stored } = await make();
      await post({ visit: A, first, events: [{ seq: 1, kind: 'match-start', mode: 'solo' }] });
      await post({ visit: A, events: [{ seq: 1, kind: 'match-start', mode: 'solo' }, { seq: 1, kind: 'match-end' }] });
      expect((await stored()).events).toHaveLength(1);
    });
    it('an event for an unknown visit creates no visit', async () => {
      const { post, stored } = await make();
      expect((await post({ visit: B, events: [{ seq: 1, kind: 'registered' }] })).statusCode).toBe(204);
      expect(await stored()).toEqual({ visits: [], events: [] });
    });
    it('rejects an unknown kind, an unknown mode, a missing mode on match-start and seq 201', async () => {
      const { post } = await make();
      for (const events of [[{ seq: 1, kind: 'x' }], [{ seq: 1, kind: 'match-start', mode: 'x' }], [{ seq: 1, kind: 'match-start' }], [{ seq: 201, kind: 'registered' }], [{ seq: 0, kind: 'registered' }]])
        expect((await post({ visit: A, first, events })).statusCode).toBe(400);
    });
  });

  it('ignores a visit older than 24 hours: no update, no events', async () => {
    const { post, stored } = await make();
    await post({ visit: A, first });
    clock = T0 + 24 * HOUR; await post({ visit: A, events: [{ seq: 1, kind: 'registered' }] }); // exactly 24 h still counts
    clock = T0 + 24 * HOUR + 1; expect((await post({ visit: A, events: [{ seq: 2, kind: 'registered' }] })).statusCode).toBe(204);
    const { visits, events } = await stored();
    expect(visits[0]!.lastSeenAt).toBe(T0 + 24 * HOUR);
    expect(events.map(e => e.seq)).toEqual([1]);
  });

  describe('validation', () => {
    it('answers 400 invalid-visit for a bad body', async () => {
      const { post } = await make();
      for (const body of [{}, { visit: 'x' }, { visit: A, first: { path: '/', referrerHost: '192.0.2.1' } }, { visit: A, first: { path: '/', referrerHost: 'a.example:8080' } },
        { visit: A, first: { path: '/', referrerHost: 'a'.repeat(254) } }, { visit: A, first: { path: 'nope' } }, { visit: A, extra: 1 }, { visit: A, first: { path: '/' }, events: Array(9).fill({ seq: 1, kind: 'match-end' }) }]) {
        const r = await post(body);
        expect(r.statusCode).toBe(400); expect(r.json()).toEqual({ error: 'invalid-visit' });
      }
    });
    it('rejects an oversized body with 413 and a malformed body with 400', async () => {
      const { post, app } = await make();
      expect((await post({ visit: A, first: { path: '/' + 'a'.repeat(1100) } })).statusCode).toBe(413);
      expect((await app.inject({ method: 'POST', url: '/visit', headers: { 'content-type': 'application/json' }, payload: '{nope' })).statusCode).toBe(400);
    });
    it('accepts a text/plain body (sendBeacon with a string) and answers 400 for broken text', async () => {
      const { post, app, stored } = await make();
      const r = await app.inject({ method: 'POST', url: '/visit', headers: { 'content-type': 'text/plain;charset=UTF-8' }, payload: JSON.stringify({ visit: A, first }), remoteAddress: '192.0.2.7' });
      expect(r.statusCode).toBe(204);
      expect((await app.inject({ method: 'POST', url: '/visit', headers: { 'content-type': 'text/plain;charset=UTF-8' }, payload: '{nope' })).statusCode).toBe(400);
      expect((await app.inject({ method: 'POST', url: '/visit', headers: { 'content-type': 'text/plain' }, payload: JSON.stringify({ visit: A, first: { path: '/' }, x: 1 }) })).statusCode).toBe(400);
      void post;
      expect((await stored()).visits).toHaveLength(1);
    });
    it('keeps JSON parsing of text/plain off other routes', async () => {
      const { app } = await make();
      const report = { reason: 'ice-failed', role: 'guest', elapsedMs: 15000, ice: ['checking', 'failed'], gathering: ['gathering', 'complete'], local: ['host'], remote: ['host'], build: '012345abcdef', browser: 'firefox' };
      expect((await app.inject({ method: 'POST', url: '/connect-failures', headers: { 'content-type': 'text/plain' }, payload: JSON.stringify(report) })).statusCode).toBe(400);
      expect((await app.inject({ method: 'POST', url: '/connect-failures', payload: report })).statusCode).toBe(204);
    });
  });

  describe('limits', () => {
    it('lets one address start 10 visits a minute: the 11th is 429', async () => {
      const { post } = await make();
      const ids = Array.from({ length: 11 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
      const codes = []; for (const visit of ids) codes.push((await post({ visit, first })).statusCode);
      expect(codes).toEqual([...Array(10).fill(204), 429]);
      expect((await post({ visit: ids[0] })).statusCode).toBe(204); // heartbeats are on the larger budget
      expect((await post({ visit: A, first }, '192.0.2.99')).statusCode).toBe(204); // another address has its own budget
    });
    it('lets the new-visit window pass after a minute', async () => {
      const { post } = await make();
      const id = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
      for (let i = 0; i < 10; i++) await post({ visit: id(i), first });
      expect((await post({ visit: id(10), first })).statusCode).toBe(429);
      clock = T0 + 60_001;
      expect((await post({ visit: id(10), first })).statusCode).toBe(204);
    });
    it('lets one address send 60 messages a minute: the 61st is 429', async () => {
      const { post } = await make();
      const codes = []; for (let i = 0; i < 61; i++) codes.push((await post({ visit: A })).statusCode);
      expect(codes.slice(0, 60).every(c => c === 204)).toBe(true);
      expect(codes[60]).toBe(429);
    });
    it('a rejected new visit stores nothing', async () => {
      const { post, stored } = await make();
      for (let i = 0; i < 10; i++) await post({ visit: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, first });
      await post({ visit: A, first });
      expect((await stored()).visits.map(v => v.id)).not.toContain(A);
    });
  });

  it('answers 204 at once while the store hangs, and a full queue still answers 204', async () => {
    const hang: VisitStore = { ...memoryVisitStore(), persist: () => new Promise(() => {}), rollUp: () => new Promise(() => {}), daily: async () => [] };
    const { post } = await make({ store: hang, queueLimit: 4 });
    for (let i = 0; i < 20; i++) expect((await post({ visit: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, first }, `192.0.2.${i}`)).statusCode).toBe(204);
  });
  it('stays open while cloud routes are closed', async () => {
    const { post, stored } = await make({ cloudReady: () => false });
    expect((await post({ visit: A, first })).statusCode).toBe(204);
    expect((await stored()).visits).toHaveLength(1);
  });
  it('answers the CORS preflight of a cross-origin page and sets the allow-origin header on the reply', async () => {
    const { app, post } = await make();
    const pre = await app.inject({ method: 'OPTIONS', url: '/visit', headers: { origin: 'http://localhost:5173', 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' } });
    expect(pre.statusCode).toBe(204);
    expect(pre.headers['access-control-allow-origin']).toBe('*');
    expect(pre.headers['access-control-allow-methods']).toBe('POST');
    expect(pre.headers['access-control-allow-headers']).toBe('content-type');
    expect((await post({ visit: A, first })).headers['access-control-allow-origin']).toBe('*');
  });
  it('never logs the address or the visit id', async () => {
    const lines: string[] = [];
    const { post } = await make({ requestLog: l => lines.push(l) });
    await post({ visit: A, first }, '192.0.2.77');
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join('\n')).not.toMatch(/192\.0\.2\.77|11111111-1111/);
    expect(JSON.parse(lines[0]!)).toMatchObject({ route: '/visit', status: 204 });
  });
});
