import type { Arena } from '../config/arenas';
import { ARENA_EXTRAS, BIRD_LEAVE, CAT_HOP_SECONDS, CAT_WALK, cuckooSeconds, DOGS_LEAVE, DOGS_UP, DRAGON_DIVE, DRAGON_UP, EXTRA_BREAK_SECONDS, EXTRA_FIRST_SECONDS, EXTRA_TICKS_PER_SECOND, extraAtRest, flowerStep, KEEPER_THROW, SMASH_TICKS, SWEEP_SECONDS, SWEEP_VIEW_X0, TINT_TICKS, type ArenaExtra, type ArenaExtraDef, type ExtraMatch } from '../config/arena-extras';
import type { Rng } from '../sim/rng';
import { rnd, type FxState } from './state';

export interface ExtraEnv { arena?: Arena; reducedMotion?: boolean; match?: ExtraMatch; view?: { x0: number } }

const defIn = (arena: Arena | undefined): ArenaExtraDef | undefined => arena && ARENA_EXTRAS[arena];
/** The flower grows one step in a second. */
const GROWTH = 1 / EXTRA_TICKS_PER_SECOND;

const WALK_START = CAT_WALK[0] * EXTRA_TICKS_PER_SECOND, WALK_END = CAT_WALK[1] * EXTRA_TICKS_PER_SECOND;
/** The cat hops where it is: the walk waits. */
const stopped = (e: ArenaExtra): boolean => e.tap >= 0 && e.tap < CAT_HOP_SECONDS * EXTRA_TICKS_PER_SECOND && e.turn >= WALK_START && e.turn < WALK_END;

/** A new match, or one that already runs when this device joins it: the flower has the size of that moment at once. */
function begin(def: ArenaExtraDef, match: ExtraMatch): ArenaExtra {
  const step = flowerStep(match);
  return {
    ...extraAtRest(def.id), match: match.identity, wait: EXTRA_FIRST_SECONDS * EXTRA_TICKS_PER_SECOND, step, opened: step === 4 ? Infinity : -1,
    ballX: match.ballX, smashes: match.smashes, setBreak: match.setBreak, to: match.scorer,
  };
}
/** The next value of a counter that runs for `length` ticks and is -1 when it is over. */
const next = (ticks: number, length: number): number => (ticks < 0 || ticks + 1 >= length ? -1 : ticks + 1);

/** What the match does to the prairie dogs, the cuckoo, the sweeper and the chameleon. */
function follow(e: ArenaExtra, match: ExtraMatch, reducedMotion: boolean | undefined, sweepFits: () => boolean): void {
  e.smash = next(e.smash, SMASH_TICKS);
  if (match.smashes > e.smashes && e.turn >= 0) e.smash = 0;   // hidden dogs stay hidden
  e.call = next(e.call, (e.id === 'sweeper' ? SWEEP_SECONDS : cuckooSeconds(e.calls)) * EXTRA_TICKS_PER_SECOND);
  if (match.setBreak > e.setBreak) {
    e.setBreak = match.setBreak;
    // The sweeper needs the strip beside the court and a free scene, and stays away while the bird is out alone.
    if (!reducedMotion && (e.id === 'cuckoo' || (e.id === 'sweeper' && e.turn < 0 && sweepFits()))) { e.call = 0; e.calls = match.setBreak; e.tap = -1; }
  }
  e.smashes = match.smashes;
  if (match.scorer && match.scorer !== e.to) { e.from = e.to; e.to = match.scorer; e.tint = 0; } else e.tint = Math.min(TINT_TICKS, e.tint + 1);
  if (reducedMotion) e.tint = TINT_TICKS;
}

/**
 * One decor tick of the arena's extra. Its breaks come from the local fx rng, never from the scenery plan, which stays the same on
 * both devices of an online match. `free` says whether nothing else is on its way for so many ticks: an extra waits for such a gap,
 * so it neither shares the scene nor takes the place of a planned visitor.
 */
