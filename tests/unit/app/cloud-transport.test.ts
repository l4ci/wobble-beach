import { describe, expect, it, vi } from 'vitest';
import { createTokenSource, fetchTransport } from '../../../src/app/cloud-transport';
import { TransportError } from '../../../src/storage/syncing-repository';
import type { KeyValueStore } from '../../../src/storage/kv-repository';
import type { SyncDoc } from '../../../src/storage/sync-protocol';

function memKv(init: Record<string, string> = {}): KeyValueStore & { data: Map<string, string> } {
  const data = new Map(Object.entries(init));
  return { data, get: k => data.get(k) ?? null, set: (k, v) => { data.set(k, v); }, remove: k => { data.delete(k); } };
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const doc: SyncDoc = { key: 'streak:2', body: { cur: 1, best: 3 }, updatedAt: 5 };

describe('createTokenSource', () => {
  it('requests a device once, stores the secret and reuses it', async () => {
    const kv = memKv();
    const f = vi.fn(async () => json(201, { deviceId: 'd1', secret: 's3cret' }));
    const src = createTokenSource('/api', kv, f as unknown as typeof fetch);
    expect(await src.get()).toBe('s3cret');
    expect(await src.get()).toBe('s3cret');
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0]).toEqual(['/api/devices', { method: 'POST' }]);
    expect(kv.get('bv.sync.token')).toBe('s3cret');
  });
  it('shares one in-flight request between concurrent callers', async () => {
    const f = vi.fn(async () => json(201, { deviceId: 'd1', secret: 'x' }));
    const src = createTokenSource('/api', memKv(), f as unknown as typeof fetch);
    await Promise.all([src.get(), src.get()]);
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('reads a stored secret without a request', async () => {
    const f = vi.fn();
    expect(await createTokenSource('/api', memKv({ 'bv.sync.token': 'old' }), f as unknown as typeof fetch).get()).toBe('old');
    expect(f).not.toHaveBeenCalled();
  });
  it('does not cache a failed request and reports its status', async () => {
    const kv = memKv();
    const f = vi.fn().mockResolvedValueOnce(json(429, {})).mockResolvedValueOnce(json(201, { deviceId: 'd', secret: 'ok' }));
    const src = createTokenSource('/api', kv, f as unknown as typeof fetch);
    await expect(src.get()).rejects.toMatchObject({ status: 429 });
    expect(await src.get()).toBe('ok');
  });
  it('drop forgets the stored secret', async () => {
    const kv = memKv({ 'bv.sync.token': 'old' });
    const src = createTokenSource('/api', kv, vi.fn() as unknown as typeof fetch);
    await src.get();
    src.drop();
    expect(kv.get('bv.sync.token')).toBeNull();
  });
});

describe('fetchTransport', () => {
  const token = (drop = vi.fn()) => ({ get: async () => 'tok', drop });
  it('push posts the docs with the bearer secret and returns accepted and rejected', async () => {
    const f = vi.fn(async () => json(200, { accepted: ['streak:2'], rejected: [], invalid: [] }));
    const res = await fetchTransport('/api', token(), f as unknown as typeof fetch).push([doc]);
    expect(res).toEqual({ accepted: ['streak:2'], rejected: [] });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/sync');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer tok');
    expect(JSON.parse(init.body as string)).toEqual({ docs: [doc] });
  });
  it('pull sends the cursor and returns docs and cursor', async () => {
    const f = vi.fn(async () => json(200, { docs: [doc], cursor: 7 }));
    const res = await fetchTransport('/api', token(), f as unknown as typeof fetch).pull(3);
    expect(res).toEqual({ docs: [doc], cursor: 7 });
    expect((f.mock.calls[0] as unknown as [string])[0]).toBe('/api/sync?since=3');
  });
  it('maps 401 to TransportError(401) and drops the token once', async () => {
    const drop = vi.fn();
    const f = vi.fn(async () => json(401, { error: 'unauthorized' }));
    const t = fetchTransport('/api', token(drop), f as unknown as typeof fetch);
    const err = await t.push([doc]).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(TransportError);
    expect((err as TransportError).status).toBe(401);
    expect(drop).toHaveBeenCalledTimes(1);
    expect(f).toHaveBeenCalledTimes(1); // no retry loop
  });
  it.each([413, 429, 500])('maps %i to TransportError with that status', async status => {
    const t = fetchTransport('/api', token(), (async () => json(status, {})) as unknown as typeof fetch);
    await expect(t.pull(0)).rejects.toMatchObject({ status });
  });
  it('maps a network failure to TransportError without status', async () => {
    const t = fetchTransport('/api', token(), (async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch);
    const err = await t.pull(0).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(TransportError);
    expect((err as TransportError).status).toBeUndefined();
  });
  it('rejects a malformed reply as TransportError', async () => {
    const t = fetchTransport('/api', token(), (async () => json(200, { nope: 1 })) as unknown as typeof fetch);
    await expect(t.pull(0)).rejects.toBeInstanceOf(TransportError);
    await expect(t.push([doc])).rejects.toBeInstanceOf(TransportError);
  });
});
