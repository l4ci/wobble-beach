import type { BotPersonalityId } from '../config/bot-personality';
import { RUN_BONUSES, RUN_BONUS_IDS, runPicksAllowed, type RunBonusId } from '../config/run-bonuses';
import { seededRng, type Rng } from '../sim/rng';

/** What follows from the seed of a Bonus Run alone: its offers and the styles of its rivals. A leaf, because the server reads it too (#3118). */

/** One random source per purpose and number, so a draw never shifts another one. */
export const drawOf = (seed: number, purpose: number, n = 0): Rng => seededRng((seed ^ Math.imul(purpose, 0x9e3779b1) ^ Math.imul(n, 0x85ebca6b)) >>> 0);
export function shuffled<T>(list: readonly T[], rng: Rng): T[] {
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

/**
 * Whether these picks are ones the run of `seed` can have at match `step`: each was in the offer after its win (#3118). The server
 * asks this too, so another offer for the same seed refuses runs in progress: a changed `runOffer` or bonus table needs a version.
 */
export function runPicksFollow(seed: number, step: number, picks: readonly RunBonusId[]): boolean {
  let last: readonly RunBonusId[] = [], n = 0;
  for (let wins = 1; wins < step; wins++) {
    last = runOffer(seed, wins, picks.slice(0, n), last);
    if (!last.length) break;   // none is left: the later wins offer none either
    if (n >= picks.length || !last.includes(picks[n]!)) return false;
    n++;
  }
  return n === picks.length;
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

/** The play style of the rival in match `step`. */
export function runStyleAt(seed: number, step: number): BotPersonalityId {
  const styles = RUN_STYLES[Math.min(step, RUN_STYLES.length) - 1]!;
  return styles[Math.floor(drawOf(seed, 3, step).next() * styles.length)]!;
}
