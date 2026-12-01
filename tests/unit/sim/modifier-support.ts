import { CUSTOM_DEFAULT, type CustomRules, type RuleInputs } from '../../../src/config/rules';
import { newMatchState, restartMatch, stepMatch } from '../../../src/sim/match';
import { seededRng } from '../../../src/sim/rng';
import { pointFor } from '../../../src/sim/rules';
import type { SimEvent } from '../../../src/sim/events';
import type { InputFrame, MatchConfig, MatchState, Side } from '../../../src/sim/types';
import { cfgFrom } from './helpers';

export const IDLE: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
export const rulesOf = (mod: Partial<CustomRules> = {}): RuleInputs => ({ mode: 'bot', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT, on: true, ...mod } });
export const config = (mod: Partial<CustomRules> = {}, level = 1): MatchConfig => cfgFrom({ ...rulesOf(mod), level });
export const fresh = (): MatchState => { const m = newMatchState([['#fff', '#fff'], ['#fff', '#fff']], ['A', 'B']); m.phase = 'play'; return m; };
/** Scores one point for `side` as the sim does, from a rally in play. */
export function score(m: MatchState, side: Side, cfg: MatchConfig): SimEvent[] {
  const out: SimEvent[] = [];
  m.phase = 'play';
  pointFor(m, side, cfg, out, 'ground');
  return out;
}
/** Bot against bot over three seeds: touches per point. */
export function botPlay(mod: Partial<CustomRules>, level: number): number {
  let touches = 0, points = 0;
  for (const seed of [1, 42, 1337]) {
    const cfg: MatchConfig = { ...config(mod, level), isBot: [true, true] };
    const m = newMatchState([['#fff', '#fff'], ['#fff', '#fff']], ['A', 'B']), rng = seededRng(seed);
    restartMatch(m, cfg, rng);
    for (let i = 0; i < 60 * 60 * 10 && m.phase !== 'over'; i++) {
      for (const e of stepMatch(m, cfg, [IDLE, IDLE], rng)) { if (e.kind === 'hit') touches++; if (e.kind === 'point') points++; }
    }
  }
  return touches / points;
}
