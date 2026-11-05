import { expect, it, vi } from 'vitest';
import { ReplayCloud } from '../../../src/app/replay-cloud';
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
