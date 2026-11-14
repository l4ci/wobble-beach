import type { OnlineView } from '../../config/online-view';
import type { SessionQuery, SessionView, UiActions } from '../context';
import { t } from '../../i18n';
import { applyI18n } from '../i18n-dom';
import type { ScreenHandle } from './types';
import { insertBefore } from './types';

export interface QuickBarModel {
  visible: boolean;
  /** Plain text: the opponent's name is theirs to choose, the bar writes it with `textContent`. */
  text: string;
  /** A match was found: this side's player can say yes (either role; the match starts when both did). */
  canPlay: boolean;
}

/** The bar of a quick-match search that runs behind a bot match: the search, or the match found with the seconds left. */
export function quickBarModel(mode: string, v: OnlineView): QuickBarModel {
  const { conn } = v;
  if (mode === 'online' || !conn.quick || !conn.background) return { visible: false, text: '', canPlay: false };
  const prefix = v.playlist ? `${t(v.playlist.nameKey)} · ` : '';
  if (conn.acceptLeft === null) return { visible: true, text: prefix + t('online.bar.searching'), canPlay: false };
  const host = conn.role === 'host';
  return { visible: true, text: prefix + t('online.bar.found', { name: v.cosmetics[host ? 1 : 0].name, n: conn.acceptLeft }), canPlay: true };
}

const HTML = `<div id="online-quick-bar" hidden>
    <span id="oq-text" role="status"></span>
    <button id="oq-play" tabindex="-1" data-i18n="online.bar.play" hidden></button>
    <button id="oq-cancel" tabindex="-1" data-i18n="online.bar.cancel"></button>
  </div>`;

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface OnlineQuickBarPorts {
  actions: Pick<UiActions, 'online'>;
  query: Pick<SessionQuery, 'online'>;
  session: Pick<SessionView, 'mode'>;
}

/** Overlay over the canvas like `online-end` (no router screen, no focus: Space and the arrows keep steering the bot match). */
export function mountOnlineQuickBar(ctx: OnlineQuickBarPorts): ScreenHandle {
  const el = insertBefore('help', 'online-quick-bar', HTML);
  applyI18n(el);
  const text = el.querySelector<HTMLElement>('#oq-text')!, play = el.querySelector<HTMLButtonElement>('#oq-play')!;
  // A mouse press must not focus a button: a focused button would take Space for itself.
  el.addEventListener('mousedown', e => e.preventDefault());
  play.addEventListener('click', () => ctx.actions.online.start());
  el.querySelector('#oq-cancel')!.addEventListener('click', () => ctx.actions.online.leave());
  return {
    el, def: { id: 'online-quick-bar', group: 'overlay' },
    /** Per frame: only writes what changed. */
    render() {
      const m = quickBarModel(ctx.session.mode, ctx.query.online);
      if (el.hidden === m.visible) el.hidden = !m.visible;
      if (!m.visible) return;
      if (text.textContent !== m.text) text.textContent = m.text;
      if (play.hidden === m.canPlay) play.hidden = !m.canPlay;
    },
  };
}
