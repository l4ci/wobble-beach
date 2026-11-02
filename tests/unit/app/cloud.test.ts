import { describe, expect, it, vi } from 'vitest';
import { setupCloud, type CloudDeps } from '../../../src/app/cloud';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import { SyncingRepository } from '../../../src/storage/syncing-repository';
import type { KeyValueStore } from '../../../src/storage/kv-repository';

function memKv(init: Record<string, string> = {}): KeyValueStore & { data: Map<string, string> } {
  const data = new Map(Object.entries(init));
  return { data, get: k => data.get(k) ?? null, set: (k, v) => { data.set(k, v); }, remove: k => { data.delete(k); } };
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
function deps(over: Partial<CloudDeps> = {}): CloudDeps & { timers: Array<() => void> } {
  const timers: Array<() => void> = [];
  return {
    origin: '/api', kv: memKv(), fetch: (async () => { throw new TypeError('offline'); }) as unknown as typeof fetch,
    clock: () => 1000, schedule: (_ms, fn) => { timers.push(fn); }, onFailing: vi.fn(), timers, ...over,
  };
}
const make = () => new MemoryRepository(() => 'id');

describe('setupCloud', () => {
  it('without cloud config the local repository is used unchanged', async () => {
    const local = make();
    const c = setupCloud(local, null);
    expect(c.repo).toBe(local);
    await expect(c.start()).resolves.toBeUndefined();
  });
  it('with a config the repository is a SyncingRepository over the local one', () => {
    expect(setupCloud(make(), deps()).repo).toBeInstanceOf(SyncingRepository);
  });
  it('start never rejects when the network is down', async () => {
    const d = deps();
    const c = setupCloud(make(), d);
    await c.repo.saveStreak(2, { cur: 1, best: 1 });
    await expect(c.start()).resolves.toBeUndefined();
  });
  it('drops the sync state when the token is gone, so the next start seeds anew', () => {
    const kv = memKv({ 'bv.sync': '{"seeded":true,"cursor":9}' });
    setupCloud(make(), deps({ kv }));
    expect(kv.get('bv.sync')).toBeNull();
  });
  it('keeps the sync state while the token exists', () => {
    const kv = memKv({ 'bv.sync': '{"seeded":true}', 'bv.sync.token': 't' });
    setupCloud(make(), deps({ kv }));
    expect(kv.get('bv.sync')).toBe('{"seeded":true}');
  });
  it('reports failing once on 401', async () => {
    const onFailing = vi.fn();
    const f = (async (url: string) => url.endsWith('/devices') ? json(201, { deviceId: 'd', secret: 's' }) : json(401, {})) as unknown as typeof fetch;
    const c = setupCloud(make(), deps({ fetch: f, onFailing }));
    await c.repo.saveStreak(2, { cur: 1, best: 1 });
    await c.start();
    await (c.repo as SyncingRepository).flush();
    expect(onFailing).toHaveBeenCalledTimes(1);
  });
  it('pushes a save to the server once online', async () => {
    const pushed: unknown[] = [];
    const f = (async (url: string, init?: RequestInit) => {
      if (url.endsWith('/devices')) return json(201, { deviceId: 'd', secret: 's' });
      if (init?.method === 'POST') { const docs = (JSON.parse(init.body as string) as { docs: Array<{ key: string }> }).docs; pushed.push(...docs.map(x => x.key)); return json(200, { accepted: docs.map(x => x.key), rejected: [], invalid: [] }); }
      return json(200, { docs: [], cursor: 0 });
    }) as unknown as typeof fetch;
    const c = setupCloud(make(), deps({ fetch: f }));
    await c.repo.saveStreak(2, { cur: 4, best: 4 });
    await c.start();
    expect(pushed).toContain('streak:2');
  });
});
