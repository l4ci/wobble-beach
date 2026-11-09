import { afterEach, expect, it, vi } from 'vitest';
import { mountNews, type NewsPorts } from '../../../src/ui/screens/news';
import { NEWS, newestFirst } from '../../../src/data/news';
import { stubDom } from '../../support/dom-stub';

afterEach(() => vi.unstubAllGlobals());
function mount() {
  const d = stubDom();
  vi.stubGlobal('document', { ...(document as object), activeElement: null, getElementById: d.get });
  const show = vi.fn(), saveSettings = vi.fn(), render = vi.fn(), newsRead: string[] = [];
  const ctx = { router: { show }, actions: { saveSettings }, screens: { mainMenu: { render } }, session: { newsRead } } as unknown as NewsPorts;
  return { d, show, saveSettings, render, newsRead, screen: mountNews(d.root, ctx) };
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
