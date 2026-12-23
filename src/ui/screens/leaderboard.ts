import type { LeaderboardFrom } from '../context';
import { formatRating } from '../../config/display-format';
import type { BoardUi } from '../contracts/board';
import type { AccountUi } from '../contracts/account';
import type { LeaderboardScope, LeaderboardScreenState, LeaderboardUi, LeaderboardView } from '../contracts/leaderboard';
import { type LeaderboardMe, type LeaderboardReply, type LeaderboardRow } from '@wobble/shared/protocol';
import { tabRow, type TabSpec } from '../components/tab-row';
import type { BoardContinent } from '@wobble/shared/protocol';
import { countryName } from '../../data/countries';
import type { ScreenRouter } from '../router';
import { closeButton } from '../components/close-button';
import { emptyState } from '../components/empty-state';
import { playerRow } from '../components/player-row';
import { visibilityChoice } from '../components/visibility-choice';
import { mountHelpTip } from '../components/help-tip';
import { toast } from '../components/toast';
import { insertCard, setCardTitle, type ScreenHandle } from './types';
import { $, esc } from '../dom';
import { applyI18n } from '../i18n-dom';
import { t, type TextKey } from '../../i18n';
import { LEADERBOARD_DEF } from './defs';

const HTML = `<div id="m-leaderboard" class="cv" hidden>
  <div id="lb-scopes"></div>
  <div id="lb-body"></div>
  <div class="row tipped" id="lb-rulesrow" hidden><span class="rl" id="l-lb-rules" data-i18n="screens.leaderboard.rules"></span><span id="lb-rules-help"></span></div>
  <div class="row tipped" id="lb-visrow" hidden><span class="rl" id="l-lb-vis" data-i18n="screens.profile.visibility"></span><span id="lb-vis-help"></span><span class="chips" id="lb-vis" role="group" aria-labelledby="l-lb-vis"></span></div>
  ${closeButton('lb-back', 'screens.common.close')}
</div>`;
export { LEADERBOARD_DEF } from './defs';

const provMark = (): string => `<abbr class="lb-prov" title="${esc(t('screens.leaderboard.provisional'))}">?</abbr>`;

/**
 * One list row on the shared player row (#2326): rank, flag, name (two lines, then ellipsis) and rating; the own row is highlighted.
 * A row with a valid public id links its name to the public profile (#2325). Ranks 1 to 3 carry `place-<rank>` for the medal
 * (#2818); tied players share the rank and so the medal.
 */
export function leaderboardRow(row: LeaderboardRow): string {
  const prov = row.provisional ? provMark() : '';
  return playerRow({
    name: row.name, country: row.country, publicId: row.publicId, you: row.you, cls: row.rank <= 3 ? `place-${row.rank}` : undefined,
    lead: `<span class="lb-rank">${row.rank}</span>`, tail: `<span class="lb-rating">${formatRating(row.rating)}${prov}</span>`,
  });
}

/**
 * The own line under the list for an account that is not listed; empty when the own row is part of the list. A guest (#2322)
 * gets the invitation to sign in and play Ranked, with the Sign in button.
 */
export function leaderboardMe(me: LeaderboardMe, activeDays: number): string {
  const line = (text: string, provisional = false) => `<p class="lb-me">${esc(text)}${provisional ? provMark() : ''}</p>`;
  switch (me.state) {
    case 'listed': return '';
    case 'hidden': return line(t('screens.leaderboard.meHidden', { rating: formatRating(me.rating) }), me.provisional);
    case 'no-entry': return line(t('screens.leaderboard.meNoEntry', { rating: formatRating(me.rating) }), me.provisional);
    case 'unrated': return line(t('screens.leaderboard.meUnrated'));
    case 'inactive': return line(t('screens.leaderboard.meInactive', { days: activeDays }));
    case 'guest': return line(t('screens.leaderboard.meGuest')) + `<button class="btn" id="lb-signin" type="button">${esc(t('screens.leaderboard.signIn'))}</button>`;
  }
}

