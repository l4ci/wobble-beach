import type { ScreenRegistry, SessionView, UiActions } from '../context';
import type { HomeReturn, ScreenRouter } from '../router';
import { $ } from '../dom';
import { closeButton } from '../components/close-button';
import { insertCard, setCardTitle, type ScreenHandle } from './types';
import { NEWS_DEF } from './defs';
import { applyI18n } from '../i18n-dom';
import { getLang, t } from '../../i18n';
import { NEWS, newsLang, neighbours, newestFirst, PLAYTEST_NEWS_ID, type NewsEntry, type NewsText } from '../../data/news';
import { renderMarkdown } from '../markdown';
import { newsDate } from '../news-format';

const HTML = `<div id="m-news" class="cv" hidden data-i18n-aria-label="menu.news.title">
      <button type="button" class="news-playtest" id="m-news-playtest"><span class="news-playtest-mark" aria-hidden="true">!</span><strong data-i18n="menu.mode.playtest"></strong><small data-i18n="menu.mode.playtestSub"></small><svg class="news-arrow" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M6 3l5 5-5 5"/></svg></button>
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

/**
 * Text of post `id` in `lang` (#2089): `then` runs at once when the text is here, else when it arrived. The wiring fetches
 * one file per post and language, with the usual retry notice when it does not arrive.
 */
export type NewsTexts = (id: string, lang: string, then: (text: NewsText) => void) => void;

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
  actions: Pick<UiActions, 'saveSettings' | 'secret' | 'openPlaytest'>;
  screens: Pick<ScreenRegistry, 'mainMenu'>;
  session: Pick<SessionView, 'newsRead' | 'profile' | 'stats'>;
  /** Present while a playtest runs (#2982): its entry stands above every post (#3082). */
  playtest?: object;
}

/**
 * News overlay: one article on a board of fixed height; the footer has Older at the left and Newer at the right (each disabled
 * at its end of the list); the X closes. Opening an entry marks it read on this device. While a post's text loads, the view
 * that was on show stays (the menu, or the previous post with `aria-busy`), as a late screen keeps the menu while its
 * module loads; the new post then replaces it in one step at the top of the board, so nothing moves under the reader.
 */
export function mountNews(root: HTMLElement, ctx: NewsPorts, texts: NewsTexts): NewsHandle {
  const el = insertCard(root, NEWS_DEF.id, HTML);
  let id: string | null = null;
  /** The post whose text is on its way; a newer request replaces it, so only the last one asked for is shown. */
  let wanted: string | null = null;
  /** The playtest was opened from here: the next return puts the focus on its entry, as the play screen does for its tiles. */
  let returnToEntry = false;
  const playtest = $('m-news-playtest');
  const handle: NewsHandle = { el, def: NEWS_DEF, render, open, current: () => (el.hidden ? null : id) };

  function fill(entry: NewsEntry, text: NewsText): void {
    const { prev, next } = neighbours(NEWS, entry.id);
    $('m-news-headline').textContent = text.headline;
    const time = $<HTMLTimeElement>('m-news-date');
    time.dateTime = entry.date; time.textContent = newsDate(entry.date, getLang());
    $('m-news-body').innerHTML = renderMarkdown(text.body);   // renderMarkdown escapes the source; see ui/markdown
    $<HTMLButtonElement>('m-news-prev').disabled = !prev;
    $<HTMLButtonElement>('m-news-next').disabled = !next;
    $('m-news-article').setAttribute('aria-label', t('menu.news.article'));
    if (!el.hidden) setCardTitle(t('menu.news.title'));
  }
  /** Fetches the text of `entry` in the shown language, then runs `then` unless another post was asked for meanwhile. */
  function withText(entry: NewsEntry, then: (text: NewsText) => void): void {
    wanted = entry.id;
    const article = $('m-news-article');
    article.setAttribute('aria-busy', 'true');
    texts(entry.id, newsLang(entry, getLang()), text => {
      if (wanted !== entry.id) return;
      wanted = null; article.removeAttribute('aria-busy');
      then(text);
    });
  }
  function render(): void {
    const entry = NEWS.find(e => e.id === id);
    if (entry) withText(entry, text => { fill(entry, text); });
  }
  /** Marks the post read, and the playtest entry above it. */
  function markRead(entryId: string): void {
    const read = ctx.session.newsRead, seen = [entryId, ...(ctx.playtest ? [PLAYTEST_NEWS_ID] : [])].filter(e => !read.includes(e));
    if (!seen.length) return;
    read.push(...seen);
    ctx.actions.saveSettings();
    ctx.screens.mainMenu.render();   // the unread badge
  }
  /** Shows `entry` once its text is here; `reveal` runs first (opening the overlay), `after` last. */
  function show(entry: NewsEntry, reveal?: () => void, after?: () => void): void {
    withText(entry, text => {
      reveal?.();
      id = entry.id; markRead(entry.id); fill(entry, text);
      el.scrollTo?.(0, 0);   // the card (.cv) scrolls inside the panel, not the page: always start at the headline
      after?.();
    });
  }
  function open(entryId?: string): boolean {
    const target = NEWS.find(e => e.id === (entryId ?? newestFirst(NEWS)[0]?.id));
    if (!target) return false;
    const back = returnToEntry && !!entryId;   // the way back from the playtest names its post
    returnToEntry = false;
    show(target, () => { ctx.router.show('m-news'); }, () => { if (back) playtest.focus(); });
    const s = ctx.session;
    if (s.profile && !((s.stats[s.profile.id] || {}).secret || {}).newsread) ctx.actions.secret('newsread');
    return true;
  }
  function step(to: 'prev' | 'next'): void {
    const target = id && neighbours(NEWS, id)[to];
    if (!target) return;
    const pager = [$('m-news-prev'), $('m-news-next')];
    const hadFocus = pager.includes(document.activeElement as HTMLElement);
    show(target, undefined, () => {
      handle.onChange?.();
      // A disabled button takes no key presses (the browser may already have moved focus to the body): move it to the headline so a keyboard user keeps their place.
      if (hadFocus && pager.some(b => (b as HTMLButtonElement).disabled && b.contains(document.activeElement) || !el.contains(document.activeElement))) $('m-news-headline').focus();
    });
  }
  playtest.hidden = !ctx.playtest;
  playtest.addEventListener('click', () => {
    if (!id) return;
    returnToEntry = true;
    ctx.actions.openPlaytest(id);
  });
  $('m-news-back').addEventListener('click', () => { id = null; wanted = null; ctx.home.to('m-step1'); });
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
