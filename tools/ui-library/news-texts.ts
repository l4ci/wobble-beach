import { newsLang, newsTextFromFile, type NewsEntry, type NewsText, type NewsTextFile } from '../../src/data/news';
import type { NewsTexts } from '../../src/ui/screens/news';

/** Every post text at once (#2089): the catalog shows and checks real posts without the game's per-post fetch. */
const FILES = import.meta.glob<NewsTextFile>('../../src/data/news/*.json', { import: 'default', eager: true });

/** Text of post `id` in `lang`, as stored in `src/data/news/<id>.<lang>.json`. */
export const newsText = (id: string, lang: string): NewsText => newsTextFromFile(FILES[`../../src/data/news/${id}.${lang}.json`]);
/** The text the News screen shows for `entry` in UI language `lang`. */
export const shownNewsText = (entry: NewsEntry, lang: string): NewsText => newsText(entry.id, newsLang(entry, lang));

/** The screen's text port for catalog frames: real posts at once, and the synthetic posts a frame adds (keyed `<id>.<lang>`). */
export const catalogNewsTexts = (extra: ReadonlyMap<string, NewsText> = new Map()): NewsTexts =>
  (id, lang, then) => { then(extra.get(`${id}.${lang}`) ?? newsText(id, lang)); };
