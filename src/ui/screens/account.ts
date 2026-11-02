import type { AccountView, UiContext } from '../context';
import type { ScreenDef } from '../router';
import { insertCard, type ScreenHandle } from './types';
import { applyI18n } from '../i18n-dom';
import { $ } from '../dom';
import { t } from '../../i18n';

const HTML = `<div id="m-account" class="cv" hidden>
  <div class="sect">
    <p data-i18n="account.guest"></p>
    <p id="account-identity"></p>
    <p id="account-status" role="status" aria-live="polite"></p>
    <div id="account-confirmation" hidden>
      <p data-i18n="account.confirmHint"></p>
      <button id="account-confirm" class="btn" data-i18n="account.confirm"></button>
    </div>
    <form id="account-form" class="prow">
      <label for="account-email" class="rl" data-i18n="account.email"></label>
      <input id="account-email" type="email" autocomplete="email" maxlength="254" required>
      <button id="account-send" class="btn" type="submit" data-i18n="account.send"></button>
    </form>
    <button id="account-logout" class="btn" data-i18n="account.logout" hidden></button>
    <p data-i18n="account.local"></p>
  </div>
  <div class="actions"><button id="account-back" class="primary" data-i18n="screens.common.back"></button></div>
</div>`;

export const ACCOUNT_DEF: ScreenDef = { id: 'm-account', group: 'menu', primary: 'account-back' };
export interface AccountHandle extends ScreenHandle { show(): void }

export function accountModel(view: AccountView): { identity: string; status: string; showForm: boolean; showConfirm: boolean; showLogout: boolean } {
  return {
    identity: view.session ? t(view.session.isAdmin ? 'account.admin' : 'account.player', { id: view.session.accountId }) : t('account.anonymous'),
    status: view.busy ? t('account.busy') : view.status === 'idle' ? '' : t(`account.${view.status}`),
    showForm: !view.session,
    showConfirm: view.pendingConfirmation,
    showLogout: !!view.session,
  };
}

/** A card with room for later explicit save selection and account deletion. */
export function mountAccount(root: HTMLElement, ctx: UiContext, back: () => void): AccountHandle {
  const el = insertCard(root, ACCOUNT_DEF.id, HTML);
  function render(): void {
    const account = ctx.account;
    if (!account) return;
    applyI18n(el);
    if (!el.hidden) $('m-title').textContent = t('account.title');
    const model = accountModel(account.view);
    $('account-identity').textContent = model.identity;
    $('account-status').textContent = model.status;
    $('account-form').hidden = !model.showForm;
    $('account-confirmation').hidden = !model.showConfirm;
    $('account-logout').hidden = !model.showLogout;
    for (const id of ['account-email', 'account-send', 'account-confirm', 'account-logout']) {
      ($(id) as HTMLButtonElement | HTMLInputElement).disabled = account.view.busy || !account.view.enabled;
    }
  }
  $('account-form').addEventListener('submit', event => {
    event.preventDefault();
    const input = $('account-email') as HTMLInputElement;
    if (input.checkValidity()) { void ctx.account?.actions.requestLink(input.value); input.value = ''; }
  });
  $('account-confirm').addEventListener('click', () => { void ctx.account?.actions.confirm(); });
  $('account-logout').addEventListener('click', () => { void ctx.account?.actions.logout(); });
  $('account-back').addEventListener('click', back);
  function show(): void {
    ctx.router.show(ACCOUNT_DEF.id); render();
    // Reading a session never consumes an email link. Only the confirm button sends its token.
    void ctx.account?.actions.refresh();
  }
  applyI18n(el);
  return { el, def: ACCOUNT_DEF, render, show };
}
