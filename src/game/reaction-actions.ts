import type { ReactionId } from '../config/reactions';
import { visibleFeatures } from '../profile/features';
import type { Side } from '../sim/types';
import { onlineMatch } from './online-match';
import type { AppState } from './state';

const PLAYING = ['countdown', 'serve', 'play', 'point', 'setend'];

/** Reactions can be opened right now: a running match (also mid-rally), a live online match, not a replay, not purist. */
export function reactionsAvailable(app: AppState): boolean {
  const s = app.session;
  if (!visibleFeatures(s).reactions || s.replayPlayer) return false;
  if (s.mode === 'online') return s.online.phase === 'playing';
  return PLAYING.includes(s.match.phase);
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
