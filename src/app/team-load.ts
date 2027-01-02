import type { Session } from '../game/state';
import type { InputApi } from '../input/types';
import { createCodeLoader } from '../ui/late-code';
import { movesOn } from './playtest-load';

const team = createCodeLoader(() => import('./team'));

/** Loads what only a team match (#3000) or its replay needs and installs it; safe to call again. A failed load can be tried again. */
export async function loadTeamCode(input: Pick<InputApi, 'installMoves' | 'installTeam'>, session: Session): Promise<void> {
  (await team.load()).installTeamCode(input, session, movesOn(session));
}

/** Connected gamepads. */
export const connectedPads = (): Gamepad[] => Array.from(navigator.getGamepads?.() ?? []).filter(p => p !== null);
/** The set-up screen, once it is there, takes the jump press of a free gamepad before the menu does. */
export const teamPad: { take(pad: number): boolean } = { take: () => false };
