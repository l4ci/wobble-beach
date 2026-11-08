import type { MatchState, Side } from '../sim/types';

/** Phases in which `server` already names the server of the rally being played or about to start. */
const LIVE = new Set<MatchState['phase']>(['menu', 'countdown', 'serve', 'play', 'tourney']);

/**
 * Render-only (#529): `pointFor()` flips `server` to the point winner at once, but the ball must keep the
 * skin of the player who served the finished rally until `resetPositions()` places it for the next serve.
 * Remembers the server seen in the last live phase and holds it through point, set break, over and pause.
 * A held phase seen with no earlier live frame falls back to the current `server`. With `seekable` (replays),
 * a held phase at an earlier frame than the last live one (a seek back) falls back too. Live matches must not
 * be seekable: the online preview and the confirmed match feed one tracker at different frames, and the
 * handover at `ended` must not flip the skin.
 */
export function createBallServerTracker(seekable = false): (m: Pick<MatchState, 'phase' | 'server' | 'frame'>) => Side {
  let server: Side = 0, liveFrame = -1;
  return m => {
    if (LIVE.has(m.phase)) { server = m.server; liveFrame = m.frame; }
    else if (liveFrame < 0 || (seekable && m.frame < liveFrame)) { server = m.server; liveFrame = -1; }
    return server;
  };
}
