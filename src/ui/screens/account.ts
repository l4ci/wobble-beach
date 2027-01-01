import { boardName, normalizedEmail } from '@wobble/shared/protocol';
import { toast } from '../components/toast';
import type { AccountSaveView, AccountUi, AccountView } from '../contracts/account';
import { applyI18n } from '../i18n-dom';
import { $, closestTarget, esc } from '../dom';
import { t } from '../../i18n';
import type { TextKey } from '../../i18n';
import { accountStatusHintKey, accountStatusKey, type AccountStatusId } from '../text-keys';
import { dangerAsk, openConfirm, resetConfirmIdle, setupConfirm } from '../components/confirm';
import { pickSoleProfileSave } from '../components/sole-profile-save';
import { loginCodeHtml, mountLoginCode } from '../components/login-code';
import { mountSignOutOthers, signOutOthersHtml } from '../components/sign-out-others';
import { legalLinksHost, renderLegalLinks } from '../legal/links';
import { closeButton } from '../components/close-button';
import { beachPart, profileFigure } from '../components/beach-picture';
import { emptyFigure, emptyState } from '../components/empty-state';
import { profileHero } from '../components/profile-hero';
import { fitLooks } from '../components/fit-looks';
import { foldHtml, mountFold } from '../components/fold';
import { mountProfileVisibility, profileVisibilityHtml, type ProfileVisibilityPorts } from '../components/profile-visibility';
import type { SessionQuery, SessionView } from '../context';
import type { HomeReturn, ScreenRouter } from '../router';
import { insertCard, setCardTitle, type ScreenHandle } from './types';
import { ACCOUNT_DEF } from './defs';

export { collectionSummary } from '../components/collection-summary';

const HTML = `<div id="m-account" class="cv menu-style" hidden>
    <div id="account-hero" hidden></div>
    <div class="ac-panel" id="account-state">
      <div id="account-status" class="kstatus" role="status" aria-live="polite"></div>
      <div class="ac-row" id="account-who"><p id="account-identity"></p><button id="account-logout" class="btn" type="button" data-i18n="account.logout" hidden></button></div>
      <div id="account-tag" class="ac-row account-tag" role="group" aria-labelledby="account-tag-label" hidden><span class="ac-two"><small id="account-tag-label" data-i18n="account.tag.label"></small><span id="account-tag-value"></span></span><button id="account-tag-copy" type="button" class="btn" data-i18n="account.tag.copy"></button></div>
    </div>
    <form id="account-form" class="ac-form" novalidate>
      <label for="account-email" class="sr-only" data-i18n="account.email"></label>
      <input id="account-email" type="email" autocomplete="email" maxlength="254" data-i18n-placeholder="account.email" required>
      <button id="account-send" class="btn primary" type="submit"></button>
    </form>
    ${loginCodeHtml('account-code')}
    ${profileVisibilityHtml}
    ${foldHtml('account-manage', 'account.manage', 'account.manage.sub', `<div class="menu-card ac-manage">
      ${signOutOthersHtml('account-others')}
      <div id="account-deletion" class="actions" hidden><span class="left">${dangerAsk('account-del', 'account.delete.link', 'account.delete.text', 'account.delete.request')}</span></div>
    </div>`)}
    ${legalLinksHost('account-legal')}
    ${closeButton('ac-back', 'screens.common.close')}
  </div>`;

export { ACCOUNT_DEF } from './defs';

export interface AccountHandle extends ScreenHandle {
  /** Shows the window and reads the session; `visibility` (Change on the leaderboard) brings that choice into view. */
  show(section?: 'visibility'): void;
  /** Close the window to the home screen; the app's close rules call it last. */
  close(): void;
}

type Tone = 'neutral' | 'ok' | 'info' | 'warn' | 'error';
export type KontoAction = 'confirm' | 'connect' | 'reactivate' | 'refresh' | 'resolve';
export interface KontoStatus {
  readonly tone: Tone;
  /** i18n key of the status text; `hint` is the key of the second line. */
  readonly text: TextKey;
  readonly hint?: TextKey;
  readonly hintArgs?: Record<string, string>;
  readonly action?: KontoAction;
}
export interface KontoModel {
  readonly identity: string;
  readonly tag?: string;
  readonly form: 'hidden' | 'send' | 'resend';
  /** The field for the code from the sign-in mail: only while a mail is on its way and a code can still be tried. */
  readonly showCode: boolean;
  /** Null for a guest who did nothing yet: the picture above the form says it all. */
  readonly status: KontoStatus | null;
  readonly showLogout: boolean;
}