/** The rules tip (#1699): who is listed, with the window the server reports, and when the regional boards appear. */
export function leaderboardHelp(activeDays: number): string {
  return `${t('screens.leaderboard.activeHint', { days: activeDays })} ${t('screens.leaderboard.regionHint')}`;
}

/**
 * The scope tabs for a reply (#1699): Global and each regional board the reply carries. Global stands alone before a reply and
 * without a regional board, so the row holds its place while the board loads (#2313).
 */
export function leaderboardScopeTabs(reply: LeaderboardReply | null): TabSpec[] {
  const tab = (id: LeaderboardScope, label: string): TabSpec => ({ id, label, controls: 'lb-body', elId: `lb-scope-${id}` });
  return [tab('global', t('screens.leaderboard.scopeGlobal')), ...(reply?.regional ?? []).map(b =>
    tab(b.scope, b.scope === 'continent' ? t(`screens.leaderboard.continent.${b.region as BoardContinent}`) : countryName(b.region)))];
}

/**
 * The per-state body of the leaderboard screen: status line (no account server, loading, error with Retry, empty), list and own
 * line. Every state draws into the same list area, which keeps its size (#2313). A board that is already on screen stays as it is
 * while it reloads: a loading line above it would move every row (#2818); `aria-busy` on the area tells the state.
 */
export function leaderboardBody(view: LeaderboardView, scope: LeaderboardScope = 'global'): string {
  const status = (text: string) => `<p class="lb-status" role="status" aria-live="polite">${esc(text)}</p>`;
  const empty = (key: TextKey) => emptyState({ icon: 'achievement:trophy', text: t(key), textClass: 'lb-status', live: true });
  // Without an account server there is no board at all, signed in or not (#2322 AC-8).
  if (view.status === 'off') return empty('screens.leaderboard.signin');
  const head = view.status === 'loading' && !view.reply ? status(t('screens.leaderboard.loading'))
    : view.status === 'error' ? status(t('screens.leaderboard.error')) + `<button class="btn" id="lb-retry" type="button">${esc(t('screens.leaderboard.retry'))}</button>`
    : '';
  if (!view.reply) return head;
  // The selected board; Global when the reply does not carry it (#1699 AC-10).
  const reply = { ...view.reply, ...view.reply.regional.find(b => b.scope === scope) };
  if (reply.top.length === 0) return head + empty('screens.leaderboard.empty') + leaderboardMe(reply.me, reply.activeDays);
  const outside = reply.me.state === 'listed' && !reply.top.some(r => r.you)
    ? `<li class="lb-gap" aria-hidden="true">⋯</li>${leaderboardRow({ ...reply.me.row, you: true })}` : '';
  return head + `<ol class="lb-list" aria-label="${esc(t('screens.title.leaderboard'))}">${reply.top.map(leaderboardRow).join('')}${outside}</ol>` + leaderboardMe(reply.me, reply.activeDays);
}

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface LeaderboardPorts {
  router: Pick<ScreenRouter, 'show'>;
  cloud?: {
    leaderboard: LeaderboardUi;
    board: BoardUi;
    /** The guest's Sign in button opens the sign-in (#2322). */
    account: Pick<AccountUi, 'open'>;
  } | null;
}
export type LeaderboardHandle = ScreenHandle & {
  /** Opens the screen and remembers `from` for Back; without the account server it shows the sign-in hint (`off`). */
  show(from?: LeaderboardFrom): void;
  /** The opener of the open screen. */
  from(): LeaderboardFrom;
};

