import type { OnlineReach, OnlineView } from '../../config/online-view';
import { t, type TextKey } from '../../i18n';
import type { AccountUi } from '../contracts/account';
import { applyI18n } from '../i18n-dom';
import { rankLabel, type ModeRank } from './profile-rank';
import { modeScene } from './mode-icons';

/** One card action: hidden actions are not rendered, disabled ones stay visible. */
export interface OnlineCardAction { readonly shown: boolean; readonly disabled: boolean }

/**
 * What the Online card shows. `signed-out`: Ranked asks for sign-in instead of searching. `accounts-off`: no account
 * service, so no Ranked. Quick-Match and Invite a friend stay open to guests.
 * `offline` / `unreachable` (`OnlineView.reach`): the buttons are disabled, a status line and Retry show.
 * `search-running`: a search is under way, so the buttons are disabled and no second search starts.
 */
export interface OnlineCardModel {
  readonly state: 'default' | 'signed-out' | 'accounts-off' | 'offline' | 'unreachable' | 'search-running';
  /** Ranked opens sign-in: accounts on, the initial lookup settled, nobody signed in. Until it settles Ranked reads Ranked and is disabled. */
  readonly signIn: boolean;
  readonly quick: OnlineCardAction;
  readonly ranked: OnlineCardAction;
  readonly friend: OnlineCardAction;
  /** Tournament between devices (#2892): open to guests, like the friend's room. */
  readonly cup: OnlineCardAction;
  readonly retry: OnlineCardAction;
  /** The signed-in player's leaderboard place, shown under the Ranked name; null shows the name alone (signed out, no place). */
  readonly rank: ModeRank | null;
}

const ENABLED: OnlineCardAction = { shown: true, disabled: false };
const DISABLED: OnlineCardAction = { shown: true, disabled: true };
const HIDDEN: OnlineCardAction = { shown: false, disabled: false };
/** Search phases between the start and the end: the card must not start another one. */
const SEARCHING: ReadonlySet<string> = new Set(['waiting', 'connecting', 'found']);

/** What the card reads of the account port: null without the account service. */
export type OnlineCardAccount = Pick<AccountUi, 'ready'> & { readonly view: Pick<AccountUi['view'], 'enabled' | 'session'> };

/**
 * Whether a ranked search can start, the one rule for every Ranked control (this card, Ranked again on the online end screen).
 * `hidden`: no account service, so no Ranked at all. `wait`: the first account lookup has not answered. `sign-in`: nobody is
 * signed in, so Ranked would end in `failed('signin')`. `blocked`: the browser is offline or the server unreachable. `search`: it can start.
 */
export type RankedStart = 'hidden' | 'wait' | 'sign-in' | 'blocked' | 'search';
export function rankedStart(reach: OnlineReach, account: OnlineCardAccount | null | undefined): RankedStart {
  if (!account?.view.enabled) return 'hidden';
  if (!account.ready) return 'wait';
  if (!account.view.session) return 'sign-in';
  return reach === 'ok' ? 'search' : 'blocked';
}

/** Pure: the card state from the online view (search phase and server reach) and the account port. */
export function onlineCardModel(online: OnlineView, account: OnlineCardAccount | null, rank: ModeRank | null = null): OnlineCardModel {
  const ranked = rankedStart(online.reach, account);
  const off = ranked === 'hidden';
  const signIn = ranked === 'sign-in';
  const blocked = online.reach !== 'ok' ? online.reach : SEARCHING.has(online.conn.phase) ? 'search-running' : null;
  const act = blocked ? DISABLED : ENABLED;
  return {
    state: blocked ?? (off ? 'accounts-off' : signIn ? 'signed-out' : 'default'), signIn,
    quick: act, ranked: off ? HIDDEN : ranked === 'wait' ? DISABLED : act, friend: act, cup: act,
    retry: online.reach !== 'ok' ? ENABLED : HIDDEN,
    rank: ranked === 'search' || ranked === 'blocked' ? rank : null,
  };
}

/** The live inputs of `onlineCardModel`; read on every render. */
export interface OnlineCardInput {
  readonly online: OnlineView;
  readonly account: OnlineCardAccount | null;
  /** The leaderboard place of the signed-in player, one of the profile header's ranks (`onePlace`); null without one. */
  readonly rank: ModeRank | null;
}

