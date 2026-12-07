import type { ScreenRegistry, SessionView, UiActions } from '../context';
import type { HomeReturn, ScreenRouter } from '../router';
import { $ } from '../dom';
import { closeButton } from '../components/close-button';
import { insertCard, type ScreenHandle } from './types';
import { NEWS_DEF } from './defs';
import { applyI18n } from '../i18n-dom';
import { getLang, t } from '../../i18n';
import { NEWS, newsText, neighbours, newestFirst } from '../../data/news';
import { renderMarkdown } from '../markdown';
import { newsDate } from '../news-format';

const HTML = `<div id="m-news" class="cv" hidden data-i18n-aria-label="menu.news.title">
      <article id="m-news-article" class="news-article" aria-labelledby="m-news-headline">
        <p class="news-date"><time id="m-news-date"></time></p>
        <h2 id="m-news-headline" tabindex="-1"></h2>
        <div id="m-news-body" class="news-body"></div>
      </article>
      <div class="actions news-nav">
        <button id="m-news-prev" class="news-step" data-i18n-aria-label="menu.news.prev"><svg class="news-arrow" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M10 3L5 8l5 5"/></svg><span class="news-label" data-i18n="menu.news.prev"></span></button>
        <button id="m-news-next" class="news-step" data-i18n-aria-label="menu.news.next"><span class="news-label" data-i18n="menu.news.next"></span><svg class="news-arrow" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M6 3l5 5-5 5"/></svg></button>
      </div>
      ${closeButton('m-news-back', 'screens.common.close')}
    </div>`;

export { NEWS_DEF } from './defs';
/** The posts travel with this screen (#2089): the menu's unread badge counts them once this module arrived. */
export { NEWS } from '../../data/news';

export interface NewsHandle extends ScreenHandle {
  /** Opens the overlay on `id` (the newest entry when omitted); an unknown id opens nothing and returns false. */
  open(id?: string): boolean;
  /** Entry shown right now, or null while the overlay is closed. */
  current(): string | null;
  onChange?: () => void;
}

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface NewsPorts {
  router: Pick<ScreenRouter, 'show'>;
  home: Pick<HomeReturn, 'to'>;
  actions: Pick<UiActions, 'saveSettings' | 'secret'>;
  screens: Pick<ScreenRegistry, 'mainMenu'>;
  session: Pick<SessionView, 'newsRead' | 'profile' | 'stats'>;
}

/** News overlay: one article on a board of fixed height; the footer has Older at the left and Newer at the right (each disabled at its end of the list); the X closes. Opening an entry marks it read on this device. */
export function mountNews(root: HTMLElement, ctx: NewsPorts): NewsHandle {
  const el = insertCard(root, NEWS_DEF.id, HTML);
  let id: string | null = null;
  const handle: NewsHandle = { el, def: NEWS_DEF, render, open, current: () => (el.hidden ? null : id) };

  function render(): void {
    const entry = NEWS.find(e => e.id === id);
    if (!entry) return;
    const text = newsText(entry, getLang());
    const { prev, next } = neighbours(NEWS, entry.id);
    $('m-news-headline').textContent = text.headline;
    const time = $<HTMLTimeElement>('m-news-date');
    time.dateTime = entry.date; time.textContent = newsDate(entry.date, getLang());
    $('m-news-body').innerHTML = renderMarkdown(text.body);   // renderMarkdown escapes the source; see ui/markdown
    $<HTMLButtonElement>('m-news-prev').disabled = !prev;
    $<HTMLButtonElement>('m-news-next').disabled = !next;
    $('m-news-article').setAttribute('aria-label', t('menu.news.article'));
    if (!el.hidden) $('m-title').textContent = t('menu.news.title');
  }
  function markRead(entryId: string): void {
    const read = ctx.session.newsRead;
    if (read.includes(entryId)) return;
    read.push(entryId);
    ctx.actions.saveSettings();
    ctx.screens.mainMenu.render();   // the unread badge
  }
  function show(entryId: string): void {
    id = entryId; markRead(entryId); render();
    el.scrollTo?.(0, 0);   // the card (.cv) scrolls inside the panel, not the page: always start at the headline
  }
  function open(entryId?: string): boolean {
    const target = entryId ?? newestFirst(NEWS)[0]?.id;
    if (!target || !NEWS.some(e => e.id === target)) return false;
    ctx.router.show('m-news'); show(target);
    const s = ctx.session;
    if (s.profile && !((s.stats[s.profile.id] || {}).secret || {}).newsread) ctx.actions.secret('newsread');
    return true;
  }
  function step(to: 'prev' | 'next'): void {
    const target = id && neighbours(NEWS, id)[to];
    if (!target) return;
    const pager = [$('m-news-prev'), $('m-news-next')];
    const hadFocus = pager.includes(document.activeElement as HTMLElement);
    show(target.id); handle.onChange?.();
    // A disabled button takes no key presses (the browser may already have moved focus to the body): move it to the headline so a keyboard user keeps their place.
    if (hadFocus && pager.some(b => (b as HTMLButtonElement).disabled && b.contains(document.activeElement) || !el.contains(document.activeElement))) $('m-news-headline').focus();
  }
  $('m-news-back').addEventListener('click', () => { id = null; ctx.home.to('m-step1'); });
  $('m-news-prev').addEventListener('click', () => step('prev'));
  $('m-news-next').addEventListener('click', () => step('next'));
  // Focus stays inside the overlay while it is open: Tab wraps between its first and last control.
  el.addEventListener('keydown', e => {
    if (e.key !== 'Tab' || el.hidden) return;
    const items = [...el.querySelectorAll<HTMLElement>('button:not(:disabled), a[href]')].filter(b => !b.hidden);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1], active = document.activeElement;
    if (e.shiftKey && (active === first || !el.contains(active))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (active === last || !el.contains(active))) { e.preventDefault(); first.focus(); }
  });
  applyI18n(el);
  return handle;
}
