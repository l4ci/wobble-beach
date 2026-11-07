import type { AccountView, AccountSaveCandidateSummary, UiContext } from '../context';
import type { ScreenDef } from '../router';
import { insertCard, type ScreenHandle } from './types';
import { applyI18n } from '../i18n-dom';
import { $, esc } from '../dom';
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
    <section id="account-deletion" hidden>
      <h3 data-i18n="account.delete.title"></h3>
      <p data-i18n="account.delete.effects"></p>
      <p id="account-delete-status" role="status" aria-live="polite"></p>
      <button id="account-delete-link" class="btn" data-i18n="account.delete.request"></button>
      <div id="account-delete-final" hidden>
        <p data-i18n="account.delete.confirmHint"></p>
        <div class="actions"><button id="account-delete-confirm" class="danger" data-i18n="account.delete.confirm"></button></div>
      </div>
    </section>
    <section id="account-saves" hidden>
      <h3 data-i18n="account.save.title"></h3>
      <p id="account-save-status" role="status" aria-live="polite"></p>
      <div id="account-candidates"></div>
      <div class="actions">
        <button id="account-save-refresh" data-i18n="account.save.refresh"></button>
        <button id="account-snapshots-open" data-i18n="account.save.snapshots"></button>
        <button id="account-new-device" data-i18n="account.save.newDevice" hidden></button>
        <button id="account-cloud-reactivate" data-i18n="account.save.reactivate" hidden></button>
        <button id="account-play-guest" data-i18n="account.save.playGuest"></button>
      </div>
      <div id="account-snapshots"></div>
    </section>
  </div>
  <div class="actions"><button id="account-back" class="primary" data-i18n="screens.common.close"></button></div>
