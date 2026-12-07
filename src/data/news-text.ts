import { newsTextFromFile, type NewsText, type NewsTextFile } from './news';

/** One chunk per post and language (#2089): the build fetches a file only when its post is shown. */
const FILES = import.meta.glob<NewsTextFile>('./news/*.json', { import: 'default' });

/** Path of a post's text file, relative to this module; `null` when that post has no text in `lang`. */
export function newsTextPath(id: string, lang: string): string | null {
  const path = `./news/${id}.${lang}.json`;
  return path in FILES ? path : null;
}

/** Fetches the text of post `id` in `lang` (pick `lang` with `newsLang`). */
export async function loadNewsText(id: string, lang: string): Promise<NewsText> {
  const path = newsTextPath(id, lang);
  if (!path) throw new Error(`news post ${id} has no text in ${lang}`);
  return newsTextFromFile(await FILES[path]());
}
