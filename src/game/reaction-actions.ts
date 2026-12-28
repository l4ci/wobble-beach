import type { ReactionId } from '../config/reactions';
import { visibleFeatures } from '../profile/features';
import type { Side } from '../sim/types';
import { isBot } from './match-rules';
import { teamMatch } from './team-match';
import { onlineMatch } from './online-match';
import type { AppState } from './state';
import { isMatchRunning } from '../sim/phase-class';


/**
 * Reactions can be opened right now: a running match (also mid-rally), a live online match, not a replay, not purist,
 * and a person on the court. Against a bot too (#2197 reverses #2161): bots react, so the player can answer.
 * A bot's own reactions (`bot-reactions`) are not gated here.
 */
export function reactionsAvailable(app: AppState): boolean {
  const s = app.session;
  if (!visibleFeatures(s).reactions || s.replayPlayer) return false;
  if (isBot(app, 0) && isBot(app, 1)) return false;
  if (teamMatch(s)) return false;   // a bubble belongs to a side, not to one of its two players (#3000)
  if (s.mode === 'online') return s.online.phase === 'playing';
  return isMatchRunning(s.match.phase);
}

/** Match side of local player `i`: online there is one local player on the side the handshake gave. */
export function localSide(app: AppState, i: number): Side {
  return (app.session.mode === 'online' ? app.session.online.side : i) as Side;
}

/** A local player sends a reaction: the gate decides, then the bubble shows and, online, the opponent is told. */
export function sendLocalReaction(app: AppState, i: number, id: ReactionId, now: number): boolean {
  const s = app.session;
  if (!reactionsAvailable(app) || (s.mode === 'online' && i !== 0)) return false;
  if (!s.reactions.send(localSide(app, i), id, now)) return false;
  if (s.mode === 'online') onlineMatch(app).react(id);
  return true;
}
