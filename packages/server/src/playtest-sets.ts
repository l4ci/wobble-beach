import type { PlaytestMatch, PlaytestSet } from '@wobble/shared/protocol';

/** Numbers of the playtest moves as the rules of a match carry them (#3065). The store compares them and never reads them. */
export type PlaytestNumbers = PlaytestSet['numbers'];
/** One change of the active set. `accountId` is empty once the account is deleted; `name` is its public name, if it has one. */
export interface PlaytestSetChange { set: number; numbers: PlaytestNumbers; at: number; accountId: string | null; name: string | null }
export const PLAYTEST_LOG_LINES = 50;

/** The sets of numbers admins saved. A set never changes and is never deleted; the same numbers are always the same set. */
export interface PlaytestSetStore {
  /** The set new matches use. With an empty log: the standard numbers. */
  active(): Promise<PlaytestSet>;
  /** Makes these numbers the active set. `from`: the set the admin changed; null when another one is active by now. */
  save(numbers: PlaytestNumbers, from: number, accountId: string, now: number): Promise<PlaytestSet | null>;
  /** The newest changes, newest first. */
  log(): Promise<PlaytestSetChange[]>;
  /** The set with exactly these numbers. */
  find(numbers: PlaytestNumbers): Promise<number | null>;
  has(no: number): Promise<boolean>;
}

/** Finished playtest matches on one set. `set` null: version 1 of the moves, from before the sets. */
export type PlaytestSetMatches = { set: number | null } & Record<PlaytestMatch, number>;

export function memoryPlaytestSetStore(standard: PlaytestNumbers): PlaytestSetStore {
  const sets: PlaytestNumbers[] = [], changes: PlaytestSetChange[] = [];
  const same = (a: PlaytestNumbers, b: PlaytestNumbers): boolean => Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => a[k] === b[k]);
  const numberOf = (numbers: PlaytestNumbers): number => sets.findIndex(s => same(s, numbers)) + 1;
  const ensure = (numbers: PlaytestNumbers): PlaytestSet => { const no = numberOf(numbers) || sets.push({ ...numbers }); return { no, numbers: sets[no - 1]! }; };
  const active = (): PlaytestSet => { const last = changes[0]; return last ? { no: last.set, numbers: last.numbers } : ensure(standard); };
  return {
    active: () => Promise.resolve(active()),
    save(numbers, from, accountId, now) {
      const old = active();
      if (old.no !== from) return Promise.resolve(null);
      const set = ensure(numbers);
      if (set.no !== old.no) changes.unshift({ set: set.no, numbers: set.numbers, at: now, accountId, name: null });
      return Promise.resolve(set);
    },
    log: () => Promise.resolve(changes.slice(0, PLAYTEST_LOG_LINES)),
    find: numbers => Promise.resolve(numberOf(numbers) || null),
    has: no => Promise.resolve(no > 0 && no <= sets.length),
  };
}
