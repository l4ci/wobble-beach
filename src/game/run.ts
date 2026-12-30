import { ARENAS } from '../config/arenas';
import { isRunCard, RUN_MAX_STEP, runBotLevel, type RunBonusId, type RunChoice } from '../config/run-bonuses';
import { DAYTIMES } from '../config/sky';
import { CAREER_OPPONENTS } from '../data/career';
import { FREE_COLORS, type ColorName } from '../data/colors';
import type { RunState } from '../storage/bonus-run';
import type { RunRival } from './run-match';
import { drawOf, runCardsBeside, runOffer, runStyleAt, shuffled } from './run-offer';

export { RUN_STYLES, runOffer, runPicksFollow, runStyleAt } from './run-offer';

/**
 * A Bonus Run (#2976): a chain of short bot matches; after each win the player takes one of three bonuses, the first lost match ends
 * it. Everything random follows from `seed` with its own random source, never from the stream of a match, so a reload shows the same.
 */
export type { RunState };
export const newRun = (seed: number): RunState => ({ seed: seed >>> 0, wins: 0, picks: [], offer: null, lastOffer: [], usedSecondChance: false, card: null, cardWins: [], over: false });
/** Number of the match that is due or running, from 1. */
export const runStep = (run: RunState): number => run.wins + 1;

/** All that the player can choose from now: the offered bonuses, then the cards. Follows from the run, so a run stored before #3093 gets its cards too. */
export const runChoices = (run: RunState): readonly RunChoice[] => run.offer ? [...run.offer, ...runCardsBeside(run.seed, run.wins, run.offer.length)] : [];

/** The run after its match ended, which paid its card. A win gives a choice; a loss uses the Second Chance or ends the run. */
export function runAfterMatch(run: RunState, won: boolean): RunState {
  if (run.over || run.offer) return run;
  if (!won) return run.picks.includes('second') && !run.usedSecondChance ? { ...run, usedSecondChance: true, card: null } : { ...run, card: null, over: true };
  const wins = Math.min(run.wins + 1, RUN_MAX_STEP), offer = runOffer(run.seed, wins, run.picks, run.lastOffer);
  return { ...run, wins, offer, lastOffer: offer, card: null };
}
/** The run with bonus or card `id` of its choice taken; unchanged for anything that is not offered. */
export function runPick(run: RunState, id: RunChoice): RunState {
  if (run.over || !runChoices(run).includes(id)) return run;
  return isRunCard(id) ? { ...run, card: id, cardWins: [...run.cardWins, run.wins], offer: null } : { ...run, picks: [...run.picks, id], offer: null };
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
export const runGivenUp = (run: RunState): RunState => run.over || run.offer ? run : { ...run, card: null, over: true };
/** The run as it was before match `step`, with the bonuses it had there. A card for that match is gone: the lost match may have paid it (#3093). */
export function runBack(run: RunState, step: number): RunState {
  const wins = Math.min(run.wins, step - 1), cardWins = run.cardWins.filter(n => n <= wins), picks = run.picks.slice(0, wins - cardWins.length);
  let lastOffer: readonly RunBonusId[] = [];
  for (let n = 1; n <= wins; n++) lastOffer = runOffer(run.seed, n, picks.slice(0, n - 1), lastOffer);
  return { ...run, wins, picks, card: null, cardWins, offer: null, lastOffer, usedSecondChance: run.usedSecondChance && picks.includes('second') };
}
