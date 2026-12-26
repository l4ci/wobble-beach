import { t } from '../../i18n';
import type { LiveMatchesView, LiveWatchUi } from '../contracts/live-watch';
import { applyI18n } from '../i18n-dom';
import { EYE_ICON } from './live-count';

/** The line on the strip: how many matches run, or why there is no number. */
export function liveStripText({ state, running }: LiveMatchesView): string {
  if (state === 'loading') return t('watch.loading');
  if (state !== 'ready') return t('watch.failed');
  return running ? t('watch.running', { n: running }) : t('watch.none');
}

const HTML = `<button type="button" class="live-strip" id="live-strip"><span class="live-strip-eye">${EYE_ICON}</span>
  <strong data-i18n="watch.title"></strong><small></small><span class="live-strip-go" aria-hidden="true"></span></button>`;

/**
 * The wide entry under the Online tiles of the play screen (#2895). It opens the list in every state: an empty list offers a match, a
 * failed one a retry. Whether it is there is decided when the play screen opens (`offered`): a server without live watching has no entry.
 */
export function mountLiveStrip(container: HTMLElement, live: Pick<LiveWatchUi, 'list'>, open: () => void): { render(): void } {
  container.insertAdjacentHTML('beforeend', HTML);
  const el = container.querySelector<HTMLButtonElement>('#live-strip')!, line = el.querySelector('small')!;
  el.addEventListener('click', open);
  applyI18n(el);
  const render = (): void => {
    const text = liveStripText(live.list);
    el.hidden = !live.list.offered;
    if (line.textContent !== text) line.textContent = text;
  };
  render();
  return { render };
}
