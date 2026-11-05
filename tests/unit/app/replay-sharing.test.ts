import { expect, it, vi } from 'vitest';
import { ReplayService } from '../../../src/app/replay-service';
import { ReplayCloud } from '../../../src/app/replay-cloud';
import { ReplayStore } from '../../../src/storage/replay-store';
import { encodeReplay } from '../../../src/storage/replay-codec';
import { checksumMatch } from '../../../src/sim/checksum';
import { replayMatch } from '../../../src/sim/replay';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
const log = { seed: 1, rules: { mode: '2p' as const, custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 as const }, frames: [] };
const doc = encodeReplay(log, { id: 'local', createdAt: 1, names: ['A', 'B'], skins: [{ id: 'blob', parts: [] }, { id: 'blob', parts: [] }], faces: [{ kind: 'neutral', framesLeft: 0 }, { kind: 'neutral', framesLeft: 0 }], colors: [['a', 'b'], ['c', 'd']], ballStyle: 0, build: 'test', marks: [], finalChecksum: checksumMatch(replayMatch(log)), score: [0, 0], sets: [0, 0] });
function setup(body: unknown = doc, status = 200) {
  const values = new Map<string, string>();
  const store = new ReplayStore({ get: k => values.get(k) ?? null, set: (k, v) => { values.set(k, v); }, remove: k => { values.delete(k); } });
  const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async (_url, init) => new Response(JSON.stringify(init?.method === 'POST' ? { shareId: 'secret' } : body), { status }));
  const service = new ReplayService(store, () => 1, new ReplayCloud({ origin: '/api', fetch, deviceToken: () => 'device' }));
  return { service, fetch, store };
}
it('shares the selected local body once and returns the canonical public link', async () => {
  const f = setup(); f.store.save(doc);
  const link = await f.service.share(doc.id);
  expect(f.fetch.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1);
  expect(link).toBe('https://wobble-beach.gg/#replay=secret');
  expect(JSON.parse(f.fetch.mock.calls[0][1]!.body as string)).toEqual(doc);
});
it('opens a verified public replay without login or saving it to the device', async () => {
  const f = setup();
  expect(await f.service.openShared('secret')).toEqual(doc);
  expect(f.store.list()).toEqual([]);
});
it.each(['unknown', 'checksum', 'invalid'] as const)('returns gone for %s shares', async kind => {
  const f = setup(kind === 'checksum' ? { ...doc, finalChecksum: doc.finalChecksum ^ 1 } : kind === 'invalid' ? {} : null, kind === 'unknown' ? 404 : 200);
  expect(await f.service.openShared('secret')).toBe('gone');
});

it('keeps a network failure distinct from an expired share', async () => {
  const f = setup(); f.fetch.mockRejectedValueOnce(new Error('offline'));
  await expect(f.service.openShared('secret')).rejects.toThrow('offline');
});
