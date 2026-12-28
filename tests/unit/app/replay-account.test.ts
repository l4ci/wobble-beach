import { expect, it, vi } from 'vitest';
import { ReplayService } from '../../../src/app/replay-service';
import { ReplayStore } from '../../../src/storage/replay-store';
import { encodeReplay } from '../../../src/storage/replay-codec';
import { ReplayCloud, ReplayRequestError } from '../../../src/app/replay-cloud';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { memoryAccount, replyOf } from './memory-account';
const identity = { accountId: 'account-a', csrfToken: 'csrf' };
const make = (id: string, createdAt = Number(id)) => encodeReplay({ seed: 1, rules: { mode: '2p', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 }, frames: [] }, {
  id, createdAt, names: ['A', 'B'], skins: [{ id: 'blob', parts: [] }, { id: 'blob', parts: [] }], faces: [{ kind: 'neutral', framesLeft: 0 }, { kind: 'neutral', framesLeft: 0 }], colors: [['a', 'b'], ['c', 'd']], ballStyle: 0, build: 'test', marks: [], finalChecksum: 0, score: [0, 0], sets: [0, 0],
});
function setup() {
  const values = new Map<string, string>();
  const kv = { get: (k: string) => values.get(k) ?? null, set: (k: string, v: string) => { values.set(k, v); }, remove: (k: string) => { values.delete(k); } };
  const store = new ReplayStore(kv), remote = new Map<string, ReturnType<typeof make>>();
  const cloud = { share: vi.fn(async () => 'share'), loadShared: vi.fn(async () => null), connect: vi.fn(), list: vi.fn(async () => [...remote.values()].map(d => ({ id: d.id, createdAt: d.createdAt, summary: {} }))), load: vi.fn(async (id: string) => remote.get(id)!), upload: vi.fn(async (doc: ReturnType<typeof make>) => { remote.set(doc.id, doc); }), remove: vi.fn(async (id: string) => { remote.delete(id); }) };
  let now = 0;
  const service = new ReplayService(store, () => ++now, cloud);
  service.connect?.(identity);
  return { values, kv, store, remote, cloud, service };
}
it('uploads once on match end and clears the durable pending mark', async () => {
  const f = setup(); f.service.onMatchEnd(make('1')); await f.service.refresh?.();
  expect(f.cloud.upload).toHaveBeenCalledTimes(1);
  expect(f.store.pending(identity.accountId)).toEqual([]);
});
it('keeps seven pending bodies across recreation and retries on list open', async () => {
  const f = setup(); f.cloud.upload.mockRejectedValue(new Error('offline'));
  for (let i = 1; i <= 7; i++) { f.service.onMatchEnd(make(String(i))); await f.service.refresh?.(); }
  expect(f.store.list()).toHaveLength(7);
  expect(new ReplayStore(f.kv).pending(identity.accountId)).toHaveLength(7);
  f.cloud.upload.mockImplementation(async d => { f.remote.set(d.id, d); });
  await f.service.refresh();
  expect(f.store.pending(identity.accountId)).toEqual([]);
  expect(f.store.list()).toHaveLength(5);
});
it('shows twenty account entries on another device, local five offline and on logout', async () => {
  const f = setup();
  for (let i = 1; i <= 6; i++) f.store.save(make(String(i)));
  for (let i = 21; i <= 40; i++) f.remote.set(String(i), make(String(i)));
  await f.service.refresh?.();
  expect(f.service.list().map(d => d.id)).toEqual(Array.from({ length: 20 }, (_, i) => String(40 - i)));
  expect(f.service.source()).toBe('account');
  f.cloud.list.mockRejectedValue(new Error('offline')); await f.service.refresh();
  expect(f.service.source()).toBe('local'); expect(f.service.list()).toHaveLength(5);
  f.service.connect(null); expect(f.service.list()).toHaveLength(5);
});
it('removes an account entry remotely, keeps it visible after a failed delete', async () => {
  const f = setup(); f.remote.set('a', make('a', 1)); await f.service.refresh?.();
  f.cloud.remove.mockRejectedValueOnce(new Error('offline'));
  expect(await f.service.remove('a')).toBe(false); expect(f.service.list()).toHaveLength(1);
  expect(await f.service.remove('a')).toBe(true); expect(f.cloud.remove).toHaveBeenCalledWith('a'); expect(f.service.list()).toEqual([]);
});
it('does not upload another account pending entries or publish a late list after logout', async () => {
  const f = setup(); f.cloud.upload.mockRejectedValue(new Error('offline'));
  f.service.onMatchEnd(make('1')); await f.service.refresh?.();
  f.service.connect?.({ accountId: 'other', csrfToken: 'other' }); f.cloud.upload.mockClear(); await f.service.refresh?.();
  expect(f.cloud.upload).not.toHaveBeenCalled();
  let finish!: (rows: {id:string;createdAt:number;summary:Record<string,unknown>}[]) => void;
  f.cloud.list.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const request = f.service.refresh?.();
  await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
  f.service.connect(null); finish([{id:'remote',createdAt:100,summary:{}}]); await request;
  expect(f.service.source()).toBe('local'); expect(f.service.list().map(d => d.id)).toEqual(['1']);
});

