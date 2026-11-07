import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchIceServers } from '../../../src/app/ice-config';
import { ICE_SERVERS } from '../../../src/config/net';

const turn = { urls: ['turn:relay.example:3478?transport=udp', 'turn:relay.example:3478?transport=tcp'], username: '7200:random', credential: 'derived' };
const response = (body: unknown) => new Response(JSON.stringify(body));
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('fetchIceServers', () => {
  it('uses the API response without caching or sending account credentials', async () => {
    const fetch = vi.fn().mockResolvedValue(response({ iceServers: [...ICE_SERVERS, turn], ttlSeconds: 7200 }));
    expect(await fetchIceServers({ fetch, origin: '/api' }, ICE_SERVERS)).toEqual([...ICE_SERVERS, turn]);
    expect(fetch).toHaveBeenCalledWith('/api/ice', expect.objectContaining({ cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' }));
  });
  it.each([500, 429])('uses the identical fallback on HTTP %s', async status => {
    expect(await fetchIceServers({ fetch: vi.fn().mockResolvedValue(new Response('', { status })), origin: '/api' }, ICE_SERVERS)).toBe(ICE_SERVERS);
  });
  it('treats the per-IP 429 as a quiet fallback: no body read, no error or warning logged', async () => {
    const text = vi.fn(() => { throw new Error('body must not be read'); });
    const logs = [vi.spyOn(console, 'error'), vi.spyOn(console, 'warn')];
    try {
      const result = await fetchIceServers({ fetch: vi.fn().mockResolvedValue({ ok: false, status: 429, text }), origin: '/api' }, ICE_SERVERS);
      expect(result).toBe(ICE_SERVERS);
      expect(text).not.toHaveBeenCalled();
      for (const log of logs) expect(log).not.toHaveBeenCalled();
    } finally { logs.forEach(log => log.mockRestore()); }
  });
  it.each([
    { iceServers: 'x' }, { iceServers: [] }, { iceServers: [{ urls: 'https://untrusted.example' }] },
    { iceServers: [{ urls: 'turn:relay.example', username: 'missing-credential' }] },
    { iceServers: [{ urls: ['stun:example', 'turn:example'], username: 'user', credential: 'pwd' }] },
    { iceServers: [{ urls: 'stun:example', credential: 'unneeded-secret' }] },
    { iceServers: [{ urls: [] }] },
  ])('rejects invalid configuration %j', async body => {
    expect(await fetchIceServers({ fetch: vi.fn().mockResolvedValue(response(body)), origin: '/api' }, ICE_SERVERS)).toBe(ICE_SERVERS);
  });
  it('bounds the whole fetch/body read to 2000 ms, even if abort is ignored', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(() => new Promise<Response>(() => {}));
    const pending = fetchIceServers({ fetch, origin: '/api' }, ICE_SERVERS);
    let done = false; void pending.then(() => { done = true; });
    await vi.advanceTimersByTimeAsync(1999); expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1); expect(await pending).toBe(ICE_SERVERS);
    expect(fetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  });
  it('falls back if the response body hangs or exceeds 1 KiB', async () => {
    const slow = fetchIceServers({ fetch: vi.fn().mockResolvedValue({ ok: true, text: () => new Promise(() => {}) }), origin: '/api' }, ICE_SERVERS);
    await vi.advanceTimersByTimeAsync(2000); expect(await slow).toBe(ICE_SERVERS);
    expect(await fetchIceServers({ fetch: vi.fn().mockResolvedValue(new Response('x'.repeat(1025))), origin: '/api' }, ICE_SERVERS)).toBe(ICE_SERVERS);
  });
  it('falls back on fetch and JSON exceptions', async () => {
    for (const fetch of [vi.fn().mockRejectedValue(new Error('offline')), vi.fn().mockResolvedValue(new Response('{'))]) {
      expect(await fetchIceServers({ fetch, origin: '/api' }, ICE_SERVERS)).toBe(ICE_SERVERS);
    }
  });
});
