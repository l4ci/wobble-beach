import type { OnlineFailure } from '../config/online-view';
import { UNRATED, type MatchPolicy } from '../config/match-policy';
import type { AppState } from './state';

/**
 * The way to the other side, before and after a match (`S.online.conn`). `OnlineMatch.conn` is the only writer; the
 * service calls these named steps and reads the fields through `OnlineMatch.view()`.
 */
export interface OnlineConnOps {
  /** Back to the start: nothing is searched, hosted or joined, the quick, background and accept state is cleared and the policy is `UNRATED`. One reset for every way out. */
  reset(): void;
  /** Hosting a room: the room code is not known yet. */
  hosting(): void;
  /** Joining the room `code` as guest. */
  joining(code: string): void;
  /** A quick-match try starts on a new socket: nothing of an earlier try stays. */
  searching(): void;
  /** A quick-style search starts (before its first try, a ranked one before its pass) under `policy`; `since` is the monotonic time a rated search shows as elapsed. */
  quick(policy?: MatchPolicy, since?: number): void;
  /** The server seated this side in a quick match. */
  seated(role: 'host' | 'guest', code: string): void;
  /** The server made the room. */
  roomCode(code: string): void;
  /** The link is open and the handshake runs. */
  connecting(): void;
  /** The handshake delivered the opponent. */
  found(): void;
  /** The type of the local ICE candidate in use. */
  turnUnavailable(): void;
  pairType(type: string | null): void;
  /** The attempt ended; the screens show why. */
  failed(error: OnlineFailure): void;
  /** A rematch handshake failed; the end screen shows why. */
  rematchFailed(error: OnlineFailure): void;
  /** This side asked for a rematch (or the ask is cleared). */
  rematchAsked(asked: boolean): void;
  /** Quick match, 20 s in: the search offers a shared link and a bot match. */
  alternatives(on: boolean): void;
  /** Quick match: the player plays the bot while the search goes on. */
  background(on: boolean): void;
  /** Background search, match found: whole seconds left to accept it, null otherwise. */
  acceptLeft(seconds: number | null): void;
}

export function onlineConn(app: AppState): OnlineConnOps {
  const c = app.session.online.conn;
  return {
    reset() {
      app.session.online.playlist = null;
      c.turnUnavailable = false;
      c.phase = 'idle'; c.role = null; c.code = ''; c.error = null; c.pairType = null;
      c.rematch.mine = false; c.quick = false; c.alternatives = false; c.background = false; c.acceptLeft = null; c.policy = UNRATED; c.searchSince = 0;
    },
    hosting() { c.role = 'host'; c.phase = 'waiting'; },
    joining(code) { c.role = 'guest'; c.phase = 'connecting'; c.code = code; },
    searching() { c.phase = 'waiting'; c.role = null; c.code = ''; c.error = null; c.pairType = null; },
    quick(policy = UNRATED, since = 0) { c.quick = true; c.policy = policy; c.searchSince = since; },
    seated(role, code) { c.role = role; c.code = code; if (role === 'guest') c.phase = 'connecting'; },
    roomCode(code) { c.code = code; },
    connecting() { c.phase = 'connecting'; },
    found() { c.phase = 'found'; },
    turnUnavailable() { c.turnUnavailable = true; },
    pairType(type) { c.pairType = type; },
    failed(error) { c.phase = 'failed'; c.error = error; },
    rematchFailed(error) { c.error = error; },
    rematchAsked(asked) { c.rematch.mine = asked; if (!asked) c.error = null; },
    alternatives(on) { c.alternatives = on; },
    background(on) { c.background = on; },
    acceptLeft(seconds) { c.acceptLeft = seconds; },
  };
}
