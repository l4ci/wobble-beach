import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { ROUTES, isCloudPath, type SyncDoc } from '@wobble/shared';
import type { FastifyInstance, HTTPMethods } from 'fastify';
import { createTokenSource, fetchTransport } from '../../../src/app/cloud-transport';
import { buildApp } from '../src/app';
import { memoryStore } from '../src/memory-store';

const apps: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map(a => a.close())); });
async function server(): Promise<FastifyInstance> {
  let n = 0;
  const app = await buildApp({ store: memoryStore(), hashSecret: s => createHash('sha256').update(s).digest('hex'), newSecret: () => `secret-${++n}` });
  apps.push(app);
  return app;
}
/** The client's fetch, answered in-process by the real app. */
const via = (app: FastifyInstance) => (async (url: string, init: RequestInit = {}) => {
  const res = await app.inject({ method: init.method as HTTPMethods ?? 'GET', url, headers: init.headers as Record<string, string>, payload: init.body as string });
  return new Response(res.body, { status: res.statusCode, headers: { 'content-type': 'application/json' } });
}) as unknown as typeof fetch;
const kv = () => { const m = new Map<string, string>(); return { get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => { m.set(k, v); }, remove: (k: string) => { m.delete(k); } }; };

describe('wire contract', () => {
  it('the server registers every fixed route of the table with its method', async () => {
    const app = await server();
    await app.ready();
    for (const [name, r] of Object.entries(ROUTES)) {
      expect(app.hasRoute({ method: r.method, url: r.path }), name).toBe(true);
    }
  });
  it('derives the cloud-readiness paths from the table', () => {
    for (const r of [ROUTES.deviceCreate, ROUTES.syncPush, ROUTES.syncPull, ROUTES.accountSavesRead, ROUTES.accountSavesRestore, ROUTES.adminStats, ROUTES.replayShare]) expect(isCloudPath(r.path), r.path).toBe(true);
    for (const p of ['/account', '/account/login', '/ice', '/connect-failures', '/signal', '/replays/abc']) expect(isCloudPath(p), p).toBe(p.startsWith('/account'));
  });
  it('client transport round-trips device, push (with invalid) and pull against the app', async () => {
    const f = via(await server());
    const token = createTokenSource('', kv(), f);
    const t = fetchTransport('', token, f);
    const ok: SyncDoc = { key: 'streak:2', body: { cur: 3, best: 5 }, updatedAt: 100 };
    const bad = { key: 'stats:p1', body: 'nope', updatedAt: 101 } as SyncDoc;
    const res = await t.push([ok, bad]);
    expect(res).toEqual({ accepted: ['streak:2'], rejected: [], invalid: ['stats:p1'] });
    const pulled = await t.pull(0);
    expect(pulled.docs.map(d => d.key)).toEqual(['streak:2']);
    expect(pulled.cursor).toBeGreaterThan(0);
  });
});
