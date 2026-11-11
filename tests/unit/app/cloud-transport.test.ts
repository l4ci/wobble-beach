import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTokenSource, fetchTransport } from '../../../src/app/cloud-transport';
import { TransportError } from '../../../src/storage/syncing-repository';
import type { KeyValueStore } from '../../../src/storage/kv-repository';
import type { SyncDoc } from '../../../packages/shared/src/protocol';

function memKv(init: Record<string, string> = {}): KeyValueStore & { data: Map<string, string> } {
  const data = new Map(Object.entries(init));
  return { data, get: k => data.get(k) ?? null, set: (k, v) => { data.set(k, v); }, remove: k => { data.delete(k); } };
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
afterEach(() => vi.useRealTimers());
const doc: SyncDoc = { key: 'streak:2', body: { cur: 1, best: 3 }, updatedAt: 5 };

describe('createTokenSource', () => {
  it('223 guest backup remains independent of an account session cookie', async () => {
    const calls: RequestInit[] = [];
    const f = (async (url: string, init: RequestInit) => {
      calls.push(init);
      return url.endsWith('/devices') ? json(201, { deviceId: 'd', secret: 'guest' }) : json(200, { accepted: ['streak:2'], rejected: [] });
    }) as unknown as typeof fetch;
    const token = createTokenSource('/api', memKv(), f);
    await fetchTransport('/api', token, f).push([doc]);
    expect(calls).toHaveLength(2);
    expect(calls.map(c => c.credentials)).toEqual(['omit', 'omit']);
  });
  it('requests a device once, stores the secret and reuses it', async () => {
    const kv = memKv();
    const f = vi.fn(async () => json(201, { deviceId: 'd1', secret: 's3cret' }));
    const src = createTokenSource('/api', kv, f as unknown as typeof fetch);
    expect(await src.get()).toBe('s3cret');
    expect(await src.get()).toBe('s3cret');
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0]).toEqual(['/api/devices', expect.objectContaining({ method: 'POST' })]);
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
  it('keeps the secret for the session when it cannot be stored: no second device', async () => {
    const kv = memKv(); kv.set = () => { throw new Error('quota'); };
    const f = vi.fn(async () => json(201, { deviceId: 'd1', secret: 'once' }));
    const src = createTokenSource('/api', kv, f as unknown as typeof fetch);
    expect(await src.get()).toBe('once');
    expect(await src.get()).toBe('once');
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('after drop this session never registers another device', async () => {
    const f = vi.fn(async () => json(201, { deviceId: 'd2', secret: 'new' }));
    const src = createTokenSource('/api', memKv({ 'bv.sync.token': 'old' }), f as unknown as typeof fetch);
    expect(await src.get()).toBe('old');
    src.drop();
    await expect(src.get()).rejects.toMatchObject({ status: 401 });
    expect(f).not.toHaveBeenCalled();
  });
  it('drop holds even when the stored secret cannot be removed', async () => {
    const kv = memKv({ 'bv.sync.token': 'old' }); kv.remove = () => { throw new Error('denied'); };
    const src = createTokenSource('/api', kv, vi.fn() as unknown as typeof fetch);
    src.drop();
    await expect(src.get()).rejects.toMatchObject({ status: 401 });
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
  const token = (drop = vi.fn()) => ({ get: async () => 'tok', drop, forget: () => false, confirm: () => {} });
  it('push passes the server\'s invalid keys on and reads a missing list as none', async () => {
    const reply = (body: unknown) => fetchTransport('/api', token(), vi.fn(async () => json(200, body)) as unknown as typeof fetch).push([doc]);
    expect(await reply({ accepted: [], rejected: [], invalid: ['stats:p'] })).toEqual({ accepted: [], rejected: [], invalid: ['stats:p'] });
    expect(await reply({ accepted: ['streak:2'], rejected: [] })).toEqual({ accepted: ['streak:2'], rejected: [], invalid: [] });
    await expect(reply({ accepted: [], rejected: [], invalid: 'x' })).rejects.toThrow('bad reply');
  });
  it('push posts the docs with the bearer secret and returns accepted and rejected', async () => {
    const f = vi.fn(async () => json(200, { accepted: ['streak:2'], rejected: [], invalid: [] }));
    const res = await fetchTransport('/api', token(), f as unknown as typeof fetch).push([doc]);
    expect(res).toEqual({ accepted: ['streak:2'], rejected: [], invalid: [] });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/v3/sync');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer tok');
    expect(JSON.parse(init.body as string)).toEqual({ docs: [doc] });
  });
  it('pull sends the cursor and returns docs and cursor', async () => {
    const f = vi.fn(async () => json(200, { docs: [doc], cursor: 7 }));
    const res = await fetchTransport('/api', token(), f as unknown as typeof fetch).pull(3);
    expect(res).toEqual({ docs: [doc], cursor: 7 });
    expect((f.mock.calls[0] as unknown as [string])[0]).toBe('/api/v3/sync?since=3');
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
  it.each([undefined, 20])('keeps late device secrets out of storage after timeout %s', async timeoutMs => {
    vi.useFakeTimers();
    const kv = memKv();
    let resolve!: (response: Response) => void;
    const f = vi.fn<typeof fetch>(() => new Promise(done => { resolve = done; }));
    const source = createTokenSource('/api', kv, f, timeoutMs);
    const pending = source.get().catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync((timeoutMs ?? 15_000) - 1);
    expect(f.mock.calls[0][1]?.signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await pending).toBeInstanceOf(TransportError);
    expect(await pending).toMatchObject({ message: 'timeout', status: undefined });
    resolve(json(201, { secret: 'late-secret' }));
    await vi.advanceTimersByTimeAsync(0);
    expect(kv.get('bv.sync.token')).toBeNull();
    f.mockResolvedValueOnce(json(201, { secret: 'fresh-secret' }));
    expect(await source.get()).toBe('fresh-secret');
  });
  it('maps a JSON body failure to bad reply with the HTTP status', async () => {
    const t = fetchTransport('/api', token(), vi.fn<typeof fetch>().mockResolvedValue(new Response('bad JSON', { status: 200 })));
    await expect(t.pull(0)).rejects.toMatchObject({ message: 'bad reply', status: 200 });
  });
  it('rejects a malformed reply as TransportError', async () => {
    const t = fetchTransport('/api', token(), (async () => json(200, { nope: 1 })) as unknown as typeof fetch);
    await expect(t.pull(0)).rejects.toBeInstanceOf(TransportError);
    await expect(t.push([doc])).rejects.toBeInstanceOf(TransportError);
  });
});

describe('an unknown device (401 with the unknown-device code)', () => {
  const unknown = () => json(401, { error: 'unknown-device' });
  it('forgets the secret once, so the next request registers a new device, and a second 401 before any success is final', async () => {
    const kv = memKv({ 'bv.sync.token': 'old' });
    const f = vi.fn<typeof fetch>(async url => String(url).endsWith('/devices') ? json(201, { deviceId: 'd', secret: 'new' }) : unknown());
    const src = createTokenSource('/api', kv, f); const t = fetchTransport('/api', src, f);
    await expect(t.pull(0)).rejects.toMatchObject({ status: 401, code: 'unknown-device' });
    expect(kv.get('bv.sync.token')).toBeNull();
    await expect(t.pull(0)).rejects.toMatchObject({ status: 401, code: undefined }); // registers 'new', server still answers 401
    expect(f.mock.calls.filter(([u]) => String(u).endsWith('/devices'))).toHaveLength(1);
    expect(kv.get('bv.sync.token')).toBeNull();
    await expect(t.pull(0)).rejects.toMatchObject({ status: 401 }); // revoked for the session: no second registration
    expect(f.mock.calls.filter(([u]) => String(u).endsWith('/devices'))).toHaveLength(1);
  });
  it('allows another new device after a request succeeded on the first one', async () => {
    const kv = memKv({ 'bv.sync.token': 'old' }); let known = false;
    const f = vi.fn<typeof fetch>(async url => String(url).endsWith('/devices') ? (known = true, json(201, { deviceId: 'd', secret: 'new' })) : known ? json(200, { docs: [], cursor: 0 }) : unknown());
    const src = createTokenSource('/api', kv, f); const t = fetchTransport('/api', src, f);
    await expect(t.pull(0)).rejects.toMatchObject({ code: 'unknown-device' });
    await t.pull(0);
    known = false;
    await expect(t.pull(0)).rejects.toMatchObject({ code: 'unknown-device' });
  });
  it('treats a plain 401 from an older server as before: secret dropped for the session, no code', async () => {
    const kv = memKv({ 'bv.sync.token': 'old' });
    const f = vi.fn<typeof fetch>(async url => String(url).endsWith('/devices') ? json(201, { secret: 'new' }) : json(401, { error: 'unauthorized' }));
    const t = fetchTransport('/api', createTokenSource('/api', kv, f), f);
    await expect(t.pull(0)).rejects.toMatchObject({ status: 401, code: undefined });
    await expect(t.pull(0)).rejects.toMatchObject({ status: 401 });
    expect(f.mock.calls.filter(([u]) => String(u).endsWith('/devices'))).toHaveLength(0);
  });
});

