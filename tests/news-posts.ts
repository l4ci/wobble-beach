import { readFileSync } from 'node:fs';
import { NEWS, newsTextFromFile, type NewsEntry, type NewsText } from '../src/data/news';

/** A post with its texts. The game fetches each text when its post is shown (#2089); specs read the files directly. */
export type NewsPost = NewsEntry & { de: NewsText; en: NewsText };

/** Text of post `id` in `lang`, as stored in `src/data/news/<id>.<lang>.json`. */
export const readNewsText = (id: string, lang: string): NewsText =>
  newsTextFromFile(JSON.parse(readFileSync(new URL(`../src/data/news/${id}.${lang}.json`, import.meta.url), 'utf8')));

/** The index with every post's German and English text, in index order. */
export const NEWS_POSTS: readonly NewsPost[] = NEWS.map(entry => ({ ...entry, de: readNewsText(entry.id, 'de'), en: readNewsText(entry.id, 'en') }));
