import { readFileSync } from 'node:fs';
import { DIFF } from '../../../src/config/difficulty';
import * as R from '../../../src/config/rules';
import type { MatchConfig } from '../../../src/sim/types';

export function loadGolden<T>(name: string): T {
  return JSON.parse(readFileSync(new URL(`../../fixtures/golden/${name}`, import.meta.url), 'utf8')) as T;
}

export interface CfgInputs extends R.RuleInputs { level?: number; ballR?: number; maxTouches?: number }

/** Same derivation as app.js `matchConfig()`: effective rules live, BALL_R/MAX_TOUCHES as given. */
export function cfgFrom(r: CfgInputs, names: [string, string] = ['P1', 'P2']): MatchConfig {
  const isBot = (i: number) => r.mode === 'bots' || (r.mode === 'bot' && i === 1);
  return {
    mode: r.mode, level: r.level ?? 1,
    targetScore: R.effTarget(r), sets: R.effSets(r), deuce: R.effDeuce(r), gravityK: R.gravK(r),
    ballR: r.ballR ?? R.effBallR(r), maxTouches: r.maxTouches ?? R.effMaxTouches(r),
    isBot: [isBot(0), isBot(1)], difficulty: DIFF, names,
  };
}
