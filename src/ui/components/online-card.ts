import type { OnlineReach, OnlineView } from '../../config/online-view';
import type { AccountView } from '../contracts/account';
import { applyI18n } from '../i18n-dom';
import { modeIcon } from './mode-icons';

/** One card action: hidden actions are not rendered, disabled ones stay visible. */
export interface OnlineCardAction { readonly shown: boolean; readonly disabled: boolean }

/** What the Online card shows. Ranked, the leaderboard link, signed-out, accounts-off and unreachable states extend this model. */
export interface OnlineCardModel {
  readonly state: 'default';
  readonly quick: OnlineCardAction;
  readonly friend: OnlineCardAction;
}

const ENABLED: OnlineCardAction = { shown: true, disabled: false };

/** Pure: the card state from the online view, the account view (null without the account service) and the reach of the server. */
export function onlineCardModel(_online: OnlineView, _account: AccountView | null, _reach: OnlineReach): OnlineCardModel {
  return { state: 'default', quick: ENABLED, friend: ENABLED };
}

/** The live inputs of `onlineCardModel`; read on every render. */
export interface OnlineCardInput { readonly online: OnlineView; readonly account: AccountView | null; readonly reach: OnlineReach }

export interface OnlineCardPorts {
  view(): OnlineCardInput;
  /** Quick-Match: starts the search and shows the search screen. */
  quick(): void;
  /** Freund einladen: opens the lobby (room and code). */
  friend(): void;
}

export interface OnlineCardHandle { readonly el: HTMLElement; render(): void }

const HTML = `<span class="oc-art" aria-hidden="true">${modeIcon('online')}</span>
  <h2 class="oc-title" id="oc-title" data-i18n="menu.online.title"></h2>
  <div class="oc-acts">
    <button type="button" class="btn primary" id="oc-quick" data-i18n="menu.online.quick"></button>
    <button type="button" class="btn" id="oc-friend" data-i18n="menu.online.friend"></button>
  </div>`;

/** The Online card of the play screen (`m-sub`): Quick-Match starts the search, Freund einladen opens the lobby. */
export function mountOnlineCard(container: HTMLElement, ports: OnlineCardPorts): OnlineCardHandle {
  const el = document.createElement('section');
  el.className = 'online-card'; el.setAttribute('aria-labelledby', 'oc-title');
  el.innerHTML = HTML;
  container.append(el);
  const quick = el.querySelector<HTMLButtonElement>('#oc-quick')!, friend = el.querySelector<HTMLButtonElement>('#oc-friend')!;
  quick.addEventListener('click', () => { if (!quick.disabled) ports.quick(); });
  friend.addEventListener('click', () => { if (!friend.disabled) ports.friend(); });
  function render(): void {
    const { online, account, reach } = ports.view();
    const model = onlineCardModel(online, account, reach);
    for (const [button, action] of [[quick, model.quick], [friend, model.friend]] as const) {
      button.hidden = !action.shown; button.disabled = action.disabled;
    }
  }
  applyI18n(el); render();
  return { el, render };
}
