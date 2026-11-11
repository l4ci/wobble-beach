import type { UiContext } from '../context';
import type { AccountSaveCandidateSummary, AccountSaveView, AccountUi, AccountView } from '../contracts/account';
import { applyI18n } from '../i18n-dom';
import { $, esc } from '../dom';
import { t } from '../../i18n';
import { parseDocKey } from '../../storage/doc-keys';
import type { TextKey } from '../../i18n';
import { dangerLink, openConfirm, resetConfirmIdle, setupConfirm } from '../components/confirm';
import { pickSoleProfileSave } from '../components/sole-profile-save';
import { loginCodeHtml, mountLoginCode } from '../components/login-code';

/** Content of the profile's Konto tab; the profile owns the pane and its Close button. */
const HTML = `
    <div class="prow"><p id="account-identity"></p><button id="account-logout" class="btn" data-i18n="account.logout" hidden></button></div>
    <div id="account-status" class="kstatus" role="status" aria-live="polite"></div>
    <form id="account-form" class="prow">
      <label for="account-email" class="rl" data-i18n="account.email"></label>
      <input id="account-email" type="email" autocomplete="email" maxlength="254" required>
      <button id="account-send" class="btn" type="submit"></button>
    </form>
    ${loginCodeHtml('account-code')}
    <div id="account-candidates"></div>
    <p id="account-guest-link" hidden><button class="link" data-link="guest" data-i18n="account.link.guest"></button></p>
    <p id="account-note" class="mute"></p>
    <div id="account-deletion" class="actions" hidden><span class="left">${dangerLink('account-del', 'account.delete.link', 'account.delete.text', 'account.delete.request')}</span></div>
    <section id="account-backups" hidden>
      <button id="account-backups-back" class="btn" data-back data-i18n="account.backups.back"></button>
      <h3 data-i18n="account.backups.title"></h3>
      <div id="account-snapshots"></div>
    </section>`;

export interface AccountTabHandle {
  render(): void;
  /** The tab became visible: render and read the session. */
  activate(): void;
}

type Tone = 'neutral' | 'ok' | 'info' | 'warn' | 'error';
export type KontoAction = 'confirm' | 'connect' | 'reactivate' | 'refresh';
export interface KontoStatus {
  readonly tone: Tone;
  /** i18n key of the status text; `hint` is the key of the second line. */
  readonly text: TextKey;
  readonly hint?: TextKey;
  readonly hintArgs?: Record<string, string>;
  readonly action?: KontoAction;
  readonly link?: 'backups';
}
export interface KontoModel {
  readonly identity: string;
  readonly form: 'hidden' | 'send' | 'resend';
  /** The field for the code from the sign-in mail: only while a mail is on its way and a code can still be tried. */
  readonly showCode: boolean;
  readonly status: KontoStatus;
  readonly showCandidates: boolean;
  readonly showGuestLink: boolean;
  readonly showLogout: boolean;
  readonly showLocalNote: boolean;
}

const st = (tone: Tone, key: string, extra: Pick<KontoStatus, 'action' | 'link'> = {}): KontoStatus =>
  ({ tone, text: key as TextKey, hint: `${key}.hint` as TextKey, ...extra });
const ACCOUNT_STATUS: Record<Exclude<AccountView['status'], 'idle'>, KontoStatus> = {
  'signed-out': { tone: 'neutral', text: 'account.status.signed-out' },
  sent: st('info', 'account.status.sent'),
  error: st('error', 'account.status.error'),
  'invalid-link': st('error', 'account.status.invalid-link'),
  'wrong-browser': st('error', 'account.status.wrong-browser'),
  'wrong-code': st('error', 'account.status.wrong-code'),
  'code-locked': st('error', 'account.status.code-locked'),
  'code-expired': st('error', 'account.status.code-expired'),
  'rate-limited': st('warn', 'account.status.rate-limited'),
  unavailable: st('warn', 'account.status.unavailable'),
  'cloud-deleted': st('warn', 'account.status.cloud-deleted'),
};

