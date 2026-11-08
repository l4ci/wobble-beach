import type { MatchState, Side } from '../sim/types';

/** Phases in which `server` already names the server of the rally being played or about to start. */
const LIVE = new Set<MatchState['phase']>(['menu', 'countdown', 'serve', 'play', 'tourney']);

/**
 * Render-only (#529): `pointFor()` flips `server` to the point winner at once, but the ball must keep the
 * skin of the player who served the finished rally until `resetPositions()` places it for the next serve.
 * Remembers the server seen in the last live phase and holds it through point, set break, over and pause.
 * A held phase seen with no earlier live frame (or at an earlier frame, e.g. a replay seek back) falls back
 * to the current `server`.
 */
export function createBallServerTracker(): (m: Pick<MatchState, 'phase' | 'server' | 'frame'>) => Side {
  let server: Side = 0, liveFrame = -1;
  return m => {
    if (LIVE.has(m.phase)) { server = m.server; liveFrame = m.frame; }
    else if (liveFrame < 0 || m.frame < liveFrame) { server = m.server; liveFrame = -1; }
    return server;
  };
}
