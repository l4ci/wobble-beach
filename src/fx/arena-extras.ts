import type { Arena } from '../config/arenas';
import { ARENA_EXTRAS, CAT_HOP_SECONDS, CAT_WALK, EXTRA_BREAK_SECONDS, EXTRA_FIRST_SECONDS, EXTRA_TICKS_PER_SECOND, extraAtRest, flowerStep, type ArenaExtra, type ArenaExtraDef, type ExtraMatch } from '../config/arena-extras';
import type { Rng } from '../sim/rng';
import { rnd, type FxState } from './state';

export interface ExtraEnv { arena?: Arena; reducedMotion?: boolean; match?: ExtraMatch }

const defIn = (arena: Arena | undefined): ArenaExtraDef | undefined => arena && ARENA_EXTRAS[arena];
/** The flower grows one step in a second. */
const GROWTH = 1 / EXTRA_TICKS_PER_SECOND;

const WALK_START = CAT_WALK[0] * EXTRA_TICKS_PER_SECOND, WALK_END = CAT_WALK[1] * EXTRA_TICKS_PER_SECOND;
/** The cat hops where it is: the walk waits. */
const stopped = (e: ArenaExtra): boolean => e.tap >= 0 && e.tap < CAT_HOP_SECONDS * EXTRA_TICKS_PER_SECOND && e.turn >= WALK_START && e.turn < WALK_END;

/** A new match, or one that already runs when this device joins it: the flower has the size of that moment at once. */
function begin(def: ArenaExtraDef, match: ExtraMatch): ArenaExtra {
  const step = flowerStep(match);
  return { ...extraAtRest(def.id), match: match.identity, wait: EXTRA_FIRST_SECONDS * EXTRA_TICKS_PER_SECOND, step, opened: step === 4 ? Infinity : -1, ballX: match.ballX };
}

/**
 * One decor tick of the arena's extra. Its breaks come from the local fx rng, never from the scenery plan, which stays the same on
 * both devices of an online match. `free` says whether nothing else is on its way for so many ticks: an extra waits for such a gap,
 * so it neither shares the scene nor takes the place of a planned visitor.
 */
export function updateExtra(st: FxState, rng: Rng, { arena, reducedMotion, match }: ExtraEnv, free: (ticks: number) => boolean): void {
  const def = defIn(arena);
  if (!def || !match) { st.extra = null; return; }
  if (st.extra?.id !== def.id || st.extra.match !== match.identity) st.extra = begin(def, match);
  const e = st.extra;
  e.ballX = match.ballX;
  if (e.tap >= 0 && ++e.tap >= def.tapSeconds * EXTRA_TICKS_PER_SECOND) e.tap = -1;
  const goal = Math.max(flowerStep(match), e.step);
  e.step = reducedMotion ? goal : Math.min(goal, e.step + GROWTH);
  if (e.step === 4) e.opened++;
  if (!def.seconds) return;
  const length = def.seconds * EXTRA_TICKS_PER_SECOND;
  if (e.turn >= 0) {
    if (!reducedMotion && (stopped(e) || ++e.turn < e.end)) return;
    if (e.turn >= WALK_END) e.turns++;   // a cat that never walked lies down where it was
    e.turn = -1; e.wait = Math.round(EXTRA_TICKS_PER_SECOND * rnd(rng, ...EXTRA_BREAK_SECONDS));
  } else if (e.wait > 0) e.wait--;
  else if (!reducedMotion && free(length)) { e.turn = 0; e.end = length; }
}

/** The plan brings something during a turn, which only a jump of the match tick can do: the turn ends now, after the walk at the latest. */
export function leaveScene(st: FxState): void {
  const e = st.extra;
  if (e && e.turn >= 0) e.end = Math.min(e.end, e.turn < WALK_START ? e.turn : Math.max(e.turn, WALK_END));
}

/** A tap on the figure. False while the answer to the last one still runs. */
export function tapExtra(st: FxState): boolean {
  if (!st.extra || st.extra.tap >= 0) return false;
  st.extra.tap = 0;
  return true;
}
