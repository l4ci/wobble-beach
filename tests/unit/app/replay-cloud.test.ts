import { describe, expect, it, vi } from 'vitest';
import { ReplayCloud, ReplayRequestError, attachReplayCloud } from '../../../src/app/replay-cloud';
import { memoryAccount, replyOf, type SentRequest } from './memory-account';
const ACCOUNT = { session: 'required', device: 'required' };
it('sends the account scope with the default auth, accepts 200/204 writes and loads the exact document', async () => {
  const doc = { id: 'a/b' };
  const mem = memoryAccount((req: SentRequest) => req.method === 'GET' ? replyOf(200, req.path.endsWith('/a%2Fb') ? doc : { replays: [] }) : replyOf(204, null));
  const cloud = new ReplayCloud({ requests: mem.for, deviceToken: () => 'device' });
  cloud.connect({ accountId: 'a', csrfToken: 'csrf' });
  await cloud.upload(doc as never); await cloud.list(); expect(await cloud.load('a/b')).toEqual(doc); await cloud.remove('a/b');
  expect(mem.requests.map(r => [r.method, r.path])).toEqual([['PUT', '/account/replays/a%2Fb'], ['GET', '/account/replays'], ['GET', '/account/replays/a%2Fb'], ['DELETE', '/account/replays/a%2Fb']]);
  expect(mem.requests[0].body).toEqual(doc);
  expect(mem.requests.map(r => [r.auth, r.device])).toEqual(Array(4).fill([ACCOUNT, 'device']));
});

it('sends nothing for an account scope without a signed-in account', async () => {
  const mem = memoryAccount(() => replyOf(200, { replays: [] }));
  const cloud = new ReplayCloud({ requests: mem.for, deviceToken: () => 'device' });
  await expect(cloud.list()).rejects.toThrow('no account device');
  expect(mem.requests).toHaveLength(0);
});

it.each([false, true])('shares one body with the device and publicly reads without device or credentials (signed in: %s)', async signedIn => {
  const mem = memoryAccount(req => req.method === 'POST' ? replyOf(200, { shareId: 'public-token' }) : replyOf(200, { id: 'doc' }));
  const cloud = new ReplayCloud({ requests: mem.for, deviceToken: () => 'device' });
  expect(await cloud.share({ id: 'doc' } as never)).toBe('public-token');
  expect(mem.requests[0]).toMatchObject({ method: 'POST', path: '/replays/share', body: { id: 'doc' }, auth: { session: 'if-held', device: 'required' }, device: 'device' });
  const deviceToken = vi.fn(() => null);
  const reader = new ReplayCloud({ requests: mem.for, deviceToken });
  reader.connect(signedIn ? { accountId: 'account', csrfToken: 'csrf' } : null);
  expect(await reader.loadShared('a/b')).toEqual({ id: 'doc' });
  expect(mem.requests[1]).toMatchObject({ method: 'GET', path: '/replays/a%2Fb', auth: 'public', device: null });
  expect(mem.requests).toHaveLength(2);
  expect(deviceToken).not.toHaveBeenCalled();
});

it.each([413, 429])('preserves share HTTP %s for the matching toast', async status => {
  const mem = memoryAccount(() => replyOf(status));
  const cloud = new ReplayCloud({ requests: mem.for, deviceToken: () => 'device' });
  const error = await cloud.share({ id: 'doc' } as never).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(ReplayRequestError); expect(error).toMatchObject({ status });
  expect(mem.requests).toHaveLength(1);
});

it('rejects a reply of status 0 with a plain error that carries no status', async () => {
  const mem = memoryAccount(() => replyOf(0));
  const cloud = new ReplayCloud({ requests: mem.for, deviceToken: () => 'device' });
  const error = await cloud.share({ id: 'doc' } as never).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(Error); expect(error).not.toBeInstanceOf(ReplayRequestError);
});

it('shares with the session when signed in, as `if-held`', async () => {
  const mem = memoryAccount(() => replyOf(200, { shareId: 'token' }));
  const cloud = new ReplayCloud({ requests: mem.for, deviceToken: () => 'device' });
  cloud.connect({ accountId: 'account', csrfToken: 'csrf' });
  await cloud.share({ id: 'doc' } as never);
  expect(mem.requests[0]).toMatchObject({ auth: { session: 'if-held', device: 'required' }, device: 'device' });
});

describe('attachReplayCloud', () => {
  it('attaches no cloud without an account API', () => {
    const setCloud = vi.fn();
    expect(attachReplayCloud({ setCloud }, { requests: null, deviceToken: () => null })).toBeNull();
    expect(setCloud).not.toHaveBeenCalled();
  });
  it('attaches a cloud when the account API is known', () => {
    const setCloud = vi.fn();
    const cloud = attachReplayCloud({ setCloud }, { requests: memoryAccount(() => replyOf(0)).for, deviceToken: () => null });
    expect(cloud).toBeInstanceOf(ReplayCloud);
    expect(setCloud).toHaveBeenCalledWith(cloud);
  });
});
