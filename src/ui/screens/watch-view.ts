import { t } from '../../i18n';
import { beachPart, beachPicture } from '../components/beach-picture';
import { closeButton } from '../components/close-button';
import { liveCount, liveScore, setLiveCount } from '../components/live-count';
import type { SessionQuery } from '../context';
import type { LiveMatchView, LiveWatchUi } from '../contracts/live-watch';
import { closestTarget } from '../dom';
import { applyI18n } from '../i18n-dom';
import type { HomeReturn } from '../router';
import { WATCH_VIEW_DEF } from './defs';
import { insertScreen, type ScreenHandle } from './types';
import { watchFigures } from './watch-list';

export { WATCH_VIEW_DEF } from './defs';

const HTML = `<section id="m-watch-view" class="xhost" hidden data-i18n-aria-label="watch.title">
  <div class="live-pill"><span class="live-badge" data-i18n="watch.live"></span>${liveCount(0)}</div>
  ${closeButton('wv-back', 'screens.common.close')}
  <p id="wv-status" class="live-status" role="status" hidden></p>
  <div id="wv-end" class="live-end" hidden>
    <section class="board narrow" role="dialog" aria-labelledby="wv-end-title">
      <div class="ptitle"><h1 id="wv-end-title"></h1></div>
      <div class="board-body"><div id="wv-end-pic"></div><p id="wv-end-text" class="st-none-text"></p></div>
      <div class="actions board-foot"><button type="button" class="btn" id="wv-menu" data-foot-icon="home" data-i18n="menu.tour.toMenu" data-i18n-title="menu.tour.toMenu"></button><button type="button" class="btn" id="wv-list" data-foot-icon="list" data-i18n="watch.others" data-i18n-title="watch.others"></button><button type="button" class="btn primary" id="wv-retry" data-i18n="menu.online.retry"></button></div>
    </section>
  </div>
</section>`;

/** What the end panel says; null while the match is on. A match without a winner ended before its last point. */
export function watchEnd(m: Pick<LiveMatchView, 'phase' | 'looks' | 'winner' | 'rematch'>): { title: string; text: string; retry: boolean } | null {
  switch (m.phase) {
    case 'over': {
      const won = m.looks && m.winner !== null ? m.looks[m.winner].name : null, again = m.rematch ? t('watch.rematchText') : '';
      return won !== null ? { title: t('screens.go.winner', { name: won }), text: again, retry: false } : { title: t('watch.ended'), text: [t('watch.endedText'), again].filter(Boolean).join(' '), retry: false };
    }
    case 'unavailable': return { title: t('watch.unavailable'), text: t('watch.unavailableText'), retry: false };
    case 'lost': return { title: t('watch.lost'), text: t('watch.lostText'), retry: true };
    default: return null;
  }
}

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface WatchViewPorts {
  live?: LiveWatchUi;
  home: Pick<HomeReturn, 'to'>;
  actions: { openWatchList(): void };
  query: Pick<SessionQuery, 'features'>;
}

export interface WatchViewHandle extends ScreenHandle { /** Once per game tick: writes only what changed. */ tick(): void }

/** A running match of others (#2895): the court with its scoreboard, and in the corners the badge with the number of spectators and the X. */
export function mountWatchView(root: HTMLElement, ctx: WatchViewPorts): WatchViewHandle {
  const el = insertScreen(root, WATCH_VIEW_DEF.id, HTML), live = ctx.live!;
  const $ = <E extends HTMLElement = HTMLElement>(id: string): E => el.querySelector<E>(`#${id}`)!;
  const pill = el.querySelector<HTMLElement>('.live-pill')!, count = el.querySelector<HTMLElement>('.live-count')!;
  const status = $('wv-status'), panel = $('wv-end'), text = $('wv-end-text'), picture = beachPart($('wv-end-pic'));
  let shown: string | null = null;

  function tick(): void {
    const m = live.match, end = m && watchEnd(m);
    const line = m?.phase === 'connecting' ? t('watch.connecting') : m?.phase === 'waiting' ? t('watch.waiting') : '';
    pill.hidden = !m?.looks || !!end;
    if (m) setLiveCount(count, m.viewers);
    status.hidden = !line;
    if (status.textContent !== line) status.textContent = line;
    const key = end && JSON.stringify([end, m.score, m.winner]);
    if (key === shown) return;
    shown = key;
    const opening = panel.hidden && !!end;
    panel.hidden = !end;
    if (!end) return;
    $('wv-end-title').textContent = end.title;
    text.textContent = end.text; text.hidden = !end.text;
    // Nobody is named for a match that may not be watched.
    const looks = m.phase === 'over' ? m.looks : null;
    picture(looks ? beachPicture({ frame: 'card', sky: 'online', figures: 2, className: `rp-pic live-end-pic${m.winner === null ? '' : ` won-${m.winner}`}`, content: `<span class="rp-score">${liveScore(m.score)}</span>` }) : '',
      looks ? watchFigures(looks, ctx.query.features.skins, m.winner) : []);
    $('wv-retry').hidden = !end.retry;
    $('wv-list').classList.toggle('primary', !end.retry);
    if (opening) $(end.retry ? 'wv-retry' : 'wv-list').focus({ preventScroll: true });
  }
  el.addEventListener('click', e => {
    if (closestTarget(e, '#wv-back, #wv-list')) ctx.actions.openWatchList();
    else if (closestTarget(e, '#wv-menu')) ctx.home.to('m-step1');
    else if (closestTarget(e, '#wv-retry')) { live.again(); tick(); }
  });
  const render = (): void => { applyI18n(el, true); shown = null; tick(); };
  render();
  return { el, def: WATCH_VIEW_DEF, render, tick };
}