</div>`;

export const ACCOUNT_DEF: ScreenDef = { id: 'm-account', group: 'menu', primary: 'account-back' };
export interface AccountHandle extends ScreenHandle { show(): void }

export function accountModel(view: AccountView): { identity: string; status: string; showForm: boolean; showConfirm: boolean; showLogout: boolean } {
  return {
    identity: view.session ? t(view.session.isAdmin ? 'account.admin' : 'account.player', { id: view.session.accountId }) : t('account.anonymous'),
    status: view.busy ? t('account.busy') : view.status === 'idle' ? '' : t(`account.${view.status}`),
    showForm: !view.session || view.status === 'invalid-link',
    showConfirm: view.pendingConfirmation,
    showLogout: !!view.session,
  };
}

/** Progress summary uses only collection data and never interpolates HTML. */
export function collectionSummary(candidate: AccountSaveCandidateSummary): string {
  const names: string[] = []; let games = 0, wins = 0, xp = 0, best = 0;
  for (const doc of candidate.collection) {
    if (!doc.body || typeof doc.body !== 'object') continue;
    const body = doc.body as Record<string, unknown>;
    if (doc.key.startsWith('profile:') && typeof body.name === 'string') names.push(body.name);
    if (doc.key.startsWith('stats:')) {
      games += typeof body.games === 'number' ? body.games : 0;
      wins += typeof body.wins === 'number' ? body.wins : 0;
      xp += typeof body.xp === 'number' ? body.xp : 0;
    }
    if (doc.key.startsWith('streak:') && typeof body.best === 'number') best = Math.max(best, body.best);
  }
  return t('account.save.summary', { names: names.join(', ') || t('account.save.empty'), count: names.length, games, wins, xp, best });
}

/** Localize generated archive labels without rewriting their durable server names. */
export function snapshotTitle(snapshot: { name: string; revision: number }): string {
  const generated = /^(local|device|account) before revision \d+$/.exec(snapshot.name);
  if (generated) return t('account.save.beforeRevision', { source: t(`account.save.source.${generated[1] as 'local' | 'device' | 'account'}`), revision: snapshot.revision });
  return t('account.save.snapshotName', { name: snapshot.name, revision: snapshot.revision });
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
    $('account-form').style.display = model.showForm ? '' : 'none';
    $('account-confirmation').hidden = !model.showConfirm;
    $('account-logout').hidden = !model.showLogout;
    const saves = account.saves;
    $('account-deletion').hidden = !saves || (!account.view.session && !account.view.pendingDeletion && account.view.deletionStatus !== 'deleted');
    $('account-delete-status').textContent = account.view.deletionStatus && account.view.deletionStatus !== 'idle' ? t(`account.delete.${account.view.deletionStatus}`) : '';
    $('account-delete-final').hidden = !account.view.pendingDeletion;
    $('account-delete-link').hidden = !account.view.session || !!account.view.pendingDeletion;
    ($('account-delete-link') as HTMLButtonElement).disabled = account.view.busy;
    ($('account-delete-confirm') as HTMLButtonElement).disabled = account.view.busy || !account.view.session;

    $('account-saves').hidden = !saves;
    if (saves) {
      const state = saves.view;
      $('account-save-status').textContent = t(`account.save.${state.status}`)
        + (state.status === 'disabled' && !account.view.session ? ` ${t('account.save.disabledSignIn')}` : '');
      $('account-candidates').innerHTML = state.status === 'choose' || state.status === 'conflict'
        ? `<p>${esc(t('account.save.chooseHint'))}</p>` + state.candidates.map(candidate => `<div class="sect" data-candidate="${candidate.source}"><p><b>${esc(t(candidate.localId ? 'account.save.otherTab' : `account.save.source.${candidate.source}`))}</b></p><p>${esc(collectionSummary(candidate))}</p><button id="account-use-${candidate.source}${candidate.localId ? '-'+esc(candidate.localId) : ''}" class="btn" data-source="${candidate.source}" ${candidate.localId ? `data-local-id="${esc(candidate.localId)}"` : ''} ${state.busy ? 'disabled' : ''}>${esc(t(`account.save.use.${candidate.source}`))}</button></div>`).join('') : '';
      $('account-candidates').querySelectorAll<HTMLButtonElement>('[data-source]').forEach(button => button.addEventListener('click', () => { void (button.dataset.localId ? saves.actions.select('local', button.dataset.localId) : saves.actions.select(button.dataset.source as 'local' | 'device' | 'account')); }));
      $('account-snapshots').innerHTML = state.snapshots.map(snapshot => `<div class="sect" data-snapshot-id="${esc(snapshot.id)}"><p><b>${esc(snapshotTitle(snapshot))}</b></p><p>${esc(collectionSummary(snapshot))}</p><button class="btn" data-restore-id="${esc(snapshot.id)}" ${state.busy ? 'disabled' : ''}>${esc(t('account.save.restore'))}</button></div>`).join('');
      $('account-snapshots').querySelectorAll<HTMLButtonElement>('[data-restore-id]').forEach(button => button.addEventListener('click', () => { void saves.actions.restore(button.dataset.restoreId!); }));
      $('account-new-device').hidden = state.status !== 'device-bound';
      $('account-cloud-reactivate').hidden = state.status !== 'disabled' || !account.view.session;
      for (const id of ['account-save-refresh', 'account-new-device', 'account-cloud-reactivate', 'account-play-guest', 'account-snapshots-open']) ($(id) as HTMLButtonElement).disabled = state.busy;
      $('account-snapshots-open').hidden = state.scope === null || !account.view.session || state.scope !== account.view.session.accountId || state.status === 'disabled' || state.status === 'choose';
    }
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
  $('account-save-refresh').addEventListener('click', () => { void ctx.account?.actions.refresh(); void ctx.account?.saves?.actions.refresh(); });
  $('account-snapshots-open').addEventListener('click', () => { void ctx.account?.saves?.actions.loadSnapshots(); });
  $('account-new-device').addEventListener('click', () => { void ctx.account?.saves?.actions.newDevice(); });
  $('account-delete-link').addEventListener('click', () => { void ctx.account?.actions.requestDeletion?.(); });
  $('account-delete-confirm').addEventListener('click', () => { void ctx.account?.actions.confirmDeletion?.(); });
  $('account-cloud-reactivate').addEventListener('click', () => { void ctx.account?.saves?.actions.reactivate?.(); });
  $('account-play-guest').addEventListener('click', () => { void ctx.account?.saves?.actions.playAsGuest(); });
  function show(): void {
    ctx.router.show(ACCOUNT_DEF.id); render();
    // Reading a session never consumes an email link. Only the confirm button sends its token.
    void ctx.account?.actions.refresh();
  }
  applyI18n(el);
  return { el, def: ACCOUNT_DEF, render, show };
}
