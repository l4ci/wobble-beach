import type { WatchKind, WatchLook, WatchMatch } from '@wobble/shared/protocol';
import { COLORS, DEFAULT_COLOR, type ColorName } from '../../data/colors';
import { flagCode } from '../../data/countries';
import { normSkinRef } from '../../data/items';
import { t, type TextKey } from '../../i18n';
import type { ResultFigure } from '../../render/skins/item-image';
import { beachPicture, paintBeachPictures } from '../components/beach-picture';
import { liveCount, liveScore, setLiveCount } from '../components/live-count';
import { onlineCardModel } from '../components/online-card';
import { flagIcon } from '../components/participant-mark';
import type { ScreenRegistry, SessionQuery, UiActions } from '../context';
import type { LiveMatchesView, LiveWatchUi } from '../contracts/live-watch';
import { $, closestTarget, esc } from '../dom';

/** The section of the running matches at the top of Watch (#3081). */
export const LIVE_SECTION = `<section id="wl-live" class="watch-part" aria-labelledby="wl-head" hidden>
    <h2 id="wl-head" class="section-head" data-i18n="watch.live"></h2>
    <p id="wl-full" class="rp-note" role="status" hidden data-i18n="watch.fullText"></p>
    <div id="wl-grid" class="rp-grid" hidden></div>
    <div id="wl-none" hidden></div>
  </section>`;
const PLAY_ICON = '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M8 5.5v13l11-6.5z"/></svg>';

export const WATCH_KINDS: Record<WatchKind, TextKey> = { quick: 'menu.online.quick', ranked: 'menu.online.ranked', event: 'event.title', private: 'watch.private' };

/** The kind of a match as its card names it; a ranked match of the Turbo mode says so (#2926). */
export const watchKind = (m: Pick<WatchMatch, 'kind' | 'turbo'>): string => t(m.kind === 'ranked' && m.turbo ? 'menu.online.rankedTurboMatch' : WATCH_KINDS[m.kind]);

/** Both wobbles as the players wear them. */
export const watchFigures = (looks: readonly WatchLook[], colorEffects: boolean, winner: 0 | 1 | null = null): ResultFigure[] => looks.map((look, side) => ({
  skin: normSkinRef(look.skin), fill: (COLORS[look.color as ColorName] ?? COLORS[DEFAULT_COLOR])[0], side: side as 0 | 1, colorEffects,
  face: winner === null ? 'neutral' : winner === side ? 'cheer' : 'lost',
}));

const nameOf = ({ name, country }: WatchLook): string => `${esc(name)} ${flagIcon(flagCode(country))}`;
/** The parts of a card that stay for the whole match. */
function cardHtml(m: WatchMatch): string {
  const [a, b] = m.looks, names = `${a.name} ${t('screens.replays.vs')} ${b.name}`;
  return `${beachPicture({ frame: 'card', sky: 'online', figures: 2, className: 'rp-pic live-pic', content: `${liveCount(m.viewers)}<span class="rp-score"></span>` })}
    <div class="rp-foot"><div class="rp-info"><b class="rp-title">${nameOf(a)} <span class="rp-vs">${esc(t('screens.replays.vs'))}</span> ${nameOf(b)}</b><small class="rp-sub">${esc(watchKind(m))}</small></div>
      <button type="button" class="rp-round" data-live-open="${esc(m.id)}" aria-label="${esc(`${t('watch.open')}: ${names}`)}"><span>${PLAY_ICON}</span></button>
      <button type="button" class="btn" data-live-full aria-label="${esc(`${t('watch.full')}: ${names}`)}">${esc(t('watch.full'))}</button></div>`;
}

type LineAction = 'quick' | 'retry';
export interface LiveLine { title: TextKey; text?: TextKey; action?: LineAction }
/**
 * What stands in place of the cards: one line, null while there are matches, `hidden` without live watching or offline. Purist has no
 * replays (`replays`), so there the section stays and offers a retry.
 */
export function liveLine({ state, matches }: Pick<LiveMatchesView, 'state' | 'matches'>, replays: boolean): LiveLine | 'hidden' | null {
  if (state === 'loading') return { title: 'watch.loading' };
  if (state === 'off' && replays) return 'hidden';
  if (state !== 'ready') return { title: 'watch.failed', text: 'watch.failedText', action: 'retry' };
  return matches.length ? null : { title: 'watch.none', text: 'watch.noneText', action: 'quick' };
}

