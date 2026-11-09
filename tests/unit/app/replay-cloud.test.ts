import { describe, expect, it, vi } from 'vitest';
import { ReplayCloud, attachReplayCloud } from '../../../src/app/replay-cloud';
it('uses cookie, device and CSRF, accepts 200/204 writes and loads the exact document', async () => {
  const doc = { id: 'a/b' };
  const fetch = vi.fn(async (_url: string, init?: RequestInit) => new Response(init?.method === 'GET' ? JSON.stringify(_url.endsWith('/a%2Fb') ? doc : { replays: [] }) : null, { status: init?.method === 'GET' ? 200 : 204 }));
  const cloud = new ReplayCloud({ origin: '/api', fetch: fetch as typeof globalThis.fetch, deviceToken: () => 'device' });
  cloud.connect({ accountId: 'a', csrfToken: 'csrf' });
  await cloud.upload(doc as never); await cloud.list(); expect(await cloud.load('a/b')).toEqual(doc); await cloud.remove('a/b');
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(['/api/account/replays/a%2Fb', '/api/account/replays', '/api/account/replays/a%2Fb', '/api/account/replays/a%2Fb']);
  expect(fetch.mock.calls[0][1]).toMatchObject({ credentials: 'same-origin', cache: 'no-store', method: 'PUT', body: JSON.stringify(doc), headers: { Authorization: 'Bearer device', 'X-CSRF-Token': 'csrf' } });
  expect(fetch.mock.calls[3][1]?.headers).toMatchObject({ 'X-CSRF-Token': 'csrf' });
});

it.each([false, true])('shares one body and publicly reads without device or credentials (signed in: %s)', async signedIn => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(new Response('{"shareId":"public-token"}')).mockResolvedValueOnce(new Response('{"id":"doc"}'));
  const cloud = new ReplayCloud({ origin: '/api', fetch, deviceToken: () => 'device' });
  expect(await cloud.share({ id: 'doc' } as never)).toBe('public-token');
  expect(fetch.mock.calls[0]).toMatchObject(['/api/replays/share', { method: 'POST', body: '{"id":"doc"}', headers: { Authorization: 'Bearer device' } }]);
  const deviceToken = vi.fn(() => null);
  const reader = new ReplayCloud({ origin: '/api', fetch, deviceToken });
  reader.connect(signedIn ? { accountId: 'account', csrfToken: 'csrf' } : null);
  expect(await reader.loadShared('a/b')).toEqual({ id: 'doc' });
  expect(fetch.mock.calls[1]).toMatchObject(['/api/replays/a%2Fb', { method: 'GET', credentials: 'omit' }]);
  expect(fetch.mock.calls[1][1]?.headers).not.toHaveProperty('Authorization');
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(deviceToken).not.toHaveBeenCalled();
});

it.each([413, 429])('preserves share HTTP %s for the matching toast', async status => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response(null, { status }));
  const cloud = new ReplayCloud({ origin: '/api', fetch, deviceToken: () => 'device' });
  await expect(cloud.share({ id: 'doc' } as never)).rejects.toMatchObject({ status });
  expect(fetch).toHaveBeenCalledOnce();
});

it('includes CSRF on a share with an active account session', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response('{"shareId":"token"}'));
  const cloud = new ReplayCloud({ origin: '/api', fetch, deviceToken: () => 'device' });
  cloud.connect({ accountId: 'account', csrfToken: 'csrf' });
  await cloud.share({ id: 'doc' } as never);
  expect(fetch.mock.calls[0][1]).toMatchObject({ credentials: 'same-origin', headers: { 'X-CSRF-Token': 'csrf' } });
});

describe('attachReplayCloud', () => {
  it('attaches no cloud without an origin', () => {
    const setCloud = vi.fn();
    expect(attachReplayCloud({ setCloud }, { origin: null, fetch: vi.fn(), deviceToken: () => null })).toBeNull();
    expect(setCloud).not.toHaveBeenCalled();
  });
  it('attaches a cloud when the origin is known', () => {
    const setCloud = vi.fn();
    const cloud = attachReplayCloud({ setCloud }, { origin: '/api', fetch: vi.fn(), deviceToken: () => null });
    expect(cloud).toBeInstanceOf(ReplayCloud);
    expect(setCloud).toHaveBeenCalledWith(cloud);
  });
});