it.each(['5xx', 'network'] as const)('retains the finished match after a %s upload failure, retries on open and clears on 200', async failure => {
  const f = setup(); let offline = true;
  const mem = memoryAccount(req => {
    if (req.method === 'PUT') return offline ? replyOf(failure === 'network' ? 0 : 503) : replyOf(200, {});
    return replyOf(200, { replays: [] });
  });
  const puts = () => mem.requests.filter(r => r.method === 'PUT');
  f.service.setCloud(new ReplayCloud({ requests: mem.for, deviceToken: () => 'device' }));
  expect(f.service.onMatchEnd(make('1'))).toBe(true);
  await vi.waitFor(() => expect(mem.requests).toHaveLength(1));
  expect(f.store.pending(identity.accountId)).toEqual(['1']); expect(f.store.load('1')).not.toBeNull();
  expect(mem.requests[0]).toMatchObject({ method: 'PUT', device: 'device' });
  offline = false; await f.service.refresh();
  expect(f.store.pending(identity.accountId)).toEqual([]); expect(f.store.load('1')).not.toBeNull();
  expect(puts()).toHaveLength(2);
});

it('keeps corrupt remote documents listed as unplayable and deletable', async () => {
  const f = setup(); f.remote.set('a', { ...make('a', 1), body: '!' });
  await f.service.refresh();
  expect(f.service.source()).toBe('account'); expect(f.service.list()).toHaveLength(1);
  expect(f.service.verify(f.service.list()[0])).toBe('invalid');
  expect(await f.service.remove('a')).toBe(true); expect(f.service.list()).toEqual([]);
});
it('drops only the row of a body that is gone (404) and keeps the rest of the account list', async () => {
  const f = setup();
  for (const id of ['1', '2', '3']) f.remote.set(id, make(id));
  const gone = new ReplayRequestError(404);
  f.cloud.load.mockImplementation(async (id: string) => { if (id === '2') throw gone; return f.remote.get(id)!; });
  await f.service.refresh();
  expect(f.service.source()).toBe('account');
  expect(f.service.list().map(d => d.id)).toEqual(['3', '1']);
  f.cloud.load.mockImplementation(async (id: string) => { throw new ReplayRequestError(id === '2' ? 404 : 500); });
  f.service.connect(null); f.service.connect(identity);
  await f.service.refresh();
  expect(f.service.source()).toBe('local');
});
it('does not pin a body when no upload can be attempted on this device', async () => {
  const f = setup(); (f.cloud as { canUpload?: () => boolean }).canUpload = () => false;
  expect(f.service.onMatchEnd(make('1'))).toBe(true);
  expect(f.store.pending(identity.accountId)).toEqual([]);
  expect(f.cloud.upload).not.toHaveBeenCalled();
});
it('unpins a body after a permanent 4xx but keeps it for transient errors', async () => {
  const f = setup();
  let status = 500;
  f.cloud.upload.mockImplementation(async () => { throw new ReplayRequestError(status); });
  for (const code of [401, 408, 429, 500, 503]) { status = code; f.service.onMatchEnd(make(String(code))); await f.service.refresh(); }
  expect(f.store.pending(identity.accountId)).toHaveLength(5);
  status = 413; await f.service.refresh();
  expect(f.store.pending(identity.accountId)).toEqual([]);
  expect(f.store.list()).toHaveLength(5);
});
it('downloads each account replay once per sign-in and only new ones on the next list open (#1655)', async () => {
  const f = setup();
  // The server lists newest first (replay-store.ts).
  f.cloud.list.mockImplementation(async () => [...f.remote.values()].sort((a, b) => b.createdAt - a.createdAt).map(d => ({ id: d.id, createdAt: d.createdAt, summary: {} })));
  for (let i = 21; i <= 40; i++) f.remote.set(String(i), make(String(i)));
  await f.service.refresh();
  expect(f.cloud.load).toHaveBeenCalledTimes(20);
  f.remote.set('41', make('41'));
  await f.service.refresh(); await f.service.refresh();
  expect(f.cloud.list).toHaveBeenCalledTimes(3);
  expect(f.cloud.load).toHaveBeenCalledTimes(21);
  expect(f.service.list()[0]?.id).toBe('41');
  f.service.connect(null); f.service.connect(identity); await f.service.refresh();
  expect(f.cloud.load).toHaveBeenCalledTimes(41);
});

/** A replay of two against two (#3000); the server knows matches of two players only. */
const team = (id: string) => encodeReplay({ seed: 1, rules: { mode: '2p', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1, moves: 1, team: { v: 1, bots: [false, true, false, true] } }, frames: [] }, { ...make(id) });
it('keeps a team replay on the device: saved and listed, never uploaded or shared (#3000)', async () => {
  const f = setup();
  f.service.onMatchEnd(team('1')); f.service.onMatchEnd(make('2')); await f.service.refresh();
  expect(f.cloud.upload.mock.calls.map(([d]) => (d as { id: string }).id)).toEqual(['2']);
  expect(f.store.pending(identity.accountId)).toEqual([]);
  expect(f.service.list().map(d => d.id)).toContain('1');
  await expect(f.service.share('1')).rejects.toThrow();
  expect(f.cloud.share).not.toHaveBeenCalled();
  expect(await f.service.remove('1')).toBe(true);
  expect(f.service.list().map(d => d.id)).not.toContain('1');
});
