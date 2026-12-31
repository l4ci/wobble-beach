import { expect, it, vi } from 'vitest';
import { ReplayService } from '../../../src/app/replay-service';
import { ReplayCloud } from '../../../src/app/replay-cloud';
import { ReplayStore } from '../../../src/storage/replay-store';
import { encodeReplay } from '../../../src/storage/replay-codec';
import { checksumMatch } from '../../../src/sim/checksum';
import { replayMatch } from '../../../src/sim/replay';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { memoryAccount, replyOf, type SentRequest } from './memory-account';
const log = { seed: 1, rules: { mode: '2p' as const, custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 as const }, frames: [] };
const doc = encodeReplay(log, { id: 'local', createdAt: 1, names: ['A', 'B'], skins: [{ id: 'blob', parts: [] }, { id: 'blob', parts: [] }], faces: [{ kind: 'neutral', framesLeft: 0 }, { kind: 'neutral', framesLeft: 0 }], colors: [['a', 'b'], ['c', 'd']], ballStyle: 0, build: 'test', marks: [], finalChecksum: checksumMatch(replayMatch(log)), score: [0, 0], sets: [0, 0] });
function setup(body: unknown = doc, status = 200) {
  const values = new Map<string, string>();
  const store = new ReplayStore({ get: k => values.get(k) ?? null, set: (k, v) => { values.set(k, v); }, remove: k => { values.delete(k); } });
  let failure: Error | null = null;
  const mem = memoryAccount(async (req: SentRequest) => { if (failure) throw failure; return replyOf(status, req.method === 'POST' ? { shareId: 'secret' } : body); });
  const service = new ReplayService(store, () => 1, new ReplayCloud({ requests: mem.for, deviceToken: () => 'device' }));
  return { service, requests: mem.requests, store, fail: (e: Error) => { failure = e; } };
}
it('shares the selected local body once and returns the canonical public link', async () => {
  const f = setup(); f.store.save(doc);
  const link = await f.service.share(doc.id);
  expect(f.requests.filter(r => r.method === 'POST')).toHaveLength(1);
  expect(link).toBe('https://wobble-beach.gg/#replay=secret');
  expect(f.requests[0].body).toEqual(doc);
});
it('opens a verified public replay without login or saving it to the device', async () => {
  const f = setup();
  expect(await f.service.openShared('secret')).toEqual(doc);
  expect(f.store.list()).toEqual([]);
});
it('a shared replay keeps its own side for the end sound; only the callouts ignore it (#2887)', async () => {
  const f = setup({ ...doc, ownSide: 1 });
  expect(await f.service.openShared('secret')).toEqual({ ...doc, ownSide: 1 });
});
it('2976 opens no match of a Bonus Run, not even a sound one', async () => {
  const runLog = { ...log, rules: { ...log.rules, mode: 'bot' as const, run: { v: 1 as const, step: 1, picks: [] } } };
  const { v: _v, finalChecksum: _c, ...meta } = doc as unknown as Record<string, unknown>;
  const run = encodeReplay(runLog, { ...meta, finalChecksum: checksumMatch(replayMatch(runLog)) } as never);
  const f = setup(run);
  expect(await f.service.openShared('secret')).toBe('gone');
  expect(f.service.verify(run)).toBe('invalid');
});
it('3152 leaves the check of the final state to the viewer, which plays the match once', async () => {
  const f = setup({ ...doc, finalChecksum: (doc.finalChecksum ^ 1) >>> 0 }), verify = vi.spyOn(f.service, 'verify');
  expect(await f.service.openShared('secret')).not.toBe('gone');
  expect(verify).not.toHaveBeenCalled();
});
it.each(['unknown', 'speed', 'invalid'] as const)('returns gone for %s shares', async kind => {
  const f = setup(kind === 'speed' ? { ...doc, rules: { ...doc.rules, custom: { ...doc.rules.custom, on: true, speed: 9 } } } : kind === 'invalid' ? {} : null, kind === 'unknown' ? 404 : 200);
  expect(await f.service.openShared('secret')).toBe('gone');
});

it('keeps a network failure distinct from an expired share', async () => {
  const f = setup(); f.fail(new Error('offline'));
  await expect(f.service.openShared('secret')).rejects.toThrow('offline');
});
