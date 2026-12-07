import { fallbackValue } from '../i18n/registry.ts';
/**
 * News and changelog types and helpers (#509) without the posts: the menu's unread badge and the routes import this, and the
 * posts in `news.ts` load with the news screen (#2089).
 */
export interface NewsText { headline: string; extract: string; body: string }
export interface NewsEntry {
  /** Stable slug (`[a-z0-9-]`): the URL fragment `#/news/<id>` and the per-device read state key. */
  id: string;
  /** Day of the post, `YYYY-MM-DD` (UTC). */
  date: string;
  de: NewsText;
  en: NewsText;
}

/** Future UI languages use English posts until their own news exists. */
export function newsText(entry: { de: NewsText; en?: NewsText }, lang: string): NewsText {
  return fallbackValue(lang, code => (entry as Partial<Record<string, NewsText>>)[code])!;
}

export const UNREAD_WINDOW_DAYS = 7;
const DAY_MS = 86_400_000;

/** Newest first; entries of the same day keep "later listed = newer". Pure copy. */
export function newestFirst(entries: readonly NewsEntry[]): NewsEntry[] {
  return entries.map((entry, index) => ({ entry, index }))
    .sort((a, b) => (a.entry.date === b.entry.date ? b.index - a.index : a.entry.date < b.entry.date ? 1 : -1))
    .map(x => x.entry);
}

/** Posted within the last 7 whole days (UTC days) of `now` (epoch ms, injected: this module has no clock). */
const isRecent = (entry: NewsEntry, now: number): boolean => now - Date.parse(`${entry.date}T00:00:00Z`) < UNREAD_WINDOW_DAYS * DAY_MS;

/** Unopened entries since the previous visit's UTC day; without a previous visit, use the guest's 7-day window. */
export function unreadCount(entries: readonly NewsEntry[], read: readonly string[], now: number, previousVisit?: string): number {
  const seen = new Set(read);
  const since = previousVisit === undefined ? null : Math.floor(Date.parse(previousVisit) / DAY_MS) * DAY_MS;
  return entries.filter(e => !seen.has(e.id) && (since === null ? isRecent(e, now) : Date.parse(`${e.date}T00:00:00Z`) >= since)).length;
}

/** Date order: `prev` is the next older entry, `next` the next newer one; `null` at the ends or for an unknown id. */
export function neighbours(entries: readonly NewsEntry[], id: string): { prev: NewsEntry | null; next: NewsEntry | null } {
  const order = newestFirst(entries), i = order.findIndex(e => e.id === id);
  return i < 0 ? { prev: null, next: null } : { prev: order[i + 1] ?? null, next: order[i - 1] ?? null };
}

/** `/news/<id>` (the URL fragment `#/news/<id>`) → id, or `null` for every other shape. */
export function newsIdFromPath(path: string): string | null {
  const m = /^\/news\/([a-z0-9-]+)$/.exec(path);
  return m ? m[1] : null;
}
