import type { WatchKind, WatchLook, WatchMatch } from '@wobble/shared/protocol';
import { COLORS, DEFAULT_COLOR, type ColorName } from '../../data/colors';
import { flagCode } from '../../data/countries';
import { normSkinRef } from '../../data/items';
import { t, type TextKey } from '../../i18n';
import type { ResultFigure } from '../../render/skins/item-image';
import { DEFAULT_SKIN_REF } from '../../render/skins/registry';
import { beachPart, beachPicture, paintBeachPictures, profileFigure } from '../components/beach-picture';
import { closeButton } from '../components/close-button';
import { liveCount, liveScore, setLiveCount } from '../components/live-count';
import { onlineCardModel } from '../components/online-card';
import { flagIcon } from '../components/participant-mark';
import type { ScreenRegistry, SessionQuery, SessionView, UiActions } from '../context';
import type { LiveWatchUi } from '../contracts/live-watch';
import { closestTarget, esc } from '../dom';
import { applyI18n } from '../i18n-dom';
import type { HomeReturn, ScreenRouter } from '../router';
import { WATCH_LIST_DEF } from './defs';
import { insertCard, setCardTitle, type ScreenHandle } from './types';

export { WATCH_LIST_DEF } from './defs';

const HTML = `<div id="m-watch" class="cv" hidden>
  <p id="wl-full" class="rp-note" role="status" hidden data-i18n="watch.fullText"></p>
  <div id="wl-grid" class="rp-grid" hidden></div>
  <div id="wl-none" hidden></div>
  ${closeButton('wl-back', 'screens.common.close')}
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

const nameOf = ({ name, country }: WatchLook): string => `${esc(name)} ${flagIcon(flagCode(country))}`;
/** The parts of a card that stay for the whole match. */
function cardHtml(m: WatchMatch): string {
  const [a, b] = m.looks, names = `${a.name} ${t('screens.replays.vs')} ${b.name}`;
  return `${beachPicture({ frame: 'card', sky: 'online', figures: 2, className: 'rp-pic live-pic', content: `${liveCount(m.viewers)}<span class="rp-score"></span>` })}
    <div class="rp-foot"><div class="rp-info"><b class="rp-title">${nameOf(a)} <span class="rp-vs">${esc(t('screens.replays.vs'))}</span> ${nameOf(b)}</b><small class="rp-sub">${esc(watchKind(m))}</small></div>
      <button type="button" class="rp-round" data-live-open aria-label="${esc(`${t('watch.open')}: ${names}`)}"><span>${PLAY_ICON}</span></button>
      <button type="button" class="btn" data-live-full aria-label="${esc(`${t('watch.full')}: ${names}`)}">${esc(t('watch.full'))}</button></div>`;
}

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface WatchListPorts {
  live?: LiveWatchUi;
  router: Pick<ScreenRouter, 'show'>;
  home: Pick<HomeReturn, 'to'>;
  actions: { online: Pick<UiActions['online'], 'quick'> };
  screens: Pick<ScreenRegistry, 'onlineStatus'>;
  query: Pick<SessionQuery, 'features' | 'online'>;
  session: Pick<SessionView, 'profile'>;
}

/** The running matches a player may watch (#2895). It refreshes while it shows: a card keeps its nodes, only its numbers change. */
export function mountWatchList(root: HTMLElement, ctx: WatchListPorts): ScreenHandle & { open(): void } {
  const el = insertCard(root, WATCH_LIST_DEF.id, HTML), live = ctx.live!;
  const $ = (id: string): HTMLElement => el.querySelector<HTMLElement>(`#${id}`)!;
  const grid = $('wl-grid'), none = $('wl-none'), writeNone = beachPart(none);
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
  /** Everything but matches: loading, none, or not reachable. */
  function renderNone(state: LiveWatchUi['list']['state']): void {
    if (state === 'loading') { writeNone(`<p class="st-none-text" role="status">${esc(t('watch.loading'))}</p>`, []); return; }
    const p = ctx.session.profile, colorEffects = ctx.query.features.skins, empty = state === 'ready';
    const quick = onlineCardModel(ctx.query.online, null).quick;
    writeNone(beachPicture({ frame: 'wide', sky: 'online', figures: 1, className: 'st-hero st-empty' })
      + `<h3 class="st-none">${esc(t(empty ? 'watch.none' : 'watch.failed'))}</h3><p class="st-none-text">${esc(t(empty ? 'watch.noneText' : 'watch.failedText'))}</p>`
      + `<p class="wl-act">${empty ? `<button type="button" class="btn primary" id="wl-quick"${quick.disabled ? ' disabled' : ''}>${esc(t('menu.online.quick'))}</button>`
        : `<button type="button" class="btn primary" id="wl-retry">${esc(t('menu.online.retry'))}</button>`}</p>`,
    [p ? profileFigure(p, 'neutral', colorEffects) : { skin: DEFAULT_SKIN_REF, fill: COLORS[DEFAULT_COLOR][0], face: 'neutral', side: 0, colorEffects }]);
  }
  function render(): void {
    const { state, matches, full } = live.list, some = state === 'ready' && matches.length > 0;
    applyI18n(el);
    if (!el.hidden) setCardTitle(t('watch.title'));
    $('wl-full').hidden = !(full && some);
    grid.hidden = !some; none.hidden = some;
    // A match that ended while its button had the focus hands it to the close button.
    const held = grid.contains(document.activeElement);
    renderCards(some ? matches : []);
    if (some) writeNone('', []); else renderNone(state);
    if (held && !grid.contains(document.activeElement)) $('wl-back').focus({ preventScroll: true });
  }
  grid.addEventListener('click', e => {
    const id = closestTarget(e, '[data-live]')?.dataset.live, match = live.list.matches.find(m => m.id === id);
    if (!match) return;
    if (!match.full) { live.open(match.id); return; }
    live.noPlace(); render();
    $('wl-full').scrollIntoView({ block: 'nearest' });
  });
  none.addEventListener('click', e => {
    if (closestTarget(e, '#wl-retry')) live.retry();
    else if (closestTarget(e, '#wl-quick')) { ctx.actions.online.quick(); ctx.screens.onlineStatus.open('play'); }
  });
  $('wl-back').addEventListener('click', () => { ctx.home.to('m-sub'); });
  return { el, def: WATCH_LIST_DEF, render, open: () => { ctx.router.show(WATCH_LIST_DEF.id); render(); } };
}