/** Save status of a signed-in player: one tone, one text, at most one action. */
function saveStatus(session: NonNullable<AccountView['session']>, saves: AccountSaveView | undefined): KontoStatus {
  switch (saves?.status) {
    case 'choose': case 'conflict': return st('warn', 'account.status.choose');
    case 'device-bound': return st('warn', 'account.status.device-bound', { action: 'connect' });
    case 'disabled': return st('warn', 'account.status.disabled', { action: 'reactivate' });
    case 'paused': return st('error', 'account.status.paused', { action: 'refresh' });
    case 'error': return st('error', 'account.status.saveError', { action: 'refresh' });
    case 'rate-limited': return st('warn', 'account.status.saveRateLimited', { action: 'refresh' });
    case 'local-error': return st('error', 'account.status.local-error', { action: 'refresh' });
    default: // ready, pending, and the moment before the save view exists
      return st('ok', 'account.status.synced', saves && saves.scope === session.accountId ? { link: 'backups' } : {});
  }
}

/** The one ordered rule behind the Konto tab: identity, e-mail form, one status line with at most one action. */
export function kontoModel(view: AccountView, saves: AccountSaveView | undefined): KontoModel {
  const session = view.session;
  const identity = !session ? t('account.identity.guest')
    : (session.email ? t('account.identity.signedIn', { email: session.email }) : t('account.identity.signedInNoEmail')) + (session.isAdmin ? t('account.identity.adminSuffix') : '');
  const base = { identity, showLogout: !!session, showCode: false, showCandidates: false, showGuestLink: false, showLocalNote: false };
  // A received link wins over everything, also in a browser that is already signed in.
  if (view.pendingConfirmation) {
    const pending = st('info', 'account.status.pending', { action: 'confirm' });
    // The link names the account it was sent to, so a link meant for someone else is visible before it is confirmed.
    return { ...base, form: 'resend', status: view.pendingAccount ? { ...pending, hint: 'account.status.pending.for' as TextKey, hintArgs: { account: view.pendingAccount } } : pending };
  }
  if (!session) {
    if (view.status === 'idle') return { ...base, form: 'send', status: { tone: 'neutral', text: 'account.status.guest' }, showLocalNote: true };
    // A wrong code keeps the field: the mail is still valid. A locked or expired code asks for a new mail instead.
    const codeOpen = view.status === 'sent' || view.status === 'wrong-code';
    return { ...base, form: codeOpen ? 'resend' : 'send', showCode: codeOpen && view.enabled, status: ACCOUNT_STATUS[view.status] };
  }
  if (view.status === 'invalid-link' || view.status === 'wrong-browser') return { ...base, form: 'resend', status: ACCOUNT_STATUS[view.status] };
  const status = saveStatus(session, saves);
  return {
    ...base, form: 'hidden', status,
    showCandidates: saves?.status === 'choose' || saves?.status === 'conflict',
    showGuestLink: !!saves?.guestHeld,
    showLocalNote: status.tone === 'ok',
  };
}

/** Progress summary uses only collection data and never interpolates HTML. */
export function collectionSummary(candidate: AccountSaveCandidateSummary): string {
  const names: string[] = []; let games = 0, wins = 0, xp = 0, best = 0;
  for (const doc of candidate.collection) {
    if (!doc.body || typeof doc.body !== 'object') continue;
    const body = doc.body as Record<string, unknown>;
    const key = parseDocKey(doc.key);
    if (key?.kind === 'profile' && typeof body.name === 'string') names.push(body.name);
    if (key?.kind === 'stats') {
      games += typeof body.games === 'number' ? body.games : 0;
      wins += typeof body.wins === 'number' ? body.wins : 0;
      xp += typeof body.xp === 'number' ? body.xp : 0;
    }
    if (key?.kind === 'streak' && typeof body.best === 'number') best = Math.max(best, body.best);
  }
  return t('account.save.summary', { names: names.join(', ') || t('account.save.empty'), count: names.length, games, wins, xp, best });
}

/** Localize generated archive labels without rewriting their durable server names. */
export function snapshotTitle(snapshot: { name: string; revision: number }): string {
  const generated = /^(local|device|account) before revision \d+$/.exec(snapshot.name);
  if (generated) return t('account.save.beforeRevision', { source: t(`account.save.source.${generated[1] as 'local' | 'device' | 'account'}`), revision: snapshot.revision });
  return t('account.save.snapshotName', { name: snapshot.name, revision: snapshot.revision });
}

/** Konto tab body: the main view or the backup list (a sub-view with its own Back). */
let kontoSub: 'main' | 'backups' = 'main';

const lastHtml = new WeakMap<object, string>();
/** Assign only on change: WebKit drops a click whose target is replaced between pointerdown and pointerup. */
function setHtml(el: HTMLElement, html: string): boolean {
  if (lastHtml.get(el) === html) return false;
  lastHtml.set(el, html);
  el.innerHTML = html;
  return true;
}

