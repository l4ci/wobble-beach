import { teamMatch } from '../game/team-match';
import type { Session } from '../game/state';
import { attachMoves } from '../input/moves';
import { createTeamInput } from '../input/team';
import type { InputApi } from '../input/types';
import { MOVES } from '../sim/moves';
import { installMoves } from '../sim/moves-port';
import { TEAM } from '../sim/team';
import { installTeam } from '../sim/tower-port';

/** The code only a match of two against two needs (#3000): its simulation and the input of four places. The moves come along for a playtest (#3338) and for older replays. */
export function installTeamCode(input: Pick<InputApi, 'installMoves' | 'installTeam'>, session: Session, movesOn: () => boolean): void {
  installMoves(MOVES); installTeam(TEAM);
  input.installMoves(attachMoves, movesOn);
  input.installTeam(createTeamInput, () => teamMatch(session)?.seats ?? null, movesOn);
}
