import { describe, expect, it, vi } from 'vitest';
import { createFxState } from '../../../src/fx/state';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import { joinRoomLink, showAfterReplayLink } from '../../../src/app/navigation/wire';

/** The way in each navigation site passes to the status board's open entry (#1666). */
describe('online status open sites in navigation', () => {
  it('a room link opens the board as a lobby search, then joins through the link', () => {
    const calls: string[] = [];
    const dest = { offeredRoom: 'ABCD' as string | null };
    joinRoomLink({ dest, onlineStatus: { open: how => calls.push(`open:${how}`) }, join: (code, viaLink) => calls.push(`join:${code}:${viaLink}`) }, 'ABCD');
    expect(calls).toEqual(['open:lobby', 'join:ABCD:true']);
    expect(dest.offeredRoom).toBeNull();
  });

  function replayLink(phase: string, leaves = false) {
    const app = createAppState({ createFxState, rng: seededRng(1) });
    (app.session.online.conn as { phase: string }).phase = phase;
    const open = vi.fn(), openMenu = vi.fn(), showContainer = vi.fn();
    showAfterReplayLink({ session: app.session, leaves, menu: { openMenu, showContainer }, onlineStatus: { open } });
    return { open, openMenu, showContainer };
  }
  it('a shared-replay link hands back to a search in progress as `resume`: the search keeps its origin', () => {
    const r = replayLink('waiting');
    expect(r.showContainer).toHaveBeenCalledOnce();
    expect(r.open).toHaveBeenCalledExactlyOnceWith('resume');
    expect(r.openMenu).not.toHaveBeenCalled();
  });
  it('without a search it opens the start menu; before a live departure the pause menu', () => {
    expect(replayLink('idle').openMenu).toHaveBeenCalledExactlyOnceWith('start');
    const leaving = replayLink('waiting', true);
    expect(leaving.openMenu).toHaveBeenCalledExactlyOnceWith('pause');
    expect(leaving.open).not.toHaveBeenCalled();
  });
});
