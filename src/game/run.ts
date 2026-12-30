import { ARENAS } from '../config/arenas';
import { RUN_MAX_STEP, runBotLevel, type RunBonusId } from '../config/run-bonuses';
import { DAYTIMES } from '../config/sky';
import { CAREER_OPPONENTS } from '../data/career';
import { FREE_COLORS, type ColorName } from '../data/colors';
import type { RunState } from '../storage/bonus-run';
import type { RunRival } from './run-match';
import { drawOf, runOffer, runStyleAt, shuffled } from './run-offer';

export { RUN_STYLES, runOffer, runPicksFollow, runStyleAt } from './run-offer';

/**
 * A Bonus Run (#2976): a chain of short bot matches; after each win the player takes one of three bonuses, the first lost match ends
 * it. Everything random follows from `seed` with its own random source, never from the stream of a match, so a reload shows the same.
 */
export type { RunState };
export const newRun = (seed: number): RunState => ({ seed: seed >>> 0, wins: 0, picks: [], offer: null, lastOffer: [], usedSecondChance: false, over: false });
/** Number of the match that is due or running, from 1. */
export const runStep = (run: RunState): number => run.wins + 1;

/** The run after its match ended. A win offers bonuses, or goes on at once when none is left; a loss uses the Second Chance or ends it. */
export function runAfterMatch(run: RunState, won: boolean): RunState {
  if (run.over || run.offer) return run;
  if (!won) return run.picks.includes('second') && !run.usedSecondChance ? { ...run, usedSecondChance: true } : { ...run, over: true };
  const wins = Math.min(run.wins + 1, RUN_MAX_STEP), offer = runOffer(run.seed, wins, run.picks, run.lastOffer);
  return { ...run, wins, offer: offer.length ? offer : null, lastOffer: offer };
}
/** The run with bonus `id` of its offer taken; unchanged for anything that is not offered. */
export function runPick(run: RunState, id: RunBonusId): RunState {
  return run.offer?.includes(id) && !run.over ? { ...run, picks: [...run.picks, id], offer: null } : run;
}

/** Who waits in match `step`, and where; `mine` is the colour of the player, which no rival wears. No person comes twice in the first ten matches; later the eight hard ones take turns. */
export function runRivalAt(seed: number, step: number, mine: ColorName | 'random'): RunRival {
  const level = runBotLevel(step), people = shuffled(CAREER_OPPONENTS.filter(o => o.level === level), drawOf(seed, 2, level));
  const first = [1, 4, 7][level]!;
  const turn = <T>(list: readonly T[], purpose: number): T => shuffled(list, drawOf(seed, purpose))[(step - 1) % list.length]!;
  const color = turn(FREE_COLORS, 6), other = shuffled(FREE_COLORS, drawOf(seed, 6))[step % FREE_COLORS.length]!;
  return { color: color === mine ? other : color, person: people[(step - first) % people.length]!, level, style: runStyleAt(seed, step), arena: turn(ARENAS, 4), daytime: turn(DAYTIMES, 5) };
}
/** The player ends the run between two matches: the wins stand, a choice that waits is dropped. */
export const runStopped = (run: RunState): RunState => ({ ...run, offer: null, over: true });
/** The run after its player gave a match up: over, Second Chance or not. */
export const runGivenUp = (run: RunState): RunState => run.over || run.offer ? run : { ...run, over: true };
/** The run as it was before match `step`, with the bonuses it had there. */
export function runBack(run: RunState, step: number): RunState {
  const wins = Math.min(run.wins, step - 1), picks = run.picks.slice(0, wins);
  let lastOffer: readonly RunBonusId[] = [];
  for (let n = 1; n <= wins; n++) lastOffer = runOffer(run.seed, n, picks.slice(0, n - 1), lastOffer);
  return { ...run, wins, picks, offer: null, lastOffer, usedSecondChance: run.usedSecondChance && picks.includes('second') };
}