const st = (tone: Tone, id: AccountStatusId, extra: Pick<KontoStatus, 'action'> = {}): KontoStatus =>
  ({ tone, text: accountStatusKey(id), hint: accountStatusHintKey(id), ...extra });
const ACCOUNT_STATUS: Record<Exclude<AccountView['status'], 'idle'>, KontoStatus> = {
  'signed-out': { tone: 'neutral', text: 'account.status.signed-out' },
  sent: st('info', 'sent'),
  error: st('error', 'error'),
  email: st('error', 'email'),
  'save-choice-pending': st('warn', 'save-choice-pending', { action: 'resolve' }),
  'unsent-changes': st('warn', 'unsent-changes'),
  'invalid-link': st('error', 'invalid-link'),
  'wrong-browser': st('error', 'wrong-browser'),
  'wrong-code': st('error', 'wrong-code'),
  'code-locked': st('error', 'code-locked'),
  'code-expired': st('error', 'code-expired'),
  'rate-limited': st('warn', 'rate-limited'),
  unavailable: st('warn', 'unavailable'),
  'cloud-deleted': st('warn', 'cloud-deleted'),
};

/** Save status of a signed-in player: one tone, one text, at most one action. */
function saveStatus(saves: AccountSaveView | undefined): KontoStatus {
  switch (saves?.status) {
    case 'conflict': return st('warn', 'conflict', { action: 'resolve' });
    case 'device-bound': return st('warn', 'device-bound', { action: 'connect' });
    case 'disabled': return st('warn', 'disabled', { action: 'reactivate' });
    case 'paused': return st('error', 'paused', { action: 'refresh' });
    case 'error': return st('error', 'saveError', { action: 'refresh' });
    case 'rate-limited': return st('warn', 'saveRateLimited', { action: 'refresh' });
    case 'local-error': return st('error', 'local-error', { action: 'refresh' });
    case 'ready': return st('ok', 'synced');
    // On its way, or not known: before the first save read and after a refused one.
    default: return { tone: 'neutral', text: 'account.line.saving' };
  }
}

/** The one ordered rule behind the Account window: identity, e-mail form, one status line with at most one action. */
export function kontoModel(view: AccountView, saves: AccountSaveView | undefined, name = ''): KontoModel {
  const session = view.session;
  const identity = !session ? t('account.identity.guest')
    : (session.email ? t('account.identity.signedIn', { email: session.email }) : t('account.identity.signedInNoEmail')) + (session.isAdmin ? t('account.identity.adminSuffix') : '');
  const tag = session?.tag === undefined ? {} : { tag: `${boardName(name) ?? ''}#${session.tag}` };
  const base = { ...tag, identity, showLogout: !!session, showCode: false };
  // A received link wins over everything, also in a browser that is already signed in.
  if (view.pendingConfirmation) {
    const pending = st('info', 'pending', { action: 'confirm' });
    // The link names the account it was sent to, so a link meant for someone else is visible before it is confirmed.
    return { ...base, form: 'resend', status: view.pendingAccount ? { ...pending, hint: 'account.status.pending.for', hintArgs: { account: view.pendingAccount } } : pending };
  }
  if (!session) {
    if (view.status === 'idle') return { ...base, form: 'send', status: null };
    // A wrong code keeps the field: the mail is still valid. A locked or expired code asks for a new mail instead.
    const codeOpen = view.status === 'sent' || view.status === 'wrong-code';
    return { ...base, form: codeOpen ? 'resend' : 'send', showCode: codeOpen && view.enabled, status: ACCOUNT_STATUS[view.status] };
  }
  if (view.status === 'invalid-link' || view.status === 'wrong-browser') return { ...base, form: 'resend', status: ACCOUNT_STATUS[view.status] };
  const status = view.status === 'save-choice-pending' && saves?.status === 'conflict'
    ? ACCOUNT_STATUS['save-choice-pending']
    : view.status === 'unsent-changes' ? ACCOUNT_STATUS['unsent-changes'] : saveStatus(saves);
  return { ...base, form: 'hidden', status };
}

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
    ? `<button class="btn${status.action === 'confirm' || status.action === 'connect' || status.action === 'resolve' ? ' primary' : ''}" data-action="${status.action}"${off}>${esc(t(`account.action.${status.action}`))}</button>` : '';
  return `<span class="kdot ${status.tone}"></span><span class="kt">${esc(t(status.text))}${hint ? `<small>${esc(hint)}</small>` : ''}</span>${action}`;
}

