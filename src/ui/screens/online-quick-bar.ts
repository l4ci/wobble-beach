import { screenDef } from './defs';
import { formatSeconds } from '../../config/display-format';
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
  /** Separate from the live status label so ticking neither announces every second nor gets ellipsized. */
  elapsed: string;
  /** A match was found: this side's player can say yes (either role; the match starts when both did). */
  canPlay: boolean;
}

/** The indicator of a quick-match search that runs in the background (a bot match, the menus): the search, or the match found with the seconds left. */
export function quickBarModel(mode: string, v: OnlineView, now = v.conn.searchSince): QuickBarModel {
  const { conn } = v;
  if (mode === 'online' || !conn.quick || !conn.background) return { visible: false, text: '', elapsed: '', canPlay: false };
  const prefix = v.playlist ? `${t(v.playlist.nameKey)} · ` : '';
  if (conn.acceptLeft === null) return { visible: true, text: prefix + t('online.bar.searching'), elapsed: formatSeconds((now - conn.searchSince) / 1000), canPlay: false };
  const host = conn.role === 'host';
  return { visible: true, text: prefix + t('online.bar.found', { name: v.cosmetics[host ? 1 : 0].name, n: conn.acceptLeft }), elapsed: '', canPlay: true };
}

/** App-local CSS box of the match score block (score, names, reason line). */
export interface ScoreBox { left: number; right: number; top: number; bottom: number }

/** Room the indicator needs beside the score (searching text, Play and the X), else it sits under the score. */
export const CORNER_MIN_WIDTH = 220;
/** The app's edge gap and the gap the indicator keeps to the score, in CSS px. */
const EDGE = 12, GAP = 8;

/**
 * Where the indicator docks in a match: in the top-left corner beside the score when the corner is wide enough,
 * else centred under the score block. In the menus CSS places it under the top control row (`#menu` open).
 */
export function quickBarDock(score: ScoreBox | null): 'corner' | 'below' | null {
  if (!score) return null;
  return score.left - GAP - EDGE >= CORNER_MIN_WIDTH ? 'corner' : 'below';
}

// Cancel keeps its label as button text (the accessible name); CSS hides it and draws an X, as the panel close does.
const HTML = `<div id="online-quick-bar" hidden>
    <span class="oq-dot" aria-hidden="true"></span>
    <span id="oq-elapsed" hidden></span>
    <span id="oq-text" role="status"></span>
    <button id="oq-play" type="button" data-i18n="online.bar.play" hidden></button>
    <button id="oq-cancel" type="button" data-i18n="online.bar.cancel" data-i18n-title="online.bar.cancel"></button>
  </div>`;

/** The slice of `UiContext` this screen reads; wiring passes the full context and the score box of the running match. */
export interface OnlineQuickBarPorts {
  actions: Pick<UiActions, 'online'>;
  query: Pick<SessionQuery, 'online'>;
  session: Pick<SessionView, 'mode'>;
  /** The score block of the match on screen, or null without one; absent: the indicator keeps its menu place. */
  scoreBox?: () => ScoreBox | null;
}

/**
 * One indicator for a background quick search, in front of every screen (#1719): over the bot match and over the menus.
 * No router screen. Its buttons are in the Tab order and in the menu's spatial focus (`keyboard-nav`); a mouse press
 * never focuses them, so Space and the arrows keep steering the bot match.
 */
export function mountOnlineQuickBar(ctx: OnlineQuickBarPorts): ScreenHandle {
  const el = insertBefore('help', 'online-quick-bar', HTML);
  applyI18n(el);
  const elapsed = el.querySelector<HTMLElement>('#oq-elapsed')!;
  const text = el.querySelector<HTMLElement>('#oq-text')!, play = el.querySelector<HTMLButtonElement>('#oq-play')!;
  // A mouse press must not focus a button: a focused button would take Space for itself.
  el.addEventListener('mousedown', e => e.preventDefault());
  play.addEventListener('click', () => ctx.actions.online.start());
  el.querySelector('#oq-cancel')!.addEventListener('click', () => ctx.actions.online.leave());
  let shownDock = '', shownLeft = '', shownBottom = '';
  return {
    el, def: screenDef('online-quick-bar'),
    /** Per frame: only writes what changed. */
    render() {
      const m = quickBarModel(ctx.session.mode, ctx.query.online, performance.now());
      if (el.hidden === m.visible) el.hidden = !m.visible;
      if (!m.visible) return;
      if (text.textContent !== m.text) text.textContent = m.text;
      if (elapsed.textContent !== m.elapsed) elapsed.textContent = m.elapsed;
      if (elapsed.hidden === !!m.elapsed) elapsed.hidden = !m.elapsed;
      if (play.hidden === m.canPlay) play.hidden = !m.canPlay;
      const score = ctx.scoreBox?.() ?? null, dock = quickBarDock(score) ?? '';
      if (dock !== shownDock) { shownDock = dock; if (dock) el.dataset.dock = dock; else delete el.dataset.dock; }
      // On the root, not the pill: the toast stack and the game boards make room under the pill from the same box (online.css).
      const left = score ? `${Math.round(score.left)}px` : '', bottom = score ? `${Math.round(score.bottom)}px` : '';
      const root = document.documentElement.style;
      if (left !== shownLeft) { shownLeft = left; root.setProperty('--oq-score-left', left); }
      if (bottom !== shownBottom) { shownBottom = bottom; root.setProperty('--oq-score-bottom', bottom); }
    },
  };
}
