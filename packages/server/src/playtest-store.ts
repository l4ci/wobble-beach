import type { PlaytestVoteMessage } from '@wobble/shared/protocol';

/** Days a vote stays after its last change; the privacy policy names this number. */
export const PLAYTEST_KEEP_DAYS = 90;
export const PLAYTEST_PURGE_INTERVAL_MS = 60 * 60 * 1000;
/** Devices the table takes. A flood fills it to here and no further; devices that voted can still change their vote. */
export const PLAYTEST_MAX_ROWS = 50_000;
export const playtestCutoff = (now: number): number => now - PLAYTEST_KEEP_DAYS * 86_400_000;

/** A stored vote as the maintainer reads it: without the number of the device. */
export type PlaytestRow = Omit<PlaytestVoteMessage, 'id'> & { at: number };
export interface PlaytestStore {
  /** Replaces what this number stored; an empty opinion deletes it. False: the table is full and the number is new. */
  save(vote: PlaytestVoteMessage, now: number): Promise<boolean>;
  all(): Promise<PlaytestRow[]>;
  /** Deletes votes past their days; answers how many. */
  purge(now: number): Promise<number>;
}
export const isEmptyVote = (v: PlaytestVoteMessage): boolean => Object.keys(v.votes).length === 0 && v.comment.trim() === '';

export function memoryPlaytestStore(maxRows = PLAYTEST_MAX_ROWS): PlaytestStore {
  const rows = new Map<string, PlaytestRow>();
  return {
    save({ id, ...vote }, now) {
      if (isEmptyVote({ id, ...vote })) { rows.delete(id); return Promise.resolve(true); }
      if (!rows.has(id) && rows.size >= maxRows) return Promise.resolve(false);
      rows.set(id, { ...vote, votes: { ...vote.votes }, at: now });
      return Promise.resolve(true);
    },
    all: () => Promise.resolve([...rows.values()]),
    purge(now) {
      const before = rows.size;
      for (const [id, r] of rows) if (r.at < playtestCutoff(now)) rows.delete(id);
      return Promise.resolve(before - rows.size);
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