export interface AccountDeleteModel {
  visible: boolean; open: boolean;
  stage: 'request' | 'sent' | 'final' | 'deleted' | 'error';
  text: string; goLabel: string | null;
}
/** What the Account window's deletion box shows: the link needs a session or a deletion in flight, the box opens on its own once a deletion is under way. */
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

/** The looks of the window, roomiest first (profile.css): smaller gaps and picture, no picture, and the gaps almost closed. */
const LOOKS = [[], ['ac-snug'], ['ac-nopic'], ['ac-snug', 'ac-nopic'], ['ac-snug', 'ac-nopic', 'ac-tight']];

/** The deletion in a few words, for the closed "Manage account" line (#3260). */
function deletionNote(del: AccountDeleteModel): string | null {
  if (del.stage === 'sent') return t('account.manage.mail');
  // Waiting for the last press; a failed try says why instead.
  if (del.stage === 'final') return del.text === t('account.delete.finalText') ? t('account.manage.confirm') : del.text;
  return del.stage === 'request' ? null : del.text;
}

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface AccountPorts extends ProfileVisibilityPorts {
  router: Pick<ScreenRouter, 'show'>;
  home: Pick<HomeReturn, 'to'>;
  session: Pick<SessionView, 'profile' | 'profiles'>;
  query: Pick<SessionQuery, 'features'>;
  cloud?: (NonNullable<ProfileVisibilityPorts['cloud']> & { account: AccountUi }) | null;
}

/**
 * The Account window (#2888): sign-in, one status line, the conflict popup trigger, who sees the player, and leaving. `close` runs for the
 * X and for Escape; it owns the back rules and ends in `handle.close()`.
 */
