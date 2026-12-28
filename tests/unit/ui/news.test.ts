import { afterEach, expect, it, vi } from 'vitest';
import { mountNews, type NewsPorts, type NewsTexts } from '../../../src/ui/screens/news';
import { NEWS, newestFirst, PLAYTEST_NEWS_ID, type NewsText } from '../../../src/data/news';
import { stubDom } from '../../support/dom-stub';
import { stubDocument } from './fake-dom';

afterEach(() => vi.unstubAllGlobals());
const text = (id: string, lang: string): NewsText => ({ headline: `${id} ${lang}`, extract: '', body: `Body of ${id}.` });
/** Texts at once unless a spec holds them. */
const atOnce: NewsTexts = (id, lang, then) => { then(text(id, lang)); };
function mount(texts: NewsTexts = atOnce, playtest?: object) {
  const d = stubDom();
  stubDocument({ ...(document as object), activeElement: null, getElementById: d.get });
  const scrollTo = vi.fn();
  (d.get('m-news') as unknown as { scrollTo: typeof scrollTo }).scrollTo = scrollTo;
  const show = vi.fn(), to = vi.fn(), saveSettings = vi.fn(), render = vi.fn(), secret = vi.fn(), openPlaytest = vi.fn(), newsRead: string[] = [];
  const session = { newsRead, profile: { id: 'p1' }, stats: {} } as unknown as NewsPorts['session'];
  const ctx: NewsPorts = { router: { show }, home: { to }, actions: { saveSettings, secret, openPlaytest }, screens: { mainMenu: { render } as never }, session, playtest };
  return { d, scrollTo, show, to, saveSettings, render, secret, openPlaytest, newsRead, session, screen: mountNews(d.root, ctx, texts) };
}

it('opens the newest entry, marks it read and refreshes the badge', () => {
  const m = mount(), newest = newestFirst(NEWS)[0]!;
  expect(m.screen.open()).toBe(true);
  expect(m.show).toHaveBeenCalledWith('m-news');
  expect(m.newsRead).toEqual([newest.id]);
  expect(m.saveSettings).toHaveBeenCalledTimes(1); expect(m.render).toHaveBeenCalledTimes(1);
});
it('does not save again for an entry that is already read', () => {
  const m = mount(), newest = newestFirst(NEWS)[0]!;
  m.newsRead.push(newest.id);
  m.screen.open(newest.id);
  expect(m.saveSettings).not.toHaveBeenCalled(); expect(m.render).not.toHaveBeenCalled();
});
it('an unknown id opens nothing', () => {
  const m = mount();
  expect(m.screen.open('no-such-entry')).toBe(false);
  expect(m.show).not.toHaveBeenCalled(); expect(m.newsRead).toEqual([]);
});
it('close returns to the start card', () => {
  const m = mount();
  m.d.get('m-news-back').fire('click');
  expect(m.to).toHaveBeenCalledExactlyOnceWith('m-step1');
});
it('opening and paging reset the card scroll to the top', () => {
  const m = mount(), older = newestFirst(NEWS)[1];
  m.screen.open();
  expect(m.scrollTo).toHaveBeenCalledTimes(1); expect(m.scrollTo).toHaveBeenLastCalledWith(0, 0);
  if (older) { m.d.get('m-news-prev').fire('click'); expect(m.scrollTo).toHaveBeenCalledTimes(2); }
});

it('opening a post bumps the hidden newsreader counter once per profile (#940)', () => {
  const m = mount();
  m.screen.open();
  expect(m.secret).toHaveBeenCalledWith('newsread');
  const seen = mount(); (seen.session.stats as Record<string, unknown>).p1 = { secret: { newsread: 1 } };
  seen.screen.open();
  expect(seen.secret).not.toHaveBeenCalled();
});
it('an unknown id or a missing profile bumps nothing (#940)', () => {
  const m = mount(); m.screen.open('no-such-entry');
  expect(m.secret).not.toHaveBeenCalled();
  const none = mount(); (none.session as { profile: unknown }).profile = null; none.screen.open();
  expect(none.secret).not.toHaveBeenCalled();
});

// #2089: each post's text is fetched when the post is shown, in the shown language only.
function heldTexts() {
  const asked: { id: string; lang: string; then: (t: NewsText) => void }[] = [];
  const texts: NewsTexts = (id, lang, then) => { asked.push({ id, lang, then }); };
  const arrive = (i: number) => { const a = asked[i]; a.then(text(a.id, a.lang)); };
  return { asked, texts, arrive };
}
it('keeps the menu on show until the post text arrived, and asks for the shown language only (#2089)', () => {
  const held = heldTexts(), m = mount(held.texts), newest = newestFirst(NEWS)[0]!;
  expect(m.screen.open()).toBe(true);
  expect(held.asked.map(a => [a.id, a.lang])).toEqual([[newest.id, 'de']]);
  expect(m.show).not.toHaveBeenCalled(); expect(m.newsRead).toEqual([]);
  held.arrive(0);
  expect(m.show).toHaveBeenCalledExactlyOnceWith('m-news');
  expect(m.d.get('m-news-headline').textContent).toBe(`${newest.id} de`);
  expect(m.newsRead).toEqual([newest.id]);
});
it('paging keeps the shown post until the next one arrived; only the last post asked for is shown (#2089)', () => {
  const held = heldTexts(), m = mount(held.texts), [newest, older, oldest] = newestFirst(NEWS);
  m.screen.open(); held.arrive(0);
  m.d.get('m-news').hidden = false;   // the router stub does not show it
  m.d.get('m-news-prev').fire('click');
  expect(m.d.get('m-news-headline').textContent).toBe(`${newest.id} de`);
  expect(m.screen.current()).toBe(newest.id);
  held.arrive(1);
  m.d.get('m-news-prev').fire('click');
  m.d.get('m-news-next').fire('click');   // the reader changes their mind before the older post arrived
  held.arrive(3); held.arrive(2);
  expect(held.asked.map(a => a.id)).toEqual([newest.id, older.id, oldest.id, newest.id]);
  expect(m.d.get('m-news-headline').textContent).toBe(`${newest.id} de`);
  expect(m.screen.current()).toBe(newest.id);
});

// #3082: the invitation to the running playtest stands above the post.
it('shows the playtest entry only while a playtest runs, and it opens the playtest from the post on show', () => {
  expect((mount(), document.getElementById('m-news-playtest')!.hidden)).toBe(true);
  const m = mount(atOnce, {}), [, older] = newestFirst(NEWS);
  expect(m.d.get('m-news-playtest').hidden).toBe(false);
  m.screen.open(older.id);
  m.d.get('m-news-playtest').fire('click');
  expect(m.openPlaytest).toHaveBeenCalledExactlyOnceWith(older.id);
});
it('opening the news once marks the playtest read with the post, in one save', () => {
  const m = mount(atOnce, {}), [newest, older] = newestFirst(NEWS);
  m.screen.open();
  expect(m.newsRead).toEqual([newest.id, PLAYTEST_NEWS_ID]);
  expect(m.saveSettings).toHaveBeenCalledTimes(1); expect(m.render).toHaveBeenCalledTimes(1);
  m.screen.open(older.id);
  expect(m.newsRead).toEqual([newest.id, PLAYTEST_NEWS_ID, older.id]);
});
