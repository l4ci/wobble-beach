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
  await vi.waitFor(() => { expect(f.view.failed).toHaveBeenCalledExactlyOnceWith(back); });
  expect(state.back).toBeUndefined();
});
