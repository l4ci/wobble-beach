import { TEAM_W } from '../../../../src/config/tower';
import { CUSTOM_DEFAULT } from '../../../../src/config/rules';
import { newMatchState, restartMatch } from '../../../../src/sim/match';
import { configFromRules, type ReplayRules } from '../../../../src/sim/replay';
import { seededRng, type SeededRng } from '../../../../src/sim/rng';
import { TEAM } from '../../../../src/sim/team';
import type { InputFrame, MatchConfig, MatchState } from '../../../../src/sim/types';

export { TEAM_W };
export const IDLE: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
export const IDLE_FOUR = [IDLE, IDLE, IDLE, IDLE] as const;

export const soloConfig = (rules: Partial<ReplayRules> = {}): MatchConfig =>
  configFromRules({ mode: 'bots', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1, level: 1, ...rules });

/** Rules of a match with four places; `isBot` per place. */
export const teamConfig = (isBot: [boolean, boolean, boolean, boolean], rules: Partial<ReplayRules> = {}): MatchConfig =>
  ({ ...soloConfig(rules), team: TEAM, isBot, personality: ['classic', 'classic', 'classic', 'classic'] });

export const PEOPLE: [boolean, boolean, boolean, boolean] = [false, false, false, false];
export const BOTS: [boolean, boolean, boolean, boolean] = [true, true, true, true];

export const freshState = (): MatchState => newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['P1', 'P2']);

export function start(cfg: MatchConfig, seed = 1, m: MatchState = freshState()): { m: MatchState; rng: SeededRng } {
  const rng = seededRng(seed);
  restartMatch(m, cfg, rng);
  return { m, rng };
}
