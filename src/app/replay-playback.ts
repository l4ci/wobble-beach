import type { Session } from '../game/state';
import type { ReplayViewerUi } from '../ui/contracts/replay';

/**
 * The replay viewer's playback port. `close` is the one replay close step: the viewer's Back runs it before it returns to
 * the library, and the screen-leave table (#2105) runs it when any other screen replaces the viewer. A public profile opened
 * from a player name keeps the paused replay until the way leads elsewhere than back to the viewer (#2373).
 */
export function createReplayPlayback(session: Pick<Session, 'replayPlayer'>, state: { loading: boolean }): ReplayViewerUi {
  const S = session;
  return {
    get view() { const p = S.replayPlayer; return { tick: p?.tick ?? 0, length: p?.length ?? 0, playing: p?.playing ?? false, loading: state.loading, doc: p?.doc ?? null }; },
    toggle: () => { const p = S.replayPlayer; if (p?.playing) p.pause(); else p?.play(); },
    pause: () => S.replayPlayer?.pause(), seek: tick => S.replayPlayer?.seek(tick), step: n => S.replayPlayer?.step(n),
    close: () => { S.replayPlayer?.dispose(); S.replayPlayer = null; state.loading = false; },
  };
}