export function mountAccount(root: HTMLElement, ctx: AccountPorts, close?: () => void): AccountHandle {
  const el = insertCard(root, ACCOUNT_DEF.id, HTML);
  const s = ctx.session, visibility = mountProfileVisibility(ctx), hero = beachPart($('account-hero'));
  const manage = mountFold('account-manage', 'account.manage.sub');
  const flat = typeof matchMedia === 'function' ? matchMedia('(max-height:450px)') : null;
  const fit = (): void => { if (!el.hidden) fitLooks(el, LOOKS); };
  // A fold that opens, a text that arrives or a turned phone changes what fits.
  if (typeof ResizeObserver !== 'undefined') {
    const sizes = new ResizeObserver(() => { requestAnimationFrame(fit); });
    for (const part of [el, ...el.children]) sizes.observe(part);
  }
  flat?.addEventListener('change', () => { render(); });
  /** The player of the picture and the tag: the profile the account shows, else the active one. */
  const player = () => {
    const id = ctx.cloud?.board.view().boardProfileId;
    return s.profiles.find(profile => profile.id === id) ?? s.profile;
  };
  let lastText = '';
  let deleteOpened = false;
  let emailInvalid = false;
  const code = mountLoginCode('account-code', raw => { void signInWithCode(raw); });
  const others = mountSignOutOthers('account-others', () => ctx.cloud?.account);
  let submitting = false, wasBusy = false, lastStatus: AccountView['status'] | null = null;
  function render(): void {
    const account = ctx.cloud?.account;
    if (!account) return;
    applyI18n(el);
    if (!el.hidden) setCardTitle(t('account.title'));
    renderLegalLinks($('account-legal'));
    const saves = account.saves;
    const model = kontoModel(account.view, saves?.view, player()?.name ?? '');

    $('account-tag').hidden = model.tag === undefined;
    $('account-tag-value').textContent = model.tag ?? '';
    renderIdentity(account.view.session?.email ?? null, model.identity);
    renderHero(!!account.view.session, model.form);
    $('account-who').hidden = !account.view.session;
    $('account-logout').hidden = !model.showLogout;
    const disabled = account.view.busy || !!saves?.view.busy;
    // The line is one live region: it speaks when its text changes, not when only a button state changes.
    const live = $('account-status');
    const status = emailInvalid && model.form !== 'hidden' ? st('error', 'email') : model.status;
    live.hidden = !status; $('account-state').hidden = !status && !account.view.session;
    const html = status ? statusHtml(status, disabled) : '';
    const text = status ? t(status.text) : '';
    $('account-email').setAttribute('aria-invalid', String(emailInvalid || account.view.status === 'email'));
    if (lastHtml.get(live) !== html) { live.setAttribute('aria-live', text === lastText ? 'off' : 'polite'); setHtml(live, html); lastText = text; }
    code.show(model.showCode); code.setBusy(account.view.busy);
    // A busy field is disabled and loses focus. After a wrong code the player can type again at once; a new mail clears the old digits.
    // A session read that keeps an earlier wrong code takes no focus.
    if (wasBusy && !account.view.busy && account.view.status === 'wrong-code' && (submitting || lastStatus !== 'wrong-code')) code.retry();
    if (account.view.status === 'sent' && lastStatus !== 'sent') code.clear();
    wasBusy = account.view.busy; lastStatus = account.view.status;
    $('account-form').hidden = model.form === 'hidden';
    $('account-form').style.display = model.form === 'hidden' ? 'none' : '';
    $('account-send').textContent = t(model.form === 'resend' ? 'account.resend' : 'account.send');
    visibility.render();
    others.render();
    const del = accountDeleteModel(account.view, deleteOpened);
    $('account-deletion').hidden = !saves || !del.visible;
    $('account-del-text').textContent = del.text;
    $('account-del-go').hidden = del.goLabel === null;
    if (del.goLabel !== null) $('account-del-go').textContent = del.goLabel;
    $('account-del-cancel').textContent = t(del.stage === 'sent' || del.stage === 'error' ? 'account.delete.hide' : 'screens.common.cancel');
    $('account-del-cancel').hidden = del.stage === 'deleted';
    // The two actions that end something stay folded (#3260). A step under way opens them; a guest who still has one sees it directly.
    $('account-manage').hidden = $('account-others-row').hidden && $('account-deletion').hidden;
    manage.render({ bare: !account.view.session, due: del.open || !$('account-others-box').hidden, note: deletionNote(del) ?? others.note() });
    if (del.open) { if ($('account-del-box').hidden) openConfirm('account-del'); }
    else if (!$('account-del-box').hidden) resetConfirmIdle('account-del');
    else $('account-del').hidden = false;
    $<HTMLButtonElement>('account-del-go').disabled = account.view.busy || (del.stage === 'final' && !account.view.session);
    $<HTMLButtonElement>('account-del').disabled = account.view.busy;

    for (const id of ['account-email', 'account-send', 'account-logout']) {
      $<HTMLButtonElement | HTMLInputElement>(id).disabled = account.view.busy || !account.view.enabled;
    }
    fit();
  }
  /** The address on its own line under the words, one text for both. */
  function renderIdentity(email: string | null, identity: string): void {
    const at = email === null ? -1 : identity.indexOf(email);
    setHtml($('account-identity'), at < 0 ? esc(identity) : `<small>${esc(identity.slice(0, at))}</small><b>${esc(email!)}</b>${esc(identity.slice(at + email!.length))}`);
  }
  /** A guest sees a wobble and what an account is good for; a signed-in player sees the own one on the beach. */
  function renderHero(signedIn: boolean, form: KontoModel['form']): void {
    const p = player(), colors = ctx.query.features.skins;
    const on = signedIn ? !!p && form === 'hidden' : form === 'send';
    $('account-hero').hidden = !on;
    if (!on) return;
    if (signedIn) { hero(profileHero({ name: p!.name, figure: true, frame: flat?.matches ? 'band' : 'wide', className: 'ac-own' }), [profileFigure(p!, 'cheer', colors)]); return; }
    hero(emptyState({ scene: 'mailbox', title: t('account.guest.title'), text: t('account.guest.text'), textClass: 'ac-pitch-text', className: 'ac-hero' }), [emptyFigure(p, colors)]);
  }
  $('account-form').addEventListener('submit', event => {
    event.preventDefault();
    const input = $<HTMLInputElement>('account-email');
    // The field is empty after a sent mail: Resend goes to that mail's address. It stays in the field if the resend fails.
    if (input.value === '') input.value = ctx.cloud?.account.view.mailTo ?? '';
    const raw = input.value;
    emailInvalid = normalizedEmail(raw) === null;
    if (emailInvalid) { render(); return; }
    const account = ctx.cloud?.account;
    if (!account || account.view.busy || !account.view.enabled) return;
    void account.actions.requestLink(raw).then(sent => {
      if (sent !== false && account.view.status === 'sent' && input.value === raw) input.value = '';
    });
  });
  $('account-email').addEventListener('input', () => {
    if (emailInvalid) { emailInvalid = false; render(); }
  });
  $('account-tag-copy').addEventListener('click', () => { void copyTag(); });
  async function copyTag(): Promise<void> {
    const account = ctx.cloud?.account;
    if (!account) return;
    const tag = kontoModel(account.view, account.saves?.view, player()?.name ?? '').tag;
    if (tag === undefined) return;
    try {
      await navigator.clipboard.writeText(tag);
      toast(t('account.tag.copied'));
    } catch {
      toast(t('account.tag.copyFailed'));
    }
  }
  $('account-logout').addEventListener('click', () => { void ctx.cloud?.account.actions.logout(); });
  // `deleteOpened` keeps the box open across renders after a click; the account state opens it on its own.
  setupConfirm('account-del', 'account.delete.final', () => {
    const pending = ctx.cloud?.account.view.pendingDeletion;
    openConfirm('account-del');
    void (pending ? ctx.cloud?.account.actions.confirmDeletion?.() : ctx.cloud?.account.actions.requestDeletion?.());
  }, { box: 'account-del-box', countdown: 0, onToggle: open => { deleteOpened = open; },
    // A failed stage stays open while its status lasts, so Ausblenden also clears the status.
    onCancel: () => { ctx.cloud?.account.actions.dismissDeletion?.(); } });
  // The status line is rebuilt on render, so its buttons are handled by delegation.
  el.addEventListener('click', event => {
    const el = closestTarget(event, '[data-action]');
    const account = ctx.cloud?.account;
    if (!el || !account) return;
    const { action } = el.dataset;
    if (action === 'confirm') void confirmLink(account);
    else if (action === 'connect') void account.saves?.actions.newDevice();
    else if (action === 'reactivate') void account.saves?.actions.reactivate?.();
    else if (action === 'refresh') { void account.actions.refresh(); void account.saves?.actions.refresh(); }
    else if (action === 'resolve') account.openConflict?.();
  });
  async function signInWithCode(raw: string): Promise<void> {
    const account = ctx.cloud?.account;
    if (!account) return;
    submitting = true;
    try { await account.actions.submitCode(raw); } finally { submitting = false; }
    if (account.view.session && account.view.status === 'idle') await pickSoleProfileSave(account.saves);
  }
  /** The link's confirm is the one click: when the account save is the only one with a profile it is chosen right away. */
  async function confirmLink(account: AccountUi): Promise<void> {
    await account.actions.confirm();
    await pickSoleProfileSave(account.saves);
  }
  function show(section?: 'visibility'): void {
    ctx.router.show(ACCOUNT_DEF.id);
    manage.reset();
    render();
    // Reading a session never consumes an email link. Only the confirm button sends its token.
    void ctx.cloud?.account.actions.refresh();
    if (section === 'visibility' && !$('account-shown').hidden) {
      $('l-account-vis').scrollIntoView({ block: 'center' });
      $('account-vis').querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
    }
  }
  const closeAccount = (): void => { ctx.home.to('m-step1'); };
  $('ac-back').addEventListener('click', () => (close ?? closeAccount)());
  applyI18n(el);
  return { el, def: ACCOUNT_DEF, render, show, close: closeAccount };
}
