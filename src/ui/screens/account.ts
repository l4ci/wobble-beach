import type { AccountView, AccountSaveCandidateSummary, UiContext } from '../context';
import { applyI18n } from '../i18n-dom';
import { $, esc } from '../dom';
import { t } from '../../i18n';
import { dangerLink, openConfirm, resetConfirmIdle, setupConfirm } from '../components/confirm';

/** Content of the profile's Konto tab; the profile owns the pane and its Close button. */
const HTML = `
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
    <div id="account-deletion" class="actions" hidden><span class="left">${dangerLink('account-del', 'account.delete.link', 'account.delete.text', 'account.delete.request')}</span></div>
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
    </section>`;

export interface AccountTabHandle {
  render(): void;
  /** The tab became visible: render and read the session. */
  activate(): void;
}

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

export interface AccountDeleteModel {
  visible: boolean; open: boolean;
  stage: 'request' | 'sent' | 'final' | 'deleted' | 'error';
  text: string; goLabel: string | null;
}
/** What the Konto tab's deletion box shows: the link needs a session or a deletion in flight, the box opens on its own once a deletion is under way. */
export function accountDeleteModel(view: AccountView, opened: boolean): AccountDeleteModel {
  const status = view.deletionStatus ?? 'idle';
  const failed = status === 'error' || status === 'unavailable' || status === 'rate-limited';
  const visible = !!view.session || !!view.pendingDeletion || status === 'deleted';
  const open = opened || !!view.pendingDeletion || status !== 'idle';
  if (status === 'deleted') return { visible, open, stage: 'deleted', text: t('account.delete.deleted'), goLabel: null };
  if (view.pendingDeletion) return { visible, open, stage: 'final', text: failed ? t(`account.delete.${status}`) : t('account.delete.finalText'), goLabel: t('account.delete.final') };
  if (failed) return { visible, open, stage: 'error', text: t(`account.delete.${status}`), goLabel: null };
  if (status === 'sent') return { visible, open, stage: 'sent', text: t('account.delete.sentText'), goLabel: null };
  return { visible, open, stage: 'request', text: t('account.delete.text'), goLabel: t('account.delete.request') };
}

/** Renders the account into a pane owned by the profile: sign-in, explicit save selection and account deletion. */
export function mountAccountTab(pane: HTMLElement, ctx: UiContext): AccountTabHandle {
  pane.insertAdjacentHTML('beforeend', HTML);
  let deleteOpened = false;
  function render(): void {
    const account = ctx.account;
    if (!account) return;
    applyI18n(pane);
    const model = accountModel(account.view);
    $('account-identity').textContent = model.identity;
    $('account-status').textContent = model.status;
    $('account-form').hidden = !model.showForm;
    $('account-form').style.display = model.showForm ? '' : 'none';
    $('account-confirmation').hidden = !model.showConfirm;
    $('account-logout').hidden = !model.showLogout;
    const saves = account.saves;
    const del = accountDeleteModel(account.view, deleteOpened);
    $('account-deletion').hidden = !saves || !del.visible;
    $('account-del-text').textContent = del.text;
    $('account-del-go').hidden = del.goLabel === null;
    if (del.goLabel !== null) $('account-del-go').textContent = del.goLabel;
    $('account-del-cancel').textContent = t(del.stage === 'sent' ? 'account.delete.hide' : 'screens.common.cancel');
    $('account-del-cancel').hidden = del.stage === 'deleted' || del.stage === 'error';
    if (del.open) { if ($('account-del-box').hidden) openConfirm('account-del'); }
    else if (!$('account-del-box').hidden) resetConfirmIdle('account-del');
    else $('account-del').hidden = false;
    ($('account-del-go') as HTMLButtonElement).disabled = account.view.busy || (del.stage === 'final' && !account.view.session);
    ($('account-del') as HTMLButtonElement).disabled = account.view.busy;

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
  $('account-save-refresh').addEventListener('click', () => { void ctx.account?.actions.refresh(); void ctx.account?.saves?.actions.refresh(); });
  $('account-snapshots-open').addEventListener('click', () => { void ctx.account?.saves?.actions.loadSnapshots(); });
  $('account-new-device').addEventListener('click', () => { void ctx.account?.saves?.actions.newDevice(); });
  // `deleteOpened` keeps the box open across renders after a click; the account state opens it on its own.
  setupConfirm('account-del', 'account.delete.final', () => {
    const pending = ctx.account?.view.pendingDeletion;
    openConfirm('account-del');
    void (pending ? ctx.account?.actions.confirmDeletion?.() : ctx.account?.actions.requestDeletion?.());
  }, { box: 'account-del-box', countdown: 0, onToggle: open => { deleteOpened = open; } });
  $('account-cloud-reactivate').addEventListener('click', () => { void ctx.account?.saves?.actions.reactivate?.(); });
  $('account-play-guest').addEventListener('click', () => { void ctx.account?.saves?.actions.playAsGuest(); });
  function activate(): void {
    render();
    // Reading a session never consumes an email link. Only the confirm button sends its token.
    void ctx.account?.actions.refresh();
  }
  applyI18n(pane);
  return { render, activate };
}