export interface OnlineCardPorts {
  view(): OnlineCardInput;
  /** Quick-Match: starts the search and shows the search screen. */
  quick(): void;
  /** Ranked (signed in): starts the ranked search and shows the search screen. */
  ranked(): void;
  /** Ranked while signed out: opens sign-in; the ranked search is never reached. */
  signIn(): void;
  /** Invite a friend: opens the lobby (room and code). */
  friend(): void;
  /** Tournament: opens the room this player is in, else the form for a new one. */
  cup(): void;
  /** Try again: forgets the unreachable server and checks the browser again; the card renders after it. */
  retry(): void;
}

export interface OnlineCardHandle { readonly el: HTMLElement; render(): void }

const HTML = `<button type="button" class="modebtn" id="oc-quick">${modeScene('online')}<span class="mode-name" data-i18n="menu.online.quick" data-fit></span></button>
  <button type="button" class="modebtn" id="oc-ranked">${modeScene('ranked')}<span class="mode-name" id="oc-ranked-name" data-fit></span><span class="mode-sub" id="oc-ranked-place" hidden></span></button>
  <button type="button" class="modebtn" id="oc-friend">${modeScene('friend')}<span class="mode-name" data-i18n="menu.online.friend" data-fit></span></button>
  <button type="button" class="modebtn" id="oc-cup">${modeScene('cup')}<span class="mode-name" data-i18n="cup.title" data-fit></span></button>
  <div class="oc-acts">
    <p class="oc-status" id="oc-status" role="status" hidden></p>
    <button type="button" class="btn" id="oc-retry" data-i18n="menu.online.retry" hidden></button>
  </div>`;

/**
 * The Online card of the play screen (`m-sub`): Quick-Match and Ranked start a search, Invite a friend opens the lobby, Tournament its room.
 * The heading `#oc-title` of the play screen's Online group (#1439) sits above the card and names the group only: a card labelled
 * by the same heading made a screen reader say Online twice on entering the group (#1663).
 */
export function mountOnlineCard(container: HTMLElement, ports: OnlineCardPorts): OnlineCardHandle {
  const el = document.createElement('section');
  el.className = 'online-card';
  el.innerHTML = HTML;
  container.append(el);
  const button = (id: string) => el.querySelector<HTMLButtonElement>(`#${id}`)!;
  const quick = button('oc-quick'), ranked = button('oc-ranked'), friend = button('oc-friend'), cup = button('oc-cup'), retry = button('oc-retry');
  const status = el.querySelector<HTMLElement>('#oc-status')!;
  const rankedName = ranked.querySelector<HTMLElement>('.mode-name')!, rankedPlace = ranked.querySelector<HTMLElement>('.mode-sub')!;
  const model = (): OnlineCardModel => { const { online, account, rank } = ports.view(); return onlineCardModel(online, account, rank); };
  quick.addEventListener('click', () => { if (!quick.disabled) ports.quick(); });
  // The click reads the model again: a sign-in that finished since the last render must not open sign-in once more.
  ranked.addEventListener('click', () => { if (!ranked.disabled) { if (model().signIn) ports.signIn(); else ports.ranked(); } });
  friend.addEventListener('click', () => { if (!friend.disabled) ports.friend(); });
  cup.addEventListener('click', () => { if (!cup.disabled) ports.cup(); });
  // Retry hides itself: the focus moves to Quick-Match, or stays on Retry while the browser is still offline.
  retry.addEventListener('click', () => { ports.retry(); render(); if (!quick.disabled) quick.focus(); });
  function render(): void {
    const m = model();
    for (const [b, action] of [[quick, m.quick], [ranked, m.ranked], [friend, m.friend], [cup, m.cup], [retry, m.retry]] as const) {
      b.hidden = !action.shown; b.disabled = action.disabled;
    }
    const line: TextKey | null = m.state === 'offline' ? 'menu.online.offline' : m.state === 'unreachable' ? 'menu.online.unreachable' : null;
    status.hidden = !line; status.textContent = line ? t(line) : '';
    const rankedLabel: TextKey = m.signIn ? 'menu.online.rankedSignIn' : 'menu.online.ranked';
    if (rankedName.dataset.i18n !== rankedLabel) { rankedName.dataset.i18n = rankedLabel; rankedName.textContent = t(rankedLabel); }
    // The place sits below the name in the profile header's wording; without one the button shows the name alone.
    const place = m.rank === null ? '' : rankLabel(m.rank);
    rankedPlace.hidden = place === '';
    if (rankedPlace.textContent !== place) rankedPlace.textContent = place;
  }
  applyI18n(el); render();
  return { el, render };
}
