import type { LeaderboardFrom } from '../context';
import type { BoardUi } from '../contracts/board';
import type { LeaderboardUi, LeaderboardView } from '../contracts/leaderboard';
import type { LeaderboardMe, LeaderboardRow } from '@wobble/shared/protocol';
import type { ScreenDef, ScreenRouter } from '../router';
import { closeButton } from '../components/close-button';
import { flagOf } from '../components/slot';
import { toggleSwitch } from '../components/toggle-switch';
import { toast } from '../components/toast';
import { insertCard, type ScreenHandle } from './types';
import { $, esc } from '../dom';
import { applyI18n } from '../i18n-dom';
import { t } from '../../i18n';

const HTML = `<div id="m-leaderboard" class="cv" hidden>
  <div id="lb-body"></div>
  <div class="row" id="lb-hiddenrow" hidden><span class="rl" id="l-lb-hidden" data-i18n="screens.profile.boardHidden"></span><span class="swhost" id="lb-hidden"></span></div>
  ${closeButton('lb-back', 'screens.common.close')}
</div>`;
export const LEADERBOARD_DEF: ScreenDef = { id: 'm-leaderboard', group: 'menu', primary: 'lb-back' };

/**
 * An open, visible leaderboard reloads itself this often (#1414). With the server's 30 s ranking cache (`LEADERBOARD_CACHE_MS`)
 * a verified result shows within 60 s (#1470); a test holds the sum.
 */
export const LEADERBOARD_RELOAD_MS = 30_000;

const rating = (n: number): string => String(Math.round(n));
/** Below this many rated games a rating is provisional; the server marks rows itself, the own line uses this. */
export const PROVISIONAL_GAMES = 10;
const provMark = (): string => `<abbr class="lb-prov" title="${esc(t('screens.leaderboard.provisional'))}">?</abbr>`;

/** One list row: rank, flag, name (two lines, then ellipsis) and rating; the own row is highlighted. */
export function leaderboardRow(row: LeaderboardRow): string {
  const prov = row.provisional ? provMark() : '';
  return `<li class="lb-row${row.you ? ' you' : ''}"${row.you ? ' aria-current="true"' : ''}>`
    + `<span class="lb-rank">${row.rank}</span><span class="lb-flag">${flagOf(row.country)}</span>`
    + `<span class="lb-name">${esc(row.name)}</span><span class="lb-rating">${rating(row.rating)}${prov}</span></li>`;
}

/** The own line under the list for an account that is not listed; empty when the own row is part of the list. */
export function leaderboardMe(me: LeaderboardMe): string {
  const line = (text: string, games?: number) => `<p class="lb-me">${esc(text)}${games !== undefined && games < PROVISIONAL_GAMES ? provMark() : ''}</p>`;
  switch (me.state) {
    case 'listed': return '';
    case 'hidden': return line(t('screens.leaderboard.meHidden', { rating: rating(me.rating) }), me.games);
    case 'no-entry': return line(t('screens.leaderboard.meNoEntry', { rating: rating(me.rating) }), me.games);
    case 'unrated': return line(t('screens.leaderboard.meUnrated'));
  }
}

/** The per-state body of the leaderboard screen: status line (signin, loading, error with Retry, empty), list and own line. */
export function leaderboardBody(view: LeaderboardView): string {
  const status = (text: string) => `<p class="lb-status" role="status" aria-live="polite">${esc(text)}</p>`;
  if (view.status === 'off' || view.status === 'signin') return status(t('screens.leaderboard.signin'));
  const head = view.status === 'loading' ? status(t('screens.leaderboard.loading'))
    : view.status === 'error' ? status(t('screens.leaderboard.error')) + `<button class="btn" id="lb-retry" type="button">${esc(t('screens.leaderboard.retry'))}</button>`
    : '';
  const reply = view.reply;
  if (!reply) return head;
  if (reply.top.length === 0) return head + status(t('screens.leaderboard.empty')) + leaderboardMe(reply.me);
  const outside = reply.me.state === 'listed' && !reply.top.some(r => r.you)
    ? `<li class="lb-gap" aria-hidden="true">⋯</li>${leaderboardRow({ ...reply.me.row, you: true })}` : '';
  return head + `<ol class="lb-list" aria-label="${esc(t('screens.title.leaderboard'))}">${reply.top.map(leaderboardRow).join('')}${outside}</ol>` + leaderboardMe(reply.me);
}

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface LeaderboardPorts {
  router: Pick<ScreenRouter, 'show'>;
  leaderboard?: LeaderboardUi;
  board?: BoardUi;
}
export type LeaderboardHandle = ScreenHandle & {
  /** Opens the screen and remembers `from` for Back; without the account service it shows the sign-in hint (`off`). */
  show(from?: LeaderboardFrom): void;
  /** The opener of the open screen. */
  from(): LeaderboardFrom;
};