export function updateExtra(st: FxState, rng: Rng, { arena, reducedMotion, match, view }: ExtraEnv, free: (ticks: number) => boolean): void {
  const def = defIn(arena);
  if (!def || !match) { st.extra = null; return; }
  if (st.extra?.id !== def.id || st.extra.match !== match.identity) st.extra = begin(def, match);
  const e = st.extra;
  e.ballX = match.ballX;
  const answer = def.tapSeconds * EXTRA_TICKS_PER_SECOND;
  const answering = e.tap >= 0;
  e.tap = next(e.tap, answer);
  if (e.id === 'keeper' && answering && e.tap < 0) e.turns++;
  e.ducks = e.ducks.map(ticks => next(ticks, answer));
  const sweeping = e.id === 'sweeper' && e.call >= 0, pause = () => Math.round(EXTRA_TICKS_PER_SECOND * rnd(rng, ...EXTRA_BREAK_SECONDS));
  follow(e, match, reducedMotion, () => !!view && view.x0 <= SWEEP_VIEW_X0 && free(SWEEP_SECONDS * EXTRA_TICKS_PER_SECOND));
  if (sweeping && e.call < 0) e.wait = pause();   // the bird came with the sweeper
  const goal = Math.max(flowerStep(match), e.step);
  e.step = reducedMotion ? goal : Math.min(goal, e.step + GROWTH);
  if (e.step === 4) e.opened++;
  if (!def.seconds) return;
  const length = def.seconds * EXTRA_TICKS_PER_SECOND;
  if (e.turn >= 0) {
    if (!reducedMotion && (stopped(e) || ++e.turn < e.end)) return;
    if (e.id !== 'cat' || e.turn >= WALK_END) e.turns++;   // a cat that never walked lies down where it was
    e.turn = -1; e.wait = pause();
  } else if (e.turns >= (def.perMatch ?? Infinity)) return;
  else if (e.wait > 0) e.wait--;
  else if (!reducedMotion && e.tap < 0 && e.call < 0 && free(length)) { e.turn = 0; e.end = length; e.stop = DRAGON_UP * EXTRA_TICKS_PER_SECOND; }
}

/** The plan brings something during a turn, which only a jump of the match tick can do: the prairie dogs go down, the dragon dives, the keeper throws the catch back, the bird walks back, the cat ends its walk. */
export function leaveScene(st: FxState): void {
  const e = st.extra;
  if (e?.id === 'dogs' && e.turn >= 0) e.end = Math.min(e.end, e.turn < DOGS_UP * EXTRA_TICKS_PER_SECOND ? e.turn : e.turn + DOGS_LEAVE * EXTRA_TICKS_PER_SECOND);
  else if (e?.id === 'dragon' || e?.id === 'keeper' || e?.id === 'sweeper') e.end = Math.min(e.end, e.turn + { dragon: DRAGON_DIVE, keeper: KEEPER_THROW, sweeper: BIRD_LEAVE }[e.id] * EXTRA_TICKS_PER_SECOND);
  else if (e && e.turn >= 0) e.end = Math.min(e.end, e.turn < WALK_START ? e.turn : Math.max(e.turn, WALK_END));
}

/** A tap on the figure; `part` says which prairie dog. False while the answer to the last one still runs, the cuckoo calls or the keeper has a catch. */
export function tapExtra(st: FxState, part = 0): boolean {
  const e = st.extra;
  if (!e) return false;
  if (e.id === 'dogs') {
    if (e.ducks[part] !== -1) return false;
    e.ducks = e.ducks.map((ticks, i) => (i === part ? 0 : ticks));
    return true;
  }
  if (e.id === 'dragon') {
    // Only the lily can be tapped, and not when it already leaves.
    const up = DRAGON_UP * EXTRA_TICKS_PER_SECOND;
    if (e.turn < 0 || e.turn >= e.stop || e.end < up + DRAGON_DIVE * EXTRA_TICKS_PER_SECOND) return false;
    e.stop = e.turn; e.turn = up;
    return true;
  }
  if (e.id === 'sweeper' ? e.tap >= 0 || (e.turn < 0 && e.call < 0) : e.tap >= 0 || e.call >= 0 || (e.id === 'keeper' && e.turn >= 0)) return false;
  e.tap = 0;
  return true;
}
