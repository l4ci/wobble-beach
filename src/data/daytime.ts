import { effSets, type RuleInputs } from '../config/rules';
import { fixedDaytime } from '../config/arenas';
import { DAYTIMES, type Daytime } from '../config/sky';
import { seededRng, shuffle, type Rng } from '../sim/rng';
import type { MatchState } from '../sim/types';

export { DAYTIMES, type Daytime };
/** Weight in sixteenths: 3 each for the four day times, 2 each (1/8) for night and deep night. */
const WEIGHTS: Record<Daytime, number> = { dawn: 3, noon: 3, afternoon: 3, dusk: 3, night: 2, deepnight: 2 };

/** Draws exactly one Rng value. */
export function pickDaytime(rng: Rng): Daytime {
  let k = Math.floor(rng.next() * 16);
  for (const d of DAYTIMES) { if (k < WEIGHTS[d]) return d; k -= WEIGHTS[d]; }
  return 'deepnight';
}

/** The first light is picked locally or agreed in the handshake. A private shuffle keeps peers in
 * sync without drawing from gameplay randomness. Even a five-set match never repeats a light. */
export function setDaytimes(rules: RuleInputs, seed: number, opening: () => Daytime): Daytime[] {
  const fixed = rules.custom.on && fixedDaytime(rules.custom.daytime);
  if (fixed) return [fixed];
  const first = opening(), sets = effSets(rules);
  if (sets <= 1) return [first];
  const rest = shuffle(DAYTIMES.filter(d => d !== first), seededRng(seed ^ 0x736b79));
  return [first, ...rest.slice(0, sets - 1)];
}

/** A winning point counts the set immediately. Keep its lighting through the break and results. */
export function daytimeAtSet(times: readonly Daytime[], match: Pick<MatchState, 'sets' | 'phase'>): Daytime {
  const index = match.sets[0] + match.sets[1] - (match.phase === 'setend' || match.phase === 'over' ? 1 : 0);
  return times[index] ?? times[0]!;
}

/** Night and deep night: night gimmicks instead of the day choice. */
export const isNight = (d: Daytime): boolean => d === 'night' || d === 'deepnight';
