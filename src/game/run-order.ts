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

const same = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((p, i) => p === b[i]);
const begins = (a: readonly string[], b: readonly string[]): boolean => a.length <= b.length && a.every((p, i) => p === b[i]);
/** The picks in the match before: one less, or the same ones when no bonus was left. Null for picks no run has at this step. */
function picksBefore({ step, picks }: RunPlaceOf): readonly string[] | null {
  if (picks.length === step - 1) return picks.slice(0, -1);
  return picks.length < step - 1 && !RUN_BONUS_IDS.some(id => runPicksAllowed([...picks, id])) ? picks : null;
}

/** The place of match `at` among the other tickets `all` of the profile's runs. */
export function runPlace(at: RunPlaceOf, all: readonly RunPlaceTicket[]): RunPlace {
  const { step, picks, seed } = at, before = picksBefore(at);
  if (!before) return 'refused';
  const isBefore = (t: RunPlaceTicket): boolean => t.step === step - 1 && same(t.picks, before);
  /** `wins`: how many runs may play this match; `pool`: the tickets that may have done so. */
  const decide = (wins: number, pool: readonly RunPlaceTicket[]): boolean => {
    let ended = 0, repeats = 0;
    for (const t of pool) {
      if (t.state === 'playing' || t.state === 'none') continue;
      const second = t.state === 'lost' && t.picks.includes('second') && begins(t.picks, picks);
      if (second && t.step <= step) repeats++;
      // A win, a give-up or a last loss after the same win: that win has had its match.
      else if (t.step === step && step < RUN_MAX_STEP) { const b = picksBefore(t); if (b && same(b, before)) ended++; }
    }
    return ended < wins && repeats <= wins;
  };
  const own = seed === undefined ? [] : all.filter(t => t.seed === seed);
  if (step === 1) return seed === undefined || decide(1, own) ? 'follows' : 'refused';
  if (own.some(t => isBefore(t) && t.state === 'won')) return decide(1, own) ? 'follows' : 'refused';
  // The match before names no run. One that names a run and has its own match before is no part of this count.
  const loose = seed === undefined ? all : all.filter(t => t.seed === undefined
    || !all.some(u => u.seed === t.seed && u.state === 'won' && u.step === t.step - 1 && same(u.picks, picksBefore(t) ?? [])));
  const isOpenTo = (t: RunPlaceTicket): boolean => isBefore(t) && (seed === undefined || t.seed === undefined || t.seed === seed);
  if (decide(loose.filter(t => isOpenTo(t) && t.state === 'won').length, loose)) return 'follows';
  return all.some(t => isOpenTo(t) && t.state === 'playing') ? 'waits' : 'refused';
}

/** The last match on the way to `at` that can be played, for a client whose run is ahead of the server; null when the run is over. */
export function runBackTo(at: RunPlaceOf, all: readonly RunPlaceTicket[]): number | null {
  for (let step = at.step - 1; step >= 1; step--) if (runPlace({ ...at, step, picks: at.picks.slice(0, step - 1) }, all) !== 'refused') return step;
  return null;
}
