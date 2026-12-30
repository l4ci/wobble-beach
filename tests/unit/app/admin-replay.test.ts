import { expect, it, vi } from 'vitest';
import { watchFeedbackReplay } from '../../../src/app/admin-replay';
import { ReplayService } from '../../../src/app/replay-service';
import { ReplayStore } from '../../../src/storage/replay-store';
import { replayFixture } from '../../support/replay-fixture';

const { doc } = replayFixture(300, { mode: 'online' });
function setup(reply: Awaited<ReturnType<Parameters<typeof watchFeedbackReplay>[0]['load']>>) {
  const kv = new Map<string, string>();
  const service = new ReplayService(new ReplayStore({ get: k => kv.get(k) ?? null, set: (k, v) => { kv.set(k, v); }, remove: k => { kv.delete(k); } }));
  const play = vi.fn(), loadTeam = vi.fn(async () => {});
  return { service, play, loadTeam, kv, watch: (wanted = () => true) => watchFeedbackReplay({ load: async () => reply, verify: d => service.verify(d), loadTeam, play }, 'id', wanted) };
}
it('3096 plays the replay of a bug report; it enters no list and cannot be shared', async () => {
  const f = setup({ doc });
  expect(await f.watch()).toBe('playing');
  expect(f.play).toHaveBeenCalledExactlyOnceWith(doc);
  expect(f.service.list()).toEqual([]); expect(f.kv.size).toBe(0);
  await expect(f.service.share(doc.id)).rejects.toThrow('replay unavailable');
});
it('3096 a replay that does not verify is not played', async () => {
  for (const bad of [{ ...doc, finalChecksum: doc.finalChecksum + 1 }, { nothing: 1 }, null]) {
    const f = setup({ doc: bad });
    expect(await f.watch()).toBe('unplayable'); expect(f.play).not.toHaveBeenCalled();
  }
});
it('3096 a replay that is gone, late or no longer wanted is not played', async () => {
  for (const result of ['gone', 'stale', 'failed', 'rate-limited'] as const) expect(await setup(result).watch()).toBe(result);
  const f = setup({ doc });
  expect(await f.watch(() => false)).toBe('stale'); expect(f.play).not.toHaveBeenCalled();
});
it('3096 a match of two against two gets its code first', async () => {
  const f = setup({ doc: { ...doc, rules: { ...doc.rules, team: {} } } });
  await f.watch();
  expect(f.loadTeam).toHaveBeenCalledOnce();
});
