import { fallbackValue } from '../i18n/registry.ts';
/**
 * News and changelog posts (#509): this index holds what the menu's unread badge, the routes and the pager need. The texts
 * (Markdown-subset, rendered by `ui/markdown`) live in `news/<id>.<lang>.json`, one file per post and language, and load
 * only when their post is shown (#2089, `news-text.ts`).
 */
export interface NewsText { headline: string; extract: string; body: string }
/** A text file as stored: the body is kept as lines so a post reads and diffs line by line. */
export interface NewsTextFile { headline: string; extract: string; body: readonly string[] }
export const newsTextFromFile = (file: NewsTextFile): NewsText => ({ headline: file.headline, extract: file.extract, body: file.body.join('\n') });

export interface NewsEntry {
  /** Stable slug (`[a-z0-9-]`): the URL fragment `#/news/<id>` and the per-device read state key. */
  id: string;
  /** Day of the post, `YYYY-MM-DD` (UTC). */
  date: string;
  /** Languages with a text file `news/<id>.<lang>.json` (a unit test keeps both in step). */
  langs: readonly string[];
}

/** The language whose text a post shows: the UI language, else the usual fallback (future UI languages read English). */
export function newsLang(entry: Pick<NewsEntry, 'langs'>, lang: string): string {
  return fallbackValue(lang, code => (entry.langs.includes(code) ? code : undefined))!;
}

/**
 * Append new posts at the end (oldest first). `pnpm news:draft --write` inserts before the marker and writes the text files.
 * Entries of the same day: the later-listed one counts as newer.
 */
export const NEWS: readonly NewsEntry[] = [
  { id: 'hello-world', date: '2026-11-09', langs: ['de', 'en'] },
  { id: 'v0-11-0', date: '2026-11-09', langs: ['de', 'en'] },
  { id: 'v0-12-0', date: '2026-11-10', langs: ['de', 'en'] },
  { id: 'v0-13-0', date: '2026-11-11', langs: ['de', 'en'] },
  { id: 'v0-14-0', date: '2026-11-13', langs: ['de', 'en'] },
  { id: 'v0-15-0', date: '2026-11-15', langs: ['de', 'en'] },
  { id: 'v0-16-0', date: '2026-11-19', langs: ['de', 'en'] },
  { id: 'gold-moves-to-server', date: '2026-11-19', langs: ['de', 'en'] },
  { id: 'v0-17-0', date: '2026-11-21', langs: ['de', 'en'] },
  { id: 'v0-18-0', date: '2026-11-24', langs: ['de', 'en'] },
  { id: 'v0-19-0', date: '2026-11-26', langs: ['de', 'en'] },
  { id: 'v0-20-0', date: '2026-11-27', langs: ['de', 'en'] },
  { id: 'v0-21-0', date: '2026-11-28', langs: ['de', 'en'] },
  { id: 'v0-22-0', date: '2026-11-28', langs: ['de', 'en'] },
  { id: 'v0-23-0', date: '2026-12-02', langs: ['de', 'en'] },
  { id: 'v0-24-0', date: '2026-12-03', langs: ['de', 'en'] },
  { id: 'v0-25-0', date: '2026-12-04', langs: ['de', 'en'] },
  { id: 'v0-26-0', date: '2026-12-05', langs: ['de', 'en'] },
  { id: 'v0-27-0', date: '2026-12-06', langs: ['de', 'en'] },
  { id: 'v0-28-0', date: '2026-12-07', langs: ['de', 'en'] },
  { id: 'v0-29-0', date: '2026-12-10', langs: ['de', 'en'] },
  { id: 'v0-30-0', date: '2026-12-12', langs: ['de', 'en'] },
  { id: 'v0-30-1', date: '2026-12-14', langs: ['de', 'en'] },
  { id: 'v0-30-2', date: '2026-12-14', langs: ['de', 'en'] },
  { id: 'v0-30-3', date: '2026-12-16', langs: ['de', 'en'] },
  { id: 'v0-30-4', date: '2026-12-16', langs: ['de', 'en'] },
  { id: 'v0-31-0', date: '2026-12-17', langs: ['de', 'en'] },
  { id: 'v0-32-0', date: '2026-12-19', langs: ['de', 'en'] },
  { id: 'v0-33-0', date: '2026-12-22', langs: ['de', 'en'] },
  { id: 'v0-34-0', date: '2026-12-24', langs: ['de', 'en'] },
  { id: 'v0-34-1', date: '2026-12-25', langs: ['de', 'en'] },
  { id: 'v0-35-0', date: '2026-12-26', langs: ['de', 'en'] },
  { id: 'v0-36-0', date: '2026-12-26', langs: ['de', 'en'] },
  { id: 'v0-37-0', date: '2026-12-27', langs: ['de', 'en'] },
  { id: 'v0-38-0', date: '2026-12-28', langs: ['de', 'en'] },
  { id: 'v0-39-0', date: '2026-12-29', langs: ['de', 'en'] },
  { id: 'v0-40-0', date: '2026-12-30', langs: ['de', 'en'] },
  { id: 'v0-41-0', date: '2026-12-31', langs: ['de', 'en'] },
  { id: 'two-against-two', date: '2026-12-31', langs: ['de', 'en'] },
  { id: 'v0-42-0', date: '2026-12-31', langs: ['de', 'en'] },
  { id: 'v0-42-1', date: '2026-12-31', langs: ['de', 'en'] },
  { id: 'v0-43-0', date: '2027-01-02', langs: ['de', 'en'] },
  /* news:draft-insert */
];

export const UNREAD_WINDOW_DAYS = 7;
const DAY_MS = 86_400_000;

/** Newest first; entries of the same day keep "later listed = newer". Pure copy. */
export function newestFirst<T extends NewsEntry>(entries: readonly T[]): T[] {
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

/** Read mark of the running playtest (#3082), kept beside the post ids. A new playtest gets a new id, so it is unread again. */
export const PLAYTEST_NEWS_ID = 'playtest-moves';
/** The playtest entry above the posts counts as one unread item until the player has opened the news. */
export const playtestUnread = (running: boolean, read: readonly string[]): number => (running && !read.includes(PLAYTEST_NEWS_ID) ? 1 : 0);

/** Ids a new player never needs as unread (#2161): every post except the newest. */
export const newsBacklog = (entries: readonly NewsEntry[]): string[] => newestFirst(entries).slice(1).map(e => e.id);

/** Date order: `prev` is the next older entry, `next` the next newer one; `null` at the ends or for an unknown id. */
export function neighbours(entries: readonly NewsEntry[], id: string): { prev: NewsEntry | null; next: NewsEntry | null } {
  const order = newestFirst(entries), i = order.findIndex(e => e.id === id);
  return i < 0 ? { prev: null, next: null } : { prev: order[i + 1] ?? null, next: order[i - 1] ?? null };
}

/** `/news/<id>` (the URL fragment `#/news/<id>`) → id, or `null` for every other shape. */
export function newsIdFromPath(path: string): string | null {
  const m = /^\/news\/([a-z0-9-]+)$/.exec(path);
  return m ? m[1]! : null;
}
