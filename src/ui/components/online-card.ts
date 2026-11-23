import type { OnlineReach, OnlineView } from '../../config/online-view';
import { t, type TextKey } from '../../i18n';
import type { AccountView } from '../contracts/account';
import { applyI18n } from '../i18n-dom';
import { modeIcon } from './mode-icons';

/** One card action: hidden actions are not rendered, disabled ones stay visible. */
export interface OnlineCardAction { readonly shown: boolean; readonly disabled: boolean }

/**
 * What the Online card shows. `signed-out`: Ranked asks for sign-in instead of searching. `accounts-off`: no account
 * service, so neither Ranked nor the leaderboard link. Quick-Match and Freund einladen stay open to guests.
 */
export interface OnlineCardModel {
  readonly state: 'default' | 'signed-out' | 'accounts-off';
  readonly quick: OnlineCardAction;
  readonly ranked: OnlineCardAction;
  readonly friend: OnlineCardAction;
  readonly leaderboard: OnlineCardAction;
}

const ENABLED: OnlineCardAction = { shown: true, disabled: false };
const HIDDEN: OnlineCardAction = { shown: false, disabled: false };

/** Pure: the card state from the online view, the account view (null without the account service) and the reach of the server. */
export function onlineCardModel(_online: OnlineView, account: AccountView | null, _reach: OnlineReach): OnlineCardModel {
  if (!account?.enabled) return { state: 'accounts-off', quick: ENABLED, ranked: HIDDEN, friend: ENABLED, leaderboard: HIDDEN };
  return { state: account.session ? 'default' : 'signed-out', quick: ENABLED, ranked: ENABLED, friend: ENABLED, leaderboard: ENABLED };
}

/** The live inputs of `onlineCardModel`; read on every render. */
export interface OnlineCardInput { readonly online: OnlineView; readonly account: AccountView | null; readonly reach: OnlineReach }

export interface OnlineCardPorts {
  view(): OnlineCardInput;
  /** Quick-Match: starts the search and shows the search screen. */
  quick(): void;
  /** Ranked (signed in): starts the ranked search and shows the search screen. */
  ranked(): void;
  /** Ranked while signed out: opens sign-in; the ranked search is never reached. */
  signIn(): void;
  /** Freund einladen: opens the lobby (room and code). */
  friend(): void;
  /** Bestenliste: opens the leaderboard. */
  leaderboard(): void;
}

export interface OnlineCardHandle { readonly el: HTMLElement; render(): void }

const HTML = `<span class="oc-art" aria-hidden="true">${modeIcon('online')}</span>
  <h2 class="oc-title" id="oc-title" data-i18n="menu.online.title"></h2>
  <div class="oc-acts">
    <button type="button" class="btn primary" id="oc-quick" data-i18n="menu.online.quick"></button>
    <button type="button" class="btn primary" id="oc-ranked"></button>
    <button type="button" class="btn" id="oc-friend" data-i18n="menu.online.friend"></button>
  </div>
  <button type="button" class="oc-link" id="oc-leaderboard" data-i18n="menu.online.leaderboard"></button>`;

/** The Online card of the play screen (`m-sub`): Quick-Match and Ranked start a search, Freund einladen opens the lobby, the link opens the leaderboard. */
export function mountOnlineCard(container: HTMLElement, ports: OnlineCardPorts): OnlineCardHandle {
  const el = document.createElement('section');
  el.className = 'online-card'; el.setAttribute('aria-labelledby', 'oc-title');
  el.innerHTML = HTML;
  container.append(el);
  const button = (id: string) => el.querySelector<HTMLButtonElement>(`#${id}`)!;
  const quick = button('oc-quick'), ranked = button('oc-ranked'), friend = button('oc-friend'), leaderboard = button('oc-leaderboard');
  const model = (): OnlineCardModel => { const { online, account, reach } = ports.view(); return onlineCardModel(online, account, reach); };
  quick.addEventListener('click', () => { if (!quick.disabled) ports.quick(); });
  // The click reads the model again: a sign-in that finished since the last render must not open sign-in once more.
  ranked.addEventListener('click', () => { if (!ranked.disabled) { if (model().state === 'signed-out') ports.signIn(); else ports.ranked(); } });
  friend.addEventListener('click', () => { if (!friend.disabled) ports.friend(); });
  leaderboard.addEventListener('click', () => { if (!leaderboard.disabled) ports.leaderboard(); });
  function render(): void {
    const m = model();
    for (const [b, action] of [[quick, m.quick], [ranked, m.ranked], [friend, m.friend], [leaderboard, m.leaderboard]] as const) {
      b.hidden = !action.shown; b.disabled = action.disabled;
    }
    const rankedLabel: TextKey = m.state === 'signed-out' ? 'menu.online.rankedSignIn' : 'menu.online.ranked';
    if (ranked.dataset.i18n !== rankedLabel) { ranked.dataset.i18n = rankedLabel; ranked.textContent = t(rankedLabel); }
  }
  applyI18n(el); render();
  return { el, render };
}
