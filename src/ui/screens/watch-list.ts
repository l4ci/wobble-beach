import type { WatchKind, WatchLook, WatchMatch } from '@wobble/shared/protocol';
import { COLORS, DEFAULT_COLOR, type ColorName } from '../../data/colors';
import { flagCode } from '../../data/countries';
import { normSkinRef } from '../../data/items';
import { t, type TextKey } from '../../i18n';
import type { ResultFigure } from '../../render/skins/item-image';
import { beachPicture, paintBeachPictures } from '../components/beach-picture';
import { emptyKey, emptyState, paintEmptyStates } from '../components/empty-state';
import { liveCount, liveScore, setLiveCount } from '../components/live-count';
import { lazyRowLooks, nameWithFlag, rowLooks, subParts } from '../components/match-row';
import { onlineCardModel } from '../components/online-card';
import { flagIcon } from '../components/participant-mark';
import type { ScreenRegistry, SessionQuery, SessionView, UiActions } from '../context';
import type { LiveMatchesView, LiveWatchUi } from '../contracts/live-watch';
import { $, closestTarget, esc } from '../dom';

/** The Live tab of Watch (#3081). */
export const LIVE_PANEL = `<div id="wl-live" role="tabpanel" aria-labelledby="watch-tab-live" hidden>
    <p id="wl-full" class="rp-note" role="status" hidden data-i18n="watch.fullText"></p>
    <div id="wl-grid" class="rp-grid" hidden></div>
    <div id="wl-none" hidden></div>
  </div>`;
const PLAY_ICON = '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M8 5.5v13l11-6.5z"/></svg>';

export const WATCH_KINDS: Record<WatchKind, TextKey> = { quick: 'menu.online.quick', ranked: 'menu.online.ranked', event: 'event.title', private: 'watch.private' };

/** The kind of a match as its card names it; a ranked match of the Turbo mode says so (#2926). */
export const watchKind = (m: Pick<WatchMatch, 'kind' | 'turbo'>): string => t(m.kind === 'ranked' && m.turbo ? 'menu.online.rankedTurboMatch' : WATCH_KINDS[m.kind]);

/** Both wobbles as the players wear them. */
export const watchFigures = (looks: readonly WatchLook[], colorEffects: boolean, winner: 0 | 1 | null = null): ResultFigure[] => looks.map((look, side) => ({
  skin: normSkinRef(look.skin), fill: (COLORS[look.color as ColorName] ?? COLORS[DEFAULT_COLOR])[0], side: side as 0 | 1, colorEffects,
  face: winner === null ? 'neutral' : winner === side ? 'cheer' : 'lost',
}));

const nameOf = ({ name, country }: WatchLook): string => nameWithFlag(name, flagIcon(flagCode(country)));
/** The parts of a card that stay for the whole match. The first match has the large picture, every other one is a short row (#3261). */
function cardHtml(m: WatchMatch, large: boolean): string {
  const [a, b] = m.looks, names = `${a.name} ${t('screens.replays.vs')} ${b.name}`;
  const title = `<b class="rp-title">${nameOf(a)} <span class="rp-vs">${esc(t('screens.replays.vs'))}</span> ${nameOf(b)}</b>`;
  const info = large ? `<div class="rp-info">${title}<small class="rp-sub"><span class="rp-kind">${esc(watchKind(m))}</span></small></div>`
    : `<div class="rp-info">${title}<small class="rp-sub">${subParts(['<span class="rp-score"></span>', `<span class="rp-kind">${esc(watchKind(m))}</span>`, liveCount(m.viewers)])}</small></div>`;
  const buttons = `<button type="button" class="rp-round" data-live-open="${esc(m.id)}" aria-label="${esc(`${t('watch.open')}: ${names}`)}"><span>${PLAY_ICON}</span></button>
      <button type="button" class="btn" data-live-full aria-label="${esc(`${t('watch.full')}: ${names}`)}">${esc(t('watch.full'))}</button>`;
  const picture = large ? beachPicture({ frame: 'card', sky: 'online', figures: 2, className: 'rp-pic live-pic', content: `${liveCount(m.viewers)}<span class="rp-score"></span>` }) : '';
  return `${picture}<div class="rp-foot">${large ? '' : rowLooks()}${info}
      ${buttons}</div>`;
}

type LineAction = 'quick' | 'retry';
export interface LiveLine { title: TextKey; text?: TextKey; action?: LineAction }
/** The line in place of the cards; null while there are matches. */
export function liveLine({ state, matches }: Pick<LiveMatchesView, 'state' | 'matches'>): LiveLine | null {
  if (state === 'loading') return { title: 'watch.loading' };
  if (state !== 'ready') return { title: 'watch.failed', text: 'watch.failedText', action: 'retry' };
  return matches.length ? null : { title: 'watch.none', text: 'watch.noneText', action: 'quick' };
}

