import type { AppState } from './state';
import { isLive } from './match-rules';

/**
 * Whether the player is in a match for presence (#2327): an online match from the link to its end, or a local match of the
 * player's (bot, two players, career, tournament) from the countdown until it is over. The attract match behind onboarding, a
 * bots-only watch, a replay and the menus are not.
 */
export function inMatch(app: AppState): boolean {
  const s = app.session;
  if (s.attract || s.mode === 'bots') return false;
  if (s.mode === 'online') return isLive(s.online.phase);
  const p = s.match.phase;
  return p !== 'menu' && p !== 'tourney' && p !== 'over';
}