/** The slice of `UiContext` this section reads; wiring passes the full context. */
export interface LiveSectionPorts {
  live?: LiveWatchUi;
  actions: { online: Pick<UiActions['online'], 'quick'> };
  screens: Pick<ScreenRegistry, 'onlineStatus'>;
  query: Pick<SessionQuery, 'features' | 'online'>;
}

/**
 * The running matches a player may watch (#2895). They refresh while Watch shows: a card keeps its nodes, only its numbers change.
 * `opens`: a match opens, so Back can return to its card.
 */
export function mountLiveSection(ctx: LiveSectionPorts & { live: LiveWatchUi }, opens: (id: string) => void): { render(): void } {
  const live = ctx.live, grid = $('wl-grid'), none = $('wl-none');
  let drawn = '';
  const cards = new Map<string, { el: HTMLElement; html: string; figures: ResizeObserver | null }>();

  function card(m: WatchMatch): HTMLElement {
    const html = cardHtml({ ...m, viewers: 0 }), known = cards.get(m.id);
    if (known?.html === html) return known.el;
    known?.figures?.disconnect(); known?.el.remove();
    const node = document.createElement('article');
    node.className = 'rp-card'; node.dataset.live = m.id; node.innerHTML = html;
    cards.set(m.id, { el: node, html, figures: paintBeachPictures(node, watchFigures(m.looks, ctx.query.features.skins)) });
    return node;
  }
  function renderCards(matches: readonly WatchMatch[]): void {
    const running = new Set(matches.map(m => m.id));
    for (const [id, known] of cards) if (!running.has(id)) { known.figures?.disconnect(); known.el.remove(); cards.delete(id); }
    matches.forEach((m, i) => {
      const node = card(m), score = m.score.join(':');
      if (grid.children[i] !== node) grid.insertBefore(node, grid.children[i] ?? null);
      setLiveCount(node.querySelector<HTMLElement>('.live-count')!, m.viewers);
      const points = node.querySelector<HTMLElement>('.rp-score')!;
      if (points.textContent !== score) points.innerHTML = liveScore(m.score);
      node.toggleAttribute('data-full', m.full);
      node.querySelector<HTMLElement>('[data-live-open]')!.hidden = m.full;
      node.querySelector<HTMLElement>('[data-live-full]')!.hidden = !m.full;
    });
  }
  function lineHtml({ title, text, action }: LiveLine): string {
    const button = action === 'retry' ? `<button type="button" class="btn primary" id="wl-retry">${esc(t('menu.online.retry'))}</button>`
      : action === 'quick' ? `<button type="button" class="btn primary" id="wl-quick"${onlineCardModel(ctx.query.online, null).quick.disabled ? ' disabled' : ''}>${esc(t('menu.online.quick'))}</button>` : '';
    return `<div class="wl-line"${action ? '' : ' role="status"'}><p><b>${esc(t(title))}</b>${text ? `<small>${esc(t(text))}</small>` : ''}</p>${button}</div>`;
  }
  function render(): void {
    const { matches, full } = live.list, line = liveLine(live.list, ctx.query.features.replays), some = line === null;
    // What had the focus may go with its match or its line: the close button takes it then.
    const held = $('wl-live').contains(document.activeElement);
    $('wl-live').hidden = line === 'hidden';
    $('wl-full').hidden = !(full && some);
    grid.hidden = !some; none.hidden = some;
    renderCards(some ? matches : []);
    const html = line && line !== 'hidden' ? lineHtml(line) : '';
    if (html !== drawn) none.innerHTML = drawn = html;
    if (held && !$('wl-live').contains(document.activeElement)) $('m-replays-back').focus({ preventScroll: true });
  }
  grid.addEventListener('click', e => {
    const id = closestTarget(e, '[data-live]')?.dataset.live, match = live.list.matches.find(m => m.id === id);
    if (!match) return;
    if (!match.full) { opens(match.id); live.open(match.id); return; }
    live.noPlace(); render();
    $('wl-full').scrollIntoView({ block: 'nearest' });
  });
  none.addEventListener('click', e => {
    if (closestTarget(e, '#wl-retry')) live.retry();
    else if (closestTarget(e, '#wl-quick')) { ctx.actions.online.quick(); ctx.screens.onlineStatus.open('play'); }
  });
  return { render };
}