/** `back` receives the opener, so Back returns where the player came from. */
export function mountLeaderboard(root: HTMLElement, ctx: LeaderboardPorts, back: (from: LeaderboardFrom) => void): LeaderboardHandle {
  const el = insertCard(root, LEADERBOARD_DEF.id, HTML);
  let opener: LeaderboardFrom = 'direct';
  const refresh = (): void => { void ctx.leaderboard?.refresh(); };
  let shown: string | null = null, shownHide: string | null = null;
  function render(): void {
    applyI18n(el);
    if (!el.hidden) $('m-title').textContent = t('screens.title.leaderboard');
    const view = ctx.leaderboard?.view() ?? { status: 'off', reply: null };
    const body = $('lb-body'), html = leaderboardBody(view);
    // Identical markup keeps its nodes: WebKit drops a click whose pressed node was replaced.
    if (shown !== html) { shown = html; body.innerHTML = html; body.querySelector('#lb-retry')?.addEventListener('click', refresh); }
    body.setAttribute('aria-busy', String(view.status === 'loading'));
    renderHide(view);
  }
  /** "Hide me": only for a signed-in account whose board entry is in place. */
  function renderHide(view: LeaderboardView): void {
    const board = ctx.board, entry = board?.view();
    const on = !!board && entry?.status === 'ready' && view.status !== 'off' && view.status !== 'signin';
    $('lb-hiddenrow').hidden = !on;
    if (!on) { shownHide = null; return; }
    // A rebuilt switch drops its focus, and a background reload re-renders (#1414 AC-4): rebuild only on a change.
    const key = `${entry.hidden}|${entry.saving}`;
    if (shownHide === key) return;
    shownHide = key;
    toggleSwitch($('lb-hidden'), entry.hidden, v => {
      // A failed save leaves the entry as it was, so the key does not change: force the rebuild to show the saved state.
      void board.setHidden(v).then(refresh, () => { toast(t('screens.profile.boardError')); shownHide = null; render(); });
    }, { labelledBy: 'l-lb-hidden', disabled: entry.saving });
  }
  $('lb-back').addEventListener('click', () => back(opener));
  /**
   * The background reload runs only while the screen is open and the page visible; a tick that finds either closed stops it.
   * A closed menu (`closeMenu` hides `#menu` by class) only skips the tick: the menu can open again on this screen.
   */
  let reloader: ReturnType<typeof setInterval> | undefined;
  const open = (): boolean => !el.hidden && !document.hidden;
  const visible = (): boolean => open() && !el.closest('.hidden');
  const stopReload = (): void => { clearInterval(reloader); reloader = undefined; };
  function startReload(): void {
    stopReload();
    if (!ctx.leaderboard) return;
    reloader = setInterval(() => {
      if (!open()) stopReload();
      else if (visible()) void ctx.leaderboard?.refresh({ background: true });
    }, LEADERBOARD_RELOAD_MS);
  }
  document.addEventListener('visibilitychange', () => {
    if (!open()) { stopReload(); return; }
    if (visible()) void ctx.leaderboard?.refresh({ background: true });
    startReload();
  });
  function show(from: LeaderboardFrom = 'direct'): void {
    opener = from;
    ctx.router.show(LEADERBOARD_DEF.id); render(); refresh(); startReload();
  }
  render();
  return { el, def: LEADERBOARD_DEF, render, show, from: () => opener };
}