/**
 * The order on show after a new answer. Matches that were there keep their places and a new one goes below them, so nothing moves
 * under a finger: new viewer numbers reorder the server's answer, not the list. The large match stays large until it ends.
 */
export function keepOrder(shown: readonly string[], answer: readonly string[]): string[] {
  const order = shown.filter(id => answer.includes(id));
  return [...order, ...answer.filter(id => !order.includes(id))];
}

/** The slice of `UiContext` this tab reads; wiring passes the full context. */
export interface LivePanelPorts {
  live?: LiveWatchUi;
  actions: { online: Pick<UiActions['online'], 'quick'> };
  screens: Pick<ScreenRegistry, 'onlineStatus'>;
  query: Pick<SessionQuery, 'features' | 'online'>;
  session: Pick<SessionView, 'profile'>;
}

/**
 * The running matches a player may watch (#2895). They refresh while Watch shows: a card keeps its nodes, only its numbers change.
 * `opens`: a match opens, so Back can return to its card.
 */
export function mountLivePanel(ctx: LivePanelPorts, live: LiveWatchUi, opens: (id: string) => void): { render(): void; /** The next render takes the server's order again. */ reorder(): void } {
  const grid = $('wl-grid'), none = $('wl-none');
  let drawn = '';
  const cards = new Map<string, { el: HTMLElement; html: string; stop(): void }>();
  /** The order on show, see `keepOrder`. */
  let order: string[] = [];

  function card(m: WatchMatch, large: boolean): HTMLElement {
    const html = cardHtml({ ...m, viewers: 0 }, large), known = cards.get(m.id);
    if (known?.html === html) return known.el;
    known?.stop();
    const node = document.createElement('article');
    node.className = large ? 'rp-card' : 'rp-card rp-row'; node.dataset.live = m.id; node.innerHTML = html;
    if (known) known.el.replaceWith(node);
    const figures = watchFigures(m.looks, ctx.query.features.skins);
    let stop: () => void;
    if (large) { const painted = paintBeachPictures(node, figures); stop = () => painted?.disconnect(); }
    else stop = lazyRowLooks(node, [figures]);
    cards.set(m.id, { el: node, html, stop });
    return node;
  }
  function renderCards(matches: readonly WatchMatch[]): void {
    const running = new Map(matches.map(m => [m.id, m]));
    for (const [id, known] of cards) if (!running.has(id)) { known.stop(); known.el.remove(); cards.delete(id); }
    order = keepOrder(order, matches.map(m => m.id));
    order.forEach((id, i) => {
      const m = running.get(id)!, node = card(m, i === 0), score = m.score.join(':');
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
    // No match at all is an empty list; the other lines say why the list is not known.
    if (title === 'watch.none') return emptyState({ scene: 'camera', title: t(title), text: text ? t(text) : '', textClass: 'wl-none-text', className: 'wl-line', action: button });
    return `<div class="wl-line"${action ? '' : ' role="status"'}><p><b>${esc(t(title))}</b>${text ? `<small>${esc(t(text))}</small>` : ''}</p>${button}</div>`;
  }
  function render(): void {
    const { matches, full } = live.list, line = liveLine(live.list), some = line === null;
    // What had the focus may go with its match or its line: the close button takes it then. A card built anew (it moved up to the
    // large picture) or a match that just filled up keeps it on its own button.
    const held = $('wl-live').contains(document.activeElement), id = document.activeElement?.closest<HTMLElement>('[data-live]')?.dataset.live;
    $('wl-full').hidden = !(full && some);
    grid.hidden = !some; none.hidden = some;
    renderCards(some ? matches : []);
    const html = line ? lineHtml(line) : '';
    const key = emptyKey(html, ctx.session.profile, ctx.query.features.skins);
    if (key !== drawn) { drawn = key; none.innerHTML = html; paintEmptyStates(none, ctx.session.profile, ctx.query.features.skins); }
    if (!held) return;
    const button = id === undefined ? null : cards.get(id)?.el.querySelector<HTMLElement>('button:not([hidden])');
    if (button && (!$('wl-live').contains(document.activeElement) || document.activeElement?.closest('[hidden]'))) button.focus({ preventScroll: true });
    else if (!$('wl-live').contains(document.activeElement)) $('m-replays-back').focus({ preventScroll: true });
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
  return { render, reorder: () => { order = []; } };
}
