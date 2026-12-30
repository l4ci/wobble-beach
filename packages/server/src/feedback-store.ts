import { ADMIN_FEEDBACK_PAGE, FEEDBACK_RATINGS, REPLAY_BODY_BYTES, type AdminFeedbackMessage, type AdminFeedbackRatings, type FeedbackKind, type FeedbackMessage } from '@wobble/shared/protocol';

/** Days a message and its replay stay; the privacy policy names this number. */
export const FEEDBACK_KEEP_DAYS = 180;
export const FEEDBACK_PURGE_INTERVAL_MS = 60 * 60 * 1000;
export interface FeedbackLimits {
  /** Messages in total; a new one beyond it is refused. */
  rows: number;
  /** Bytes of all kept replays; beyond it the oldest replays go, their reports stay. */
  replayBytes: number;
}
export const FEEDBACK_LIMITS: FeedbackLimits = { rows: 50_000, replayBytes: 200 * 1024 * 1024 };
export const feedbackCutoff = (now: number): number => now - FEEDBACK_KEEP_DAYS * 86_400_000;

export type FeedbackPosition = { at: number; id: string } | null;
/** `sender` holds the account alone: the memory store knows no name. */
export type FeedbackRow = Omit<AdminFeedbackMessage, 'at'> & { at: number };
export interface FeedbackStore {
  /**
   * Stores a message once per id. `accountId` null: without a sender. `keepReplay` false stores a report without its replay.
   * `full`: nothing is stored. `no-account`: the account is gone.
   */
  save(message: FeedbackMessage, accountId: string | null, now: number, keepReplay?: boolean): Promise<{ replay: boolean } | 'full' | 'no-account'>;
  ratings(): Promise<Pick<AdminFeedbackRatings, 'counts' | 'weeks'>>;
  /** Messages with a text, newest first, after `from`: at most `limit`. */
  page(kind: FeedbackKind, from: FeedbackPosition, limit?: number): Promise<FeedbackRow[]>;
  replay(id: string): Promise<{ body: unknown } | null>;
  /** Deletes messages past their days; answers how many. */
  purge(now: number): Promise<number>;
  /** Called inside the account deletion. */
  deleteAllForAccount(accountId: string): Promise<void>;
}

/** The size of a sent replay, and whether one alone is small enough to be kept. */
export function replaySize(message: FeedbackMessage): { bytes: number; fits: boolean } {
  const bytes = message.kind === 'bug' && message.replay ? Buffer.byteLength(JSON.stringify(message.replay)) : 0;
  return { bytes, fits: bytes > 0 && bytes <= REPLAY_BODY_BYTES };
}
/** The text to store: none when it is blank. One rule for both stores, because PostgreSQL has another idea of white space. */
export const storedText = (message: FeedbackMessage): string => message.text.trim() ? message.text : '';
/** The Monday of the week, UTC. */
const weekOf = (at: number): string => { const d = new Date(at); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - (d.getUTCDay() + 6) % 7)).toISOString().slice(0, 10); };

export function memoryFeedbackStore(nameOf: (accountId: string) => string | null = () => null, limits = FEEDBACK_LIMITS): FeedbackStore {
  interface Stored { message: FeedbackMessage; accountId: string | null; at: number; bytes: number; replay: string | null }
  const rows = new Map<string, Stored>();
  const newest = (): Stored[] => [...rows.values()].sort((a, b) => b.at - a.at || (a.message.id < b.message.id ? 1 : -1));
  return {
    save(message, accountId, now, keepReplay = true) {
      const old = rows.get(message.id);
      if (old) return Promise.resolve({ replay: old.replay !== null });
      if (rows.size >= limits.rows) return Promise.resolve('full');
      const { bytes, fits } = replaySize(message);
      rows.set(message.id, { message, accountId, at: now, bytes, replay: keepReplay && fits && message.kind === 'bug' ? JSON.stringify(message.replay) : null });
      let total = 0;
      for (const row of newest()) if (row.replay !== null && (total += row.bytes) > limits.replayBytes) row.replay = null;
      return Promise.resolve({ replay: rows.get(message.id)!.replay !== null });
    },
    ratings() {
      const counts = FEEDBACK_RATINGS.map(() => 0), weeks = new Map<string, { week: string; count: number; sum: number }>();
      for (const { message, at } of rows.values()) {
        if (message.kind !== 'feedback' || message.rating === null) continue;
        counts[message.rating - 1]!++;
        const week = weekOf(at), w = weeks.get(week) ?? { week, count: 0, sum: 0 };
        w.count++; w.sum += message.rating; weeks.set(week, w);
      }
      return Promise.resolve({ counts, weeks: [...weeks.values()].sort((a, b) => a.week < b.week ? -1 : 1) });
    },
    page(kind, from, limit = ADMIN_FEEDBACK_PAGE + 1) {
      return Promise.resolve(newest().filter(r => r.message.kind === kind && storedText(r.message) && (!from || r.at < from.at || (r.at === from.at && r.message.id < from.id))).slice(0, limit)
        .map(({ message: m, accountId, at, bytes, replay }): FeedbackRow => ({ id: m.id, at, text: m.text, sender: accountId === null ? null : { accountId, name: nameOf(accountId) },
          ...(m.kind === 'bug' ? { rating: null, tech: m.tech, replay: replay !== null ? 'kept' : bytes ? 'dropped' : 'none' } : { rating: m.rating }) })));
    },
    replay(id) { const text = rows.get(id)?.replay ?? null; return Promise.resolve(text === null ? null : { body: JSON.parse(text) as unknown }); },
    purge(now) {
      const before = rows.size;
      for (const [id, r] of rows) if (r.at < feedbackCutoff(now)) rows.delete(id);
      return Promise.resolve(before - rows.size);
    },
    deleteAllForAccount(accountId) { for (const [id, r] of rows) if (r.accountId === accountId) rows.delete(id); return Promise.resolve(); },
  };
}

/** Purges once now and then every hour, also while the form is switched off. Returns the stop function. */
export function startFeedbackPurge(store: Pick<FeedbackStore, 'purge'>, now: () => number = Date.now, onError: (error: unknown) => void = console.error): () => void {
  const run = (): void => { void store.purge(now()).catch(onError); };
  run();
  const timer = setInterval(run, FEEDBACK_PURGE_INTERVAL_MS);
  timer.unref();
  return () => clearInterval(timer);
}
