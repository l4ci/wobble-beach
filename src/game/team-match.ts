import type { TeamRules } from '../config/rules';
import type { TeamSeats } from '../config/team';
import { COLORS } from '../data/colors';
import type { TeamLook, TeamLooks } from '../profile/team-look';
import type { ReplayDoc, ReplayMate } from '../storage/replay-codec';
import type { MatchVariant, Session } from './state';

/** Selects a match of two against two (#3000): `bots` says which of the four places a bot plays. */
export function selectTeam(session: Session, bots: TeamRules['bots'], level: number, players: { looks?: TeamLooks; seats?: TeamSeats } = {}): void {
  session.mode = bots.every(Boolean) ? 'bots' : bots.filter(b => !b).length > 1 ? '2p' : 'bot';
  session.matchVariant = { kind: 'team', bots, level, ...players };   // replaces a career match or a weekly event
}

/** The line-up while a team match is selected, else null. */
export function teamMatch(session: Pick<Session, 'mode' | 'matchVariant'>): Extract<MatchVariant, { kind: 'team' }> | null {
  const v = session.matchVariant;
  return v?.kind === 'team' && session.mode !== 'online' && session.mode !== 'tournament' ? v : null;
}

/** What stands over the score for a side: both names. */
export const teamName = (looks: TeamLooks, side: number): string => `${looks[side & 1]!.name} + ${looks[(side & 1) + 2]!.name}`;

/** The teammates as a replay keeps them: what is not in the fields of the two sides. */
export function replayMates(s: Session): Pick<ReplayDoc, 'mates'> {
  const looks = teamMatch(s)?.looks;
  return looks ? { mates: [mateOf(looks[2]), mateOf(looks[3])] } : {};
}
const mateOf = ({ color, skin }: TeamLook): ReplayMate => ({ color: [COLORS[color][0], COLORS[color][1]], skin: { ...skin, parts: [...skin.parts] } });

/** Gives the wobbles of a selected team match the colours of their places. */
export function paintTeam(s: Session): void {
  const looks = teamMatch(s)?.looks;
  if (looks) s.match.blobs.forEach((b, p) => { [b.color, b.light] = COLORS[looks[p]!.color]; });
}
