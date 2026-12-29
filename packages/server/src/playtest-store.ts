import type { PlaytestVoteMessage } from '@wobble/shared/protocol';

/** Days a vote stays after its last change; the privacy policy names this number. */
export const PLAYTEST_KEEP_DAYS = 90;
export const PLAYTEST_PURGE_INTERVAL_MS = 60 * 60 * 1000;
/** A total limit. */
export const PLAYTEST_MAX_ROWS = 50_000;
export const playtestCutoff = (now: number): number => now - PLAYTEST_KEEP_DAYS * 86_400_000;

/** A stored vote as the maintainer reads it: without the number of the device. `old`: the device has a newer vote, on another set of numbers (#3065). */
export type PlaytestRow = Omit<PlaytestVoteMessage, 'id'> & { at: number; old?: true };
export interface PlaytestStore {
  /** Replaces what this number stored for the same set (#3065); an empty opinion deletes its votes on every set. False: the store is full and the vote is new. */
  save(vote: PlaytestVoteMessage, now: number): Promise<boolean>;
  /** Newest first, in the same order each time. */
  all(): Promise<PlaytestRow[]>;
  /** Deletes votes past their days; answers how many. */
  purge(now: number): Promise<number>;
}
export const isEmptyVote = (v: PlaytestVoteMessage): boolean => Object.keys(v.votes).length === 0 && v.comment.trim() === '';

export function memoryPlaytestStore(maxRows = PLAYTEST_MAX_ROWS): PlaytestStore {
  /** By device number, then by set; 0 stands for the votes from before the sets. */
  const devices = new Map<string, Map<number, PlaytestRow>>();
  const size = (): number => [...devices.values()].reduce((n, sets) => n + sets.size, 0);
  return {
    save({ id, ...vote }, now) {
      if (isEmptyVote({ id, ...vote })) { devices.delete(id); return Promise.resolve(true); }
      const sets = devices.get(id) ?? new Map<number, PlaytestRow>(), set = vote.set ?? 0;
      if (!sets.has(set) && size() >= maxRows) return Promise.resolve(false);
      devices.set(id, sets.set(set, { ...vote, votes: { ...vote.votes }, at: now }));
      return Promise.resolve(true);
    },
    all() {
      const newest = (a: PlaytestRow, b: PlaytestRow): number => b.at - a.at || (b.set ?? 0) - (a.set ?? 0);
      return Promise.resolve([...devices.values()].flatMap(sets => [...sets.values()].sort(newest).map((r, i): PlaytestRow => i ? { ...r, old: true } : r)).sort(newest));
    },
    purge(now) {
      const before = size();
      for (const sets of devices.values()) for (const [set, r] of sets) if (r.at < playtestCutoff(now)) sets.delete(set);
      return Promise.resolve(before - size());
    },
  };
}

/** Purges once now and then every hour, also while the votes are switched off. Returns the stop function. */
export function startPlaytestPurge(store: Pick<PlaytestStore, 'purge'>, now: () => number = Date.now, onError: (error: unknown) => void = console.error): () => void {
  const run = (): void => { void store.purge(now()).catch(onError); };
  run();
  const timer = setInterval(run, PLAYTEST_PURGE_INTERVAL_MS);
  timer.unref();
  return () => clearInterval(timer);
}
