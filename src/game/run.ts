import { ARENAS } from '../config/arenas';
import type { BotPersonalityId } from '../config/bot-personality';
import { isRunCard, RUN_CARDS, RUN_MAX_STEP, RUN_BONUSES, RUN_BONUS_IDS, runBotLevel, runPicksAllowed, type RunBonusId, type RunCard, type RunChoice } from '../config/run-bonuses';
import { DAYTIMES } from '../config/sky';
import { CAREER_OPPONENTS } from '../data/career';
import { FREE_COLORS, type ColorName } from '../data/colors';
import { seededRng, type Rng } from '../sim/rng';
import type { RunState } from '../storage/bonus-run';
import type { RunRival } from './run-match';

/**
 * A Bonus Run (#2976): a chain of short bot matches; after each win the player takes one of three bonuses, the first lost match ends
 * it. Everything random follows from `seed` with its own random source, never from the stream of a match, so a reload shows the same.
 */
export type { RunState };
export const newRun = (seed: number): RunState => ({ seed: seed >>> 0, wins: 0, picks: [], offer: null, lastOffer: [], usedSecondChance: false, card: null, over: false });
/** Number of the match that is due or running, from 1. */
export const runStep = (run: RunState): number => run.wins + 1;

/** One random source per purpose and number, so a draw never shifts another one. */
const drawOf = (seed: number, purpose: number, n = 0): Rng => seededRng((seed ^ Math.imul(purpose, 0x9e3779b1) ^ Math.imul(n, 0x85ebca6b)) >>> 0);
function shuffled<T>(list: readonly T[], rng: Rng): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); [out[i], out[j]] = [out[j]!, out[i]!]; }
  return out;
}

const OFFER_SIZE = 3;
/** Second Chance is no choice before this win: a first match is lost quickly and costs nothing. */
const SECOND_FROM_WIN = 3;
/**
 * The bonuses offered after win `wins`: different ones that the picks still allow, at least one only for the player, at least one that
 * was not in the last offer, and at most one against the rival and one for both sides while others are left. Fewer when fewer are left.
 */
export function runOffer(seed: number, wins: number, picks: readonly RunBonusId[], last: readonly RunBonusId[]): RunBonusId[] {
  const rng = drawOf(seed, 1, wins), left = shuffled(RUN_BONUS_IDS.filter(id => runPicksAllowed([...picks, id]) && (id !== 'second' || wins >= SECOND_FROM_WIN)), rng);
  const group = (id: RunBonusId) => RUN_BONUSES[id].group, chosen: RunBonusId[] = [];
  const take = (fits: (id: RunBonusId) => boolean): void => { const id = left.find(x => !chosen.includes(x) && fits(x)); if (id && chosen.length < OFFER_SIZE) chosen.push(id); };
  take(id => !last.includes(id));
  if (!chosen.some(id => group(id) === 'you')) take(id => group(id) === 'you');
  for (let i = 0; i < OFFER_SIZE; i++) take(id => group(id) === 'you' || !chosen.some(c => group(c) === group(id)));
  for (let i = 0; i < OFFER_SIZE; i++) take(() => true);
  return shuffled(chosen, rng);
}

/** The cards beside `bonuses` offered after win `wins` (#3093): both when a place is left for them, one drawn from the seed when only one is free. */
function runCardsBeside(seed: number, wins: number, bonuses: number): readonly RunCard[] {
  const free = OFFER_SIZE - bonuses;
  return free <= 0 ? [] : free === 1 ? [RUN_CARDS[Math.floor(drawOf(seed, 7, wins).next() * RUN_CARDS.length)]!] : RUN_CARDS;
}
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
  return isRunCard(id) ? { ...run, card: id, offer: null } : { ...run, picks: [...run.picks, id], offer: null };
}

/**
 * Play styles a step may draw. Styles differ by up to 30 points of win rate within one step, more than several steps do, so the style
 * follows the step and not the person: the weakest style of a step wins at least as often as the strongest one of the step before
 * (measured against Easy, Medium and Hard). From rival 10 on only Classic, so that the order of the later rivals holds too.
 */
export const RUN_STYLES: readonly (readonly BotPersonalityId[])[] = [
  ['classic', 'trickster', 'sprinter'], ['classic', 'trickster'], ['classic', 'trickster'],
  ['wall', 'trickster'], ['classic', 'trickster'], ['classic', 'lobber'],
  ['classic', 'lobber'], ['classic', 'smasher', 'lobber'], ['classic', 'wall', 'smasher'], ['classic'],
];

/** Who waits in match `step`, and where; `mine` is the colour of the player, which no rival wears. No person comes twice in the first ten matches; later the eight hard ones take turns. */
export function runRivalAt(seed: number, step: number, mine: ColorName | 'random'): RunRival {
  const level = runBotLevel(step), people = shuffled(CAREER_OPPONENTS.filter(o => o.level === level), drawOf(seed, 2, level));
  const styles = RUN_STYLES[Math.min(step, RUN_STYLES.length) - 1]!, first = [1, 4, 7][level]!;
  const turn = <T>(list: readonly T[], purpose: number): T => shuffled(list, drawOf(seed, purpose))[(step - 1) % list.length]!;
  const color = turn(FREE_COLORS, 6), other = shuffled(FREE_COLORS, drawOf(seed, 6))[step % FREE_COLORS.length]!;
  return { color: color === mine ? other : color, person: people[(step - first) % people.length]!, level, style: styles[Math.floor(drawOf(seed, 3, step).next() * styles.length)]!, arena: turn(ARENAS, 4), daytime: turn(DAYTIMES, 5) };
}
/** The player ends the run between two matches: the wins stand, a choice that waits is dropped. */
export const runStopped = (run: RunState): RunState => ({ ...run, offer: null, over: true });
/** The run after its player gave a match up: over, Second Chance or not. */
export const runGivenUp = (run: RunState): RunState => run.over || run.offer ? run : { ...run, card: null, over: true };