function statusHtml(status: KontoStatus, disabled: boolean): string {
  const hint = status.hint ? t(status.hint, status.hintArgs) : '';
  const off = disabled ? ' disabled' : '';
  const action = status.action
    ? `<button class="btn${status.action === 'confirm' || status.action === 'connect' ? ' primary' : ''}" data-action="${status.action}"${off}>${esc(t(`account.action.${status.action}`))}</button>` : '';
  const link = status.link ? `<button class="link" data-link="${status.link}"${off}>${esc(t(`account.link.${status.link}`))}</button>` : '';
  return `<span class="kdot ${status.tone}"></span><span class="kt">${esc(t(status.text))}${hint ? `<small>${esc(hint)}</small>` : ''}</span>${action}${link}`;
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
  if (failed) return { visible, open, stage: 'error', text: t(`account.delete.${status}`), goLabel: t('account.delete.request') };
  if (status === 'sent') return { visible, open, stage: 'sent', text: t('account.delete.sentText'), goLabel: null };
  return { visible, open, stage: 'request', text: t('account.delete.text'), goLabel: t('account.delete.request') };
}

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface AccountPorts {
  account?: AccountUi;
}

/** Renders the account into a pane owned by the profile: sign-in, one status line, explicit save selection and account deletion. */
export function mountAccountTab(pane: HTMLElement, ctx: AccountPorts): AccountTabHandle {
  pane.insertAdjacentHTML('beforeend', HTML);
  kontoSub = 'main';
  let lastText = '';
  let deleteOpened = false;
  const code = mountLoginCode('account-code', raw => { void ctx.account?.actions.submitCode(raw); });
  let wasBusy = false, lastStatus: AccountView['status'] | null = null;
  function render(): void {
    const account = ctx.account;
    if (!account) return;
    applyI18n(pane);
    const saves = account.saves;
    const model = kontoModel(account.view, saves?.view);
    // The backup list only exists while the status offers it; a state change (for example to choose) closes it.
    if (kontoSub === 'backups' && !model.status.link) kontoSub = 'main';
    $('account-backups').hidden = kontoSub !== 'backups';

    $('account-identity').textContent = model.identity;
    $('account-logout').hidden = !model.showLogout;
    const disabled = account.view.busy || !!saves?.view.busy;
    // The line is one live region: it speaks when its text changes, not when only a button state changes.
    const live = $('account-status');
    const html = statusHtml(model.status, disabled);
    const text = t(model.status.text);
    if (lastHtml.get(live) !== html) { live.setAttribute('aria-live', text === lastText ? 'off' : 'polite'); setHtml(live, html); lastText = text; }
    code.show(model.showCode); code.setBusy(account.view.busy);
    // A busy field is disabled and loses focus. After a wrong code the player can type again at once; a new mail clears the old digits.
    if (wasBusy && !account.view.busy && account.view.status === 'wrong-code') code.retry();
    if (account.view.status === 'sent' && lastStatus !== 'sent') code.clear();
    wasBusy = account.view.busy; lastStatus = account.view.status;
    $('account-form').hidden = model.form === 'hidden';
    $('account-form').style.display = model.form === 'hidden' ? 'none' : '';
    $('account-send').textContent = t(model.form === 'resend' ? 'account.resend' : 'account.send');
    $('account-guest-link').hidden = !model.showGuestLink;
    $('account-note').hidden = !model.showLocalNote;
    $('account-note').textContent = model.showLocalNote ? t(account.view.session ? 'account.note.local' : 'account.note.guest') : '';
    const del = accountDeleteModel(account.view, deleteOpened);
    $('account-deletion').hidden = !saves || !del.visible;
    $('account-del-text').textContent = del.text;
    $('account-del-go').hidden = del.goLabel === null;
    if (del.goLabel !== null) $('account-del-go').textContent = del.goLabel;
    $('account-del-cancel').textContent = t(del.stage === 'sent' || del.stage === 'error' ? 'account.delete.hide' : 'screens.common.cancel');
    $('account-del-cancel').hidden = del.stage === 'deleted';
    if (del.open) { if ($('account-del-box').hidden) openConfirm('account-del'); }
    else if (!$('account-del-box').hidden) resetConfirmIdle('account-del');
    else $('account-del').hidden = false;
    ($('account-del-go') as HTMLButtonElement).disabled = account.view.busy || (del.stage === 'final' && !account.view.session);
    ($('account-del') as HTMLButtonElement).disabled = account.view.busy;

    const state = saves?.view;
    setHtml($('account-candidates'), model.showCandidates && state
      ? state.candidates.map(candidate => `<div class="sect" data-candidate="${candidate.source}"><p><b>${esc(t(candidate.localId ? 'account.save.otherTab' : `account.save.source.${candidate.source}`))}</b></p><p>${esc(collectionSummary(candidate))}</p><button id="account-use-${candidate.source}${candidate.localId ? '-'+esc(candidate.localId) : ''}" class="btn${candidate.source === 'account' && !candidate.localId ? ' primary' : ''}" data-source="${candidate.source}" ${candidate.localId ? `data-local-id="${esc(candidate.localId)}"` : ''} ${state.busy ? 'disabled' : ''}>${esc(t(`account.save.use.${candidate.source}`))}</button></div>`).join('') : '');
    setHtml($('account-snapshots'), kontoSub === 'backups' && state
      ? state.snapshots.map(snapshot => `<div class="sect" data-snapshot-id="${esc(snapshot.id)}"><p><b>${esc(snapshotTitle(snapshot))}</b></p><p>${esc(collectionSummary(snapshot))}</p><button class="btn" data-restore-id="${esc(snapshot.id)}" ${state.busy ? 'disabled' : ''}>${esc(t('account.save.restore'))}</button></div>`).join('') : '');
    for (const id of ['account-email', 'account-send', 'account-logout']) {
      ($(id) as HTMLButtonElement | HTMLInputElement).disabled = account.view.busy || !account.view.enabled;
    }
  }
  $('account-form').addEventListener('submit', event => {
    event.preventDefault();
    const input = $('account-email') as HTMLInputElement;
    if (input.checkValidity()) { void ctx.account?.actions.requestLink(input.value); input.value = ''; }
  });
  $('account-logout').addEventListener('click', () => { void ctx.account?.actions.logout(); });
  // `deleteOpened` keeps the box open across renders after a click; the account state opens it on its own.
  setupConfirm('account-del', 'account.delete.final', () => {
    const pending = ctx.account?.view.pendingDeletion;
    openConfirm('account-del');
    void (pending ? ctx.account?.actions.confirmDeletion?.() : ctx.account?.actions.requestDeletion?.());
  }, { box: 'account-del-box', countdown: 0, onToggle: open => { deleteOpened = open; },
    // A failed stage stays open while its status lasts, so Ausblenden also clears the status.
    onCancel: () => { ctx.account?.actions.dismissDeletion?.(); } });
  // The status line and the lists are rebuilt on render, so their buttons are handled by delegation.
  pane.addEventListener('click', event => {
    const el = (event.target as Element | null)?.closest?.<HTMLElement>('[data-action],[data-link],[data-source],[data-restore-id],[data-back]');
    const account = ctx.account;
    if (!el || !account) return;
    const { action, link, source, restoreId, localId } = el.dataset;
    if (action === 'confirm') void confirmLink(account);
    else if (action === 'connect') void account.saves?.actions.newDevice();
    else if (action === 'reactivate') void account.saves?.actions.reactivate?.();
    else if (action === 'refresh') { void account.actions.refresh(); void account.saves?.actions.refresh(); }
    else if (link === 'backups') { kontoSub = 'backups'; void account.saves?.actions.loadSnapshots(); render(); }
    else if (link === 'guest') void account.saves?.actions.playAsGuest();
    else if (source) void (localId ? account.saves?.actions.select('local', localId) : account.saves?.actions.select(source as 'local' | 'device' | 'account'));
    else if (restoreId) void account.saves?.actions.restore(restoreId);
    else if (el.hasAttribute('data-back')) { kontoSub = 'main'; render(); }
  });
  /** The link's confirm is the one click: when the account save is the only one with a profile it is chosen right away. */
  async function confirmLink(account: AccountUi): Promise<void> {
    await account.actions.confirm();
    await pickSoleProfileSave(account.saves);
  }
  function activate(): void {
    kontoSub = 'main';
    render();
    // Reading a session never consumes an email link. Only the confirm button sends its token.
    void ctx.account?.actions.refresh();
  }
  applyI18n(pane);
  return { render, activate };
}
