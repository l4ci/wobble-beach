import { afterEach, expect, it, vi } from 'vitest';
import { mountNews, type NewsPorts } from '../../../src/ui/screens/news';
import { NEWS, newestFirst } from '../../../src/data/news';
import { stubDom } from '../../support/dom-stub';

afterEach(() => vi.unstubAllGlobals());
function mount() {
  const d = stubDom();
  vi.stubGlobal('document', { ...(document as object), activeElement: null, getElementById: d.get });
  const scrollTo = vi.fn();
  (d.get('m-news') as unknown as { closest: (sel: string) => unknown }).closest = sel => (sel === '.cardwrap' ? { scrollTo } : null);
  const show = vi.fn(), saveSettings = vi.fn(), render = vi.fn(), secret = vi.fn(), newsRead: string[] = [];
  const session = { newsRead, profile: { id: 'p1' }, stats: {} } as unknown as NewsPorts['session'];
  const ctx: NewsPorts = { router: { show }, actions: { saveSettings, secret }, screens: { mainMenu: { render } as never }, session };
  return { d, scrollTo, show, saveSettings, render, secret, newsRead, session, screen: mountNews(d.root, ctx) };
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
it('close returns to the start card and re-renders the menu', () => {
  const m = mount();
  m.d.get('m-news-back').fire('click');
  expect(m.show).toHaveBeenCalledWith('m-step1'); expect(m.render).toHaveBeenCalled();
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
