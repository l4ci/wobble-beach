import { RUN_MAX_STEP, RUN_OFFER_SIZE, runLeft, type RunBonusId, type RunCard } from '../config/run-bonuses';

/**
 * The order of the matches in a Bonus Run (#3118), read from the tickets the server keeps: a match counts only as the next one of
 * its run. `seed` names the run. A ticket without it is from a client before #3118, or was issued by an older server; its place then
 * follows from step and picks alone.
 */
export interface RunPlaceOf { readonly step: number; readonly picks: readonly string[]; readonly seed?: number; /** The card the match pays (#3093). */ readonly card?: RunCard }
/** `playing`: started, its log may still come. `none`: no log can come, or the match never started. */
export interface RunPlaceTicket extends RunPlaceOf { readonly state: 'won' | 'lost' | 'gaveUp' | 'playing' | 'none' }
/** `waits`: the match before is not decided yet. */
export type RunPlace = 'follows' | 'waits' | 'refused';

/** Whether a win could give something else than a bonus: too few were left to fill the choice. */
const fewLeft = (picks: readonly string[]): boolean => runLeft(picks as RunBonusId[]).length < RUN_OFFER_SIZE;
/**
 * The picks the match before can have had: one less after a bonus, the same ones after a card (#3093), in the match of the Second
 * Chance after a card, and for clients that got no choice once no bonus was left. Empty for picks no run has at this step.
 */
function picksBefore({ step, picks, card }: RunPlaceOf): (readonly string[])[] {
  const before = picks.slice(0, -1), full = picks.length === step - 1;
  if (full) return card ? [] : [before];
  if (picks.length >= step || !fewLeft(picks)) return [];
  return !card && picks.length > 0 && fewLeft(before) ? [before, picks] : [picks];
}

/** An open place for one match. `used`: the run has had its Second Chance. */
interface Place { readonly seed: number | undefined; readonly used: boolean; /** Opened again by the Second Chance: the lost match paid the card. */ readonly again?: true; taken?: boolean }
/** Match `step` after a match with the picks `before`: the same for each run that has come this far with them. */
const placeKey = (step: number, before: readonly string[]): string => `${step}|${before.join()}`;
const top = (places: Place[] | undefined): Place | undefined => { while (places?.at(-1)?.taken) places.pop(); return places?.at(-1); };

/** The open places of one key, the latest first. */
function placePool() {
  const all: Place[] = [], bySeed = new Map<number | undefined, Place[]>();
  return {
    add(p: Place): void { all.push(p); const own = bySeed.get(p.seed); if (own) own.push(p); else bySeed.set(p.seed, [p]); },
    /** One of the same run, else one that names no run. Only a match that names no run may take any other. A match with a card takes none that is open again. */
    find(seed: number | undefined, card: boolean): Place | undefined {
      const last = (places: Place[] | undefined): Place | undefined => card ? places?.filter(p => !p.taken && !p.again).at(-1) : top(places);
      return last(bySeed.get(seed)) ?? last(bySeed.get(undefined)) ?? (seed === undefined ? last(all) : undefined);
    },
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
  /** The open place that match `at` takes. */
  function find(at: RunPlaceOf): { key: string; place: Place } | null {
    for (const before of picksBefore(at)) {
      const key = placeKey(at.step, before), place = pools.get(key)?.find(at.seed, at.card !== undefined);
      if (place) return { key, place };
    }
    return null;
  }
  for (const { step, picks, seed, card, state } of all) {
    if (state === 'none') continue;
    known = Math.max(known, step);
    const next = placeKey(Math.min(step + 1, RUN_MAX_STEP), picks);
    if (state === 'playing') { const seeds = playing.get(next); if (seeds) seeds.add(seed); else playing.set(next, new Set([seed])); continue; }
    const open = find({ step, picks, seed, card }), place = open?.place;
    if (step === 1 && seed !== undefined) started.add(seed);
    if (place) place.taken = true;
    if (state === 'won') add(next, { seed, used: place?.used ?? false });
    else if (state === 'lost' && open && place && !place.used && picks.includes('second')) add(open.key, { seed: seed ?? place.seed, used: true, again: true });
  }
  const placeOf = (at: RunPlaceOf): RunPlace => {
    const { step, seed } = at, before = picksBefore(at);
    if (!before.length) return 'refused';
    if (step === 1) return seed === undefined || !started.has(seed) ? 'follows' : 'refused';
    if (find(at)) return 'follows';
    return before.some(picks => { const seeds = playing.get(placeKey(step, picks)); return seeds && (seed === undefined || seeds.has(seed) || seeds.has(undefined)); }) ? 'waits' : 'refused';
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
    // Cards taken on the way leave fewer bonuses than wins, and the request does not say when: every number of them can be the one here.
    for (let n = Math.min(step - 1, at.picks.length); n >= 0; n--) {
      const picks = at.picks.slice(0, n);
      if (n < step - 1 && !fewLeft(picks)) break;
      const place = placeOf({ step, picks, ...(at.seed === undefined ? {} : { seed: at.seed }) });
      if (place === 'follows') return step;
      if (place === 'waits') waiting ??= step;
    }
  }
  return waiting;
}