/** `back` receives the opener, so Back returns where the player came from. */
export function mountLeaderboard(root: HTMLElement, ctx: LeaderboardPorts, back: (from: LeaderboardFrom) => void): LeaderboardHandle {
  const el = insertCard(root, LEADERBOARD_DEF.id, HTML);
  mountHelpTip($('lb-vis-help'), { label: 'screens.profile.visibility', text: 'screens.profile.visibilityHint' });
  // The rules tip sits in its own row, so a player without a board entry (no Hide-me row) reads it too (#1699 AC-9).
  const rules = mountHelpTip($('lb-rules-help'), { label: 'screens.leaderboard.rules', text: 'screens.leaderboard.activeHint' });
  // The panel text carries the activity window, so `render` writes it: `data-i18n` would put the bare hint back.
  rules.removeAttribute('data-i18n');
  let opener: LeaderboardFrom = 'direct';
  const refresh = (): void => { void ctx.cloud?.leaderboard.refresh(); };
  let shown: string | null = null, shownVisibility: string | null = null;
  function render(): void {
    applyI18n(el);
    if (!el.hidden) setCardTitle(t('screens.title.leaderboard'));
    const view = ctx.cloud?.leaderboard.view() ?? { status: 'off', reply: null };
    const scope = ctx.cloud?.leaderboard.scope() ?? 'global';
    renderScopes(view, scope);
    const body = $('lb-body'), html = leaderboardBody(view, scope);
    // Identical markup keeps its nodes: WebKit drops a click whose pressed node was replaced.
    if (shown !== html) {
      shown = html; body.innerHTML = html;
      body.querySelector('#lb-retry')?.addEventListener('click', refresh);
      body.querySelector('#lb-signin')?.addEventListener('click', () => { ctx.cloud?.account.open(); });
    }
    body.setAttribute('aria-busy', String(view.status === 'loading'));
    $('lb-rulesrow').hidden = view.status === 'off' || !view.reply;
    if (view.reply) rules.textContent = leaderboardHelp(view.reply.activeDays);
    renderVisibility(view);
  }
  /** The scope tabs (#1699), from the first frame on (#2313); none without an account server. The service keeps the selection. */
  function renderScopes(view: LeaderboardView, scope: LeaderboardScope): void {
    const row = $('lb-scopes'), tabs = view.status === 'off' ? [] : leaderboardScopeTabs(view.reply);
    row.hidden = tabs.length === 0;
    if (tabs.length === 0) return;
    row.setAttribute('aria-label', t('screens.leaderboard.scopes'));
    tabRow(row, tabs, scope, id => { ctx.cloud?.leaderboard.select(id as LeaderboardScope); render(); });
  }
  /** Public or Private (#2325 T3): only for a signed-in account whose board entry is in place, never on the guest board (#2322). */
  function renderVisibility(view: LeaderboardView): void {
    const board = ctx.cloud?.board, entry = board?.view();
    const on = !!board && entry?.status === 'ready' && view.status !== 'off' && view.reply?.me.state !== 'guest';
    $('lb-visrow').hidden = !on;
    if (!on) { shownVisibility = null; return; }
    // Rebuilt chips drop their focus, and a background reload re-renders (#1414 AC-4): rebuild only on a change.
    const key = `${entry.visibility}|${entry.saving}`;
    if (shownVisibility === key) return;
    shownVisibility = key;
    visibilityChoice($('lb-vis'), entry.visibility, v => {
      // A failed save leaves the entry as it was, so the key does not change: force the rebuild to show the saved state.
      void board.setVisibility(v).then(() => { render(); refresh(); }, () => { toast(t('screens.profile.boardError')); shownVisibility = null; render(); });
    }, entry.saving);
  }
  /**
   * The service reloads the board while the screen is open (#1438). Any way out hides the card, not only Back, so the service reads
   * where the screen is: a closed menu (`closeMenu` hides `#menu` by class) only covers it, as the menu can open again on this screen.
   */
  const where = (): LeaderboardScreenState => el.hidden ? 'closed' : el.closest('.hidden') ? 'covered' : 'shown';
  $('lb-back').addEventListener('click', () => { ctx.cloud?.leaderboard.close(); back(opener); });
  function show(from: LeaderboardFrom = 'direct'): void {
    opener = from;
    ctx.router.show(LEADERBOARD_DEF.id); render(); ctx.cloud?.leaderboard.open(where);
  }
  render();
  return { el, def: LEADERBOARD_DEF, render, show, from: () => opener };
}
