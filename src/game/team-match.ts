import { W } from '../config/constants';
import { MOVES_STANDARD } from '../config/moves';
import { CUSTOM_DEFAULT, type RuleInputs, type TeamRules } from '../config/rules';
import { onlineTeam, type TeamOnline, type TeamPlace, type TeamSeats } from '../config/team';
import { TEAM_W } from '../config/tower';
import { COLORS, type ColorName } from '../data/colors';
import { botLook, type TeamLook, type TeamLooks } from '../profile/team-look';
import { TEAM_VERSION } from '../sim/tower-port';
import type { Side } from '../sim/types';
import type { ReplayDoc, ReplayMate } from '../storage/replay-codec';
import type { MatchVariant, Session } from './state';

/**
 * Selects a match of two against two (#3000): `bots` says which of the four places a bot plays, `own` where the player of this device
 * stands (#3327; null: only guests play, so nothing counts). Without it the first person is the player.
 */
export function selectTeam(session: Session, bots: TeamRules['bots'], level: number, { own, ...players }: { looks?: TeamLooks; seats?: TeamSeats; from?: 'solo' | 'local'; own?: TeamPlace | null } = {}): void {
  session.mode = bots.every(Boolean) ? 'bots' : bots.filter(b => !b).length > 1 ? '2p' : 'bot';
  session.matchVariant = { kind: 'team', bots, level, own: own === undefined ? firstPerson(bots) : own, ...players };   // replaces a career match or a weekly event
}

const firstPerson = (bots: TeamRules['bots']): TeamPlace | null => bots.every(Boolean) ? null : bots.indexOf(false) as TeamPlace;

/** The rules of a room for two against two between two devices (#3000): the host at the net on the left, the guest behind them. */
export const teamRoomRules = (level: number, seats: TeamOnline['seats'] = [2, 0]): RuleInputs => ({
  mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT }, moves: MOVES_STANDARD, team: onlineTeam(TEAM_VERSION, { seats, level }),
});

export type TeamMatch = Extract<MatchVariant, { kind: 'team' }>;
/** The line-up while a team match is selected, or runs between two devices; else null. */
export function teamMatch(session: Pick<Session, 'mode' | 'matchVariant'> & { online?: { team: TeamMatch | null } }): TeamMatch | null {
  if (session.mode === 'online') return session.online?.team ?? null;
  const v = session.matchVariant;
  return v?.kind === 'team' && session.mode !== 'tournament' ? v : null;
}

/** The side of the player of this device in a local team match (#3327), null when they do not play in it; undefined in any other match. */
export function ownTeamSide(s: Parameters<typeof teamMatch>[0]): Side | null | undefined {
  const team = s.mode === 'online' ? null : teamMatch(s);
  return team ? team.own === null ? null : (team.own & 1) as Side : undefined;
}
/** What the player of this device wears in a local team match: the look it was set up with, which a rematch keeps. */
export function ownTeamLook(s: Parameters<typeof teamMatch>[0]): TeamLook | undefined {
  const team = s.mode === 'online' ? null : teamMatch(s);
  return team && team.own !== null ? team.looks?.[team.own] : undefined;
}

/** The four players of a match between two devices, the same on both: the people as the handshake shows them, `bot` names the others. */
export function onlineTeamMatch({ bots, online }: TeamRules, colors: readonly [ColorName, ColorName], people: readonly [Pick<TeamLook, 'name' | 'skin'>, Pick<TeamLook, 'name' | 'skin'>], bot: string): TeamMatch | null {
  if (!online) return null;
  const taken = [...colors];
  const look = (p: TeamPlace): TeamLook => {
    const seat = online.seats.indexOf(p) as 0 | 1 | -1;
    if (seat === -1) { const l = botLook(p, bot, taken); taken.push(l.color); return l; }
    return { name: people[seat].name, color: colors[seat], skin: people[seat].skin };
  };
  const looks: TeamLooks = [look(0), look(1), look(2), look(3)];
  return { kind: 'team', bots, level: online.level, own: null, looks };   // who counts is a matter of the two devices, not of this line-up
}

/** What stands over the score for a side: both names. */
export const teamName = (looks: TeamLooks, side: number): string => `${looks[side & 1]!.name} + ${looks[(side & 1) + 2]!.name}`;

/** The teammates as a replay keeps them: what is not in the fields of the two sides. */
export function replayMates(s: Session): Pick<ReplayDoc, 'mates'> {
  const looks = teamMatch(s)?.looks;
  return looks ? replayMatesOf(looks) : {};
}
export const replayMatesOf = (looks: TeamLooks): Required<Pick<ReplayDoc, 'mates'>> => ({ mates: [mateOf(looks[2]), mateOf(looks[3])] });
const mateOf = ({ color, skin }: TeamLook): ReplayMate => ({ color: [COLORS[color][0], COLORS[color][1]], skin: { ...skin, parts: [...skin.parts] } });

/** Gives the wobbles of a selected team match the colours of their places. */
export function paintTeam(s: Session): void {
  const looks = teamMatch(s)?.looks;
  if (looks) s.match.blobs.forEach((b, p) => { [b.color, b.light] = COLORS[looks[p]!.color]; });
}

/** Where the wobble of local player `i` stands, on the usual court a pointer is on. Online two against two moves the own place on the wide one. */
export function pointerBlobX(s: Pick<Session, 'online' | 'match'>, i: number): number {
  const { rules, side, team } = s.online, seats = team && rules.team?.online?.seats;
  return seats ? s.match.blobs[seats[side as 0 | 1]]!.x * W / TEAM_W : s.match.blobs[i]!.x;
}
