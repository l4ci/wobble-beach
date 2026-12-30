import { afterEach, expect, it, vi } from 'vitest';
import { bindReplayOpener } from '../../../src/app/replay-playback';
import { ReplayPlayer } from '../../../src/game/replay-player';
import type { ReplayDoc } from '../../../src/storage/replay-codec';
import { replayFixture } from '../../support/replay-fixture';

afterEach(() => { vi.restoreAllMocks(); });

function setup() {
  let open: (doc: ReplayDoc) => void = () => {};
  const session: { replayPlayer: ReplayPlayer | null } = { replayPlayer: null }, state = { loading: false };
  const view = { show: vi.fn(), render: vi.fn(), started: vi.fn(), failed: vi.fn() };
  const openShared = bindReplayOpener({ service: { setOpener: f => { open = f; } }, whenMounted: run => { run(); }, yieldFrame: async () => {}, session, state, ...view });
  return { openShared, openOwn: (doc: ReplayDoc) => { open(doc); }, session, state, view };
}
const { doc } = replayFixture(300, { mode: 'online' });

it('a shared link loads the replay as shared, the replay list as the own one (#2887)', async () => {
  const load = vi.spyOn(ReplayPlayer.prototype, 'load'), f = setup();
  f.openShared(doc); expect(load).toHaveBeenLastCalledWith(doc, true);
  f.openOwn(doc); expect(load).toHaveBeenLastCalledWith(doc, false);
  await vi.waitFor(() => { expect(f.view.started).toHaveBeenCalledOnce(); });   // the second replay took the place of the first
  expect(f.session.replayPlayer!.playing).toBe(true); expect(f.state.loading).toBe(false);
});
it('a replay that does not load leaves the viewer', async () => {
  vi.spyOn(ReplayPlayer.prototype, 'load').mockRejectedValue(new Error('broken'));
  const f = setup(); f.openShared(doc);
  await vi.waitFor(() => { expect(f.view.failed).toHaveBeenCalledOnce(); });
  expect(f.session.replayPlayer).toBeNull(); expect(f.view.started).not.toHaveBeenCalled();
});
it('3096 a replay from the admin screen knows its way back, the next one does not', async () => {
  const f = setup(), back = vi.fn(), state: { loading: boolean; back?: () => void } = f.state;
  f.openShared(doc, back); expect(state.back).toBe(back);
  f.openOwn(doc); expect(state.back).toBeUndefined();
  vi.spyOn(ReplayPlayer.prototype, 'load').mockRejectedValue(new Error('broken'));
  f.openShared(doc, back);
  await vi.waitFor(() => { expect(f.view.failed).toHaveBeenCalledExactlyOnceWith(true, back); });
  expect(state.back).toBeUndefined();
});
const loadedDoc = async (patch: Partial<ReplayDoc>, own = false): Promise<ReplayDoc> => {
  const f = setup();
  if (own) f.openOwn({ ...doc, ...patch }); else f.openShared({ ...doc, ...patch });
  await vi.waitFor(() => { expect(f.view.started).toHaveBeenCalledOnce(); });
  return f.session.replayPlayer!.doc!;
};
it('3152 names of a shared replay follow the name rule of the game', async () => {
  expect((await loadedDoc({ names: ['  Sunny\u202e  ', 'x'.repeat(200)] })).names).toEqual(['Sunny', 'x'.repeat(18)]);
  expect((await loadedDoc({ names: ['\u0007', 'Ocean'] })).names).toEqual(['Player', 'Ocean']);
});
it('3152 both names of a team keep their place in a shared replay', () => {
  const load = vi.spyOn(ReplayPlayer.prototype, 'load').mockResolvedValue(), long = 'y'.repeat(30);
  setup().openShared({ ...doc, rules: { ...doc.rules, team: { v: 1, bots: [false, false, false, false] } }, names: ['BeachVolleyPlayerX + BeachVolleyPlayerY', `${long} + Bo`] });
  expect(load.mock.lastCall![0].names).toEqual(['BeachVolleyPlayerX + BeachVolleyPlayerY', `${'y'.repeat(18)} + Bo`]);
});
it('3152 the viewer gets no profile ids with a shared replay, the own one keeps them', async () => {
  const publicIds: ReplayDoc['publicIds'] = ['AbCdEfGhIjKlMnOpQrSt-_', null];
  expect(await loadedDoc({ publicIds })).not.toHaveProperty('publicIds');
  expect((await loadedDoc({ publicIds }, true)).publicIds).toEqual(publicIds);
});
it('3152 a shared replay that does not end as recorded is refused before it plays', async () => {
  const f = setup(); f.openShared({ ...doc, finalChecksum: (doc.finalChecksum ^ 1) >>> 0 });
  expect(f.state.loading).toBe(true);
  await vi.waitFor(() => { expect(f.view.failed).toHaveBeenCalledExactlyOnceWith(true, undefined); });
  expect(f.view.started).not.toHaveBeenCalled(); expect(f.session.replayPlayer).toBeNull();
});
