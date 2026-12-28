import type { TeamRules } from '../config/rules';
import type { MatchVariant, Session } from './state';

/** Selects a match of two against two (#3000): `bots` says which of the four places a bot plays. */
export function selectTeam(session: Session, bots: TeamRules['bots'], level: number): void {
  session.mode = bots.every(Boolean) ? 'bots' : bots.filter(b => !b).length > 1 ? '2p' : 'bot';
  session.matchVariant = { kind: 'team', bots, level };   // replaces a career match or a weekly event
}

/** The line-up while a team match is selected, else null. */
export function teamMatch(session: Pick<Session, 'mode' | 'matchVariant'>): Extract<MatchVariant, { kind: 'team' }> | null {
  const v = session.matchVariant;
  return v?.kind === 'team' && session.mode !== 'online' && session.mode !== 'tournament' ? v : null;
}
