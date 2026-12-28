import { W } from '../../../../src/config/constants';
import { CUSTOM_DEFAULT } from '../../../../src/config/rules';
import { newMatchState, restartMatch } from '../../../../src/sim/match';
import { configFromRules, type ReplayRules } from '../../../../src/sim/replay';
import { seededRng, type SeededRng } from '../../../../src/sim/rng';
import { TEAM_BOTS } from '../../../../src/sim/team-bot';
import { TOWER } from '../../../../src/sim/tower';
import type { InputFrame, MatchConfig, MatchState } from '../../../../src/sim/types';

/** The court of a 2v2 match (#3000): drawn at 0.7, it fills the usual screen. */
export const TEAM_W = Math.round(W / 0.7);
export const IDLE: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
export const IDLE_FOUR = [IDLE, IDLE, IDLE, IDLE] as const;

export const soloConfig = (rules: Partial<ReplayRules> = {}): MatchConfig =>
  configFromRules({ mode: 'bots', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1, level: 1, ...rules });

/** Rules of a match with four places; `isBot` per place. */
export const teamConfig = (isBot: [boolean, boolean, boolean, boolean], rules: Partial<ReplayRules> = {}): MatchConfig =>
  ({ ...soloConfig(rules), team: { w: TEAM_W, tower: TOWER, bots: TEAM_BOTS }, isBot, personality: ['classic', 'classic', 'classic', 'classic'] });

export const PEOPLE: [boolean, boolean, boolean, boolean] = [false, false, false, false];
export const BOTS: [boolean, boolean, boolean, boolean] = [true, true, true, true];

export const freshState = (): MatchState => newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['P1', 'P2']);

export function start(cfg: MatchConfig, seed = 1, m: MatchState = freshState()): { m: MatchState; rng: SeededRng } {
  const rng = seededRng(seed);
  restartMatch(m, cfg, rng);
  return { m, rng };
}
