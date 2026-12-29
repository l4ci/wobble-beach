import { RUN_BONUS_IDS, RUN_MAX_STEP, runPicksAllowed } from '../config/run-bonuses';

/**
 * The order of the matches in a Bonus Run (#3118), read from the tickets the server keeps: a match counts only as the next one of
 * its run. `seed` names the run. A ticket without it is from a client before #3118, or was issued by an older server; its place then
 * follows from step and picks alone.
 */
export interface RunPlaceOf { readonly step: number; readonly picks: readonly string[]; readonly seed?: number }
/** `playing`: started, its log may still come. `none`: no log can come, or the match never started. */
export interface RunPlaceTicket extends RunPlaceOf { readonly state: 'won' | 'lost' | 'gaveUp' | 'playing' | 'none' }
/** `waits`: the match before is not decided yet. */
export type RunPlace = 'follows' | 'waits' | 'refused';

/** The picks in the match before: one less, or the same ones when no bonus was left. Null for picks no run has at this step. */
function picksBefore({ step, picks }: RunPlaceOf): readonly string[] | null {
  if (picks.length === step - 1) return picks.slice(0, -1);
  return picks.length < step - 1 && !RUN_BONUS_IDS.some(id => runPicksAllowed([...picks, id])) ? picks : null;
}

/** An open place for one match. `used`: the run has had its Second Chance. */
interface Place { readonly seed: number | undefined; readonly used: boolean; taken?: boolean }
/** Match `step` after a match with the picks `before`: the same for each run that has come this far with them. */
const placeKey = (step: number, before: readonly string[]): string => `${step}|${before.join()}`;
const top = (places: Place[] | undefined): Place | undefined => { while (places?.at(-1)?.taken) places.pop(); return places?.at(-1); };

/** The open places of one key, the latest first. */
function placePool() {
  const all: Place[] = [], bySeed = new Map<number | undefined, Place[]>();
  return {
    add(p: Place): void { all.push(p); const own = bySeed.get(p.seed); if (own) own.push(p); else bySeed.set(p.seed, [p]); },
    /** One of the same run, else one that names no run. Only a match that names no run may take any other. */
    find: (seed: number | undefined): Place | undefined => top(bySeed.get(seed)) ?? top(bySeed.get(undefined)) ?? (seed === undefined ? top(all) : undefined),
  };
}

/**
 * Reads the tickets once, in the order of their settlement. A win opens one place for the next match, and each result takes one. A
 * result without a place takes none: the match before it had no ticket. The Second Chance opens the place of a lost match again, once.
 */
function readRuns(all: readonly RunPlaceTicket[]) {
  const pools = new Map<string, ReturnType<typeof placePool>>(), started = new Set<number>(), playing = new Map<string, Set<number | undefined>>();
  let known = 0;
  const add = (key: string, place: Place): void => { let pool = pools.get(key); if (!pool) pools.set(key, pool = placePool()); pool.add(place); };
  for (const { step, picks, seed, state } of all) {
    if (state === 'none') continue;
    known = Math.max(known, step);
    const next = placeKey(Math.min(step + 1, RUN_MAX_STEP), picks);
    if (state === 'playing') { const seeds = playing.get(next); if (seeds) seeds.add(seed); else playing.set(next, new Set([seed])); continue; }
    const before = picksBefore({ step, picks }), key = before && placeKey(step, before), place = key === null ? undefined : pools.get(key)?.find(seed);
    if (step === 1 && seed !== undefined) started.add(seed);
    if (place) place.taken = true;
    if (state === 'won') add(next, { seed, used: place?.used ?? false });
    else if (state === 'lost' && key !== null && place && !place.used && picks.includes('second')) add(key, { seed: seed ?? place.seed, used: true });
  }
  const placeOf = ({ step, picks, seed }: RunPlaceOf): RunPlace => {
    const before = picksBefore({ step, picks });
    if (!before) return 'refused';
    if (step === 1) return seed === undefined || !started.has(seed) ? 'follows' : 'refused';
    const key = placeKey(step, before), seeds = playing.get(key);
    if (pools.get(key)?.find(seed)) return 'follows';
    return seeds && (seed === undefined || seeds.has(seed) || seeds.has(undefined)) ? 'waits' : 'refused';
  };
  return { placeOf, known };
}

/** The place of match `at` among the other tickets `all` of the profile's runs, in the order of their settlement. */
export const runPlace = (at: RunPlaceOf, all: readonly RunPlaceTicket[]): RunPlace => readRuns(all).placeOf(at);

/**
 * The last match on the way to `at` that can be played now, for a client whose run is ahead of the server; without one, the last that
 * waits for the match before it. Null when the run is over.
 */
export function runBackTo(at: RunPlaceOf, all: readonly RunPlaceTicket[]): number | null {
  const { placeOf, known } = readRuns(all);
  let waiting: number | null = null;
  for (let step = Math.min(at.step - 1, known + 1); step >= 1; step--) {
    const place = placeOf({ ...at, step, picks: at.picks.slice(0, step - 1) });
    if (place === 'follows') return step;
    if (place === 'waits') waiting ??= step;
  }
  return waiting;
}
