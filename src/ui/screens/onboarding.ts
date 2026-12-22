import { screenDef } from './defs';
import type { DevicePorts, ProfileActions, ScreenRegistry, SessionQuery, SessionView, UiActions } from '../context';
import type { HomeReturn, ScreenDef, ScreenRouter } from '../router';
import { COLORS, FREE_COLORS, type ColorName } from '../../data/colors';
import { defaultInputs, type InputSelection } from '../../profile/input-selection';
import { inputSelectionChips } from '../components/input-selection';
import { randomName } from '../../data/names';
import { countryFromLocales } from '../../data/countries';
import { NEWS, newsBacklog } from '../../data/news';
import { $, replay } from '../dom';
import { chips, type ChipOption } from '../components/chips';
import { screenToast } from '../components/toast';
import { colorOptions } from '../components/color-options';
import { insertCard, setCardTitle, type ScreenHandle } from './types';
import { renderCountrySelect, showFlagPreview } from './profile';
import { applyI18n } from '../i18n-dom';
import { PLAYER_NAME_MAX, normalizedEmail } from '@wobble/shared/protocol';
import { LANGS, getLang, isLang, langLabel, t } from '../../i18n';
import { accountStatusHintKey, accountStatusKey } from '../text-keys';
import { logoHtml } from '../components/logo';
import type { AccountActions, AccountView } from '../contracts/account';
import { pickSoleProfileSave, type SoleProfileSaves } from '../components/sole-profile-save';
import { loginCodeHtml, mountLoginCode } from '../components/login-code';
import { diceIcon } from '../components/participant-mark';
import { legalLinksHost, renderLegalLinks } from '../legal/links';
import { icon } from '../components/icon';
import { closeButton } from '../components/close-button';
import { registry as achievementIcons } from '../../render/icons/achievement-registry';

const HTML = `<div id="m-onboard" class="cv" hidden>
      <div class="ob-language"><span aria-hidden="true">${icon('achievement:globe', achievementIcons)}</span><select id="ob-lang" data-i18n-aria-label="screens.settings.language"></select></div>
      <div id="ob-start">
        <div class="ob-brand"><h1 id="ob-heading">${logoHtml('ob-logo-ball', 'wb-ob')}</h1></div>
        <p id="ob-explanation" class="ob-explanation" data-i18n="screens.onboard.explanation"></p>
        <div class="actions ob-choices">
          <button id="ob-new" class="primary" data-i18n="screens.onboard.startNew"></button>
          <button id="ob-login" data-i18n="screens.onboard.startLogin"></button>
          ${legalLinksHost('ob-legal')}
        </div>
      </div>
      <div id="ob-profile" class="ob-body" hidden>
        ${closeButton('ob-back', 'screens.onboard.back')}
        <div class="ob-stage" aria-hidden="true"><canvas id="ob-wobble"></canvas></div>
        <h1 id="ob-profile-heading" class="label ob-title" data-i18n="screens.onboard.welcome"></h1>
        <div class="row prow"><label class="rl" for="ob-name" data-i18n="screens.common.name"></label><input id="ob-name" maxlength="${PLAYER_NAME_MAX}" autocomplete="nickname" spellcheck="false" data-i18n-placeholder="screens.onboard.namePlaceholder"><button class="chip" id="ob-rnd" data-i18n-title="screens.common.randomName" data-i18n-aria-label="screens.common.randomName">${diceIcon()}</button></div>
        <div class="row"><span class="rl" data-i18n="screens.common.color"></span><span class="chips sw" id="ob-color"></span></div>
        <div class="row" id="ob-devrow"><span class="rl" data-i18n="screens.common.input"></span><span class="chips" id="ob-dev"></span></div>
        <div class="row"><label class="rl" for="ob-country" data-i18n="screens.common.country"></label><select id="ob-country"></select><span class="flag-preview" id="ob-flag" aria-hidden="true"></span></div>
        <div class="actions"><button id="ob-go" class="primary" data-i18n="screens.onboard.go"></button>${legalLinksHost('ob-profile-legal')}</div>
      </div>
      <div id="ob-loginview" class="ob-body" hidden>
        ${closeButton('ob-login-back', 'screens.onboard.back')}
        <form id="ob-login-form" novalidate>
          <h1 id="ob-login-heading" class="label ob-title" data-i18n="screens.onboard.loginTitle"></h1>
          <p class="ob-login-explanation" data-i18n="screens.onboard.loginText"></p>
          <div class="row prow"><label class="rl" for="ob-email" data-i18n="account.email"></label><input id="ob-email" type="email" autocomplete="email" maxlength="254" required></div>
          <div class="actions"><button id="ob-login-send" class="primary" type="submit"></button></div>
        </form>
        <div id="ob-mail" hidden>
          <h1 id="ob-mail-heading" class="label ob-title" data-i18n="screens.onboard.mailTitle"></h1>
          <p id="ob-mail-text"></p>
          ${loginCodeHtml('ob-code')}
        </div>
        <p id="ob-login-status" class="kstatus" role="status" aria-live="polite"></p>
        <div class="actions"><button id="ob-mail-change" type="button" data-i18n="screens.onboard.changeEmail" hidden></button><button id="ob-resend" type="button" hidden></button>${legalLinksHost('ob-login-legal')}</div>
      </div>
    </div>`;

/**
 * Enter acts on the main control of the visible view: "Play now" on the start view, the create button on the profile form.
 * Escape and pad B click the visible view's Back (profile, login and mail views); the start view has none, so they do nothing (#2306).
 */
export const ONBOARDING_DEF: ScreenDef = screenDef('m-onboard');

/** The link row of each view, under its buttons: start, profile, login and mail. */
const LEGAL_HOSTS = ['ob-legal', 'ob-profile-legal', 'ob-login-legal'] as const;

/** Seconds before the mail view offers another mail (#2312); the server's own caps are hourly and daily, this keeps a player from stacking mails. */
export const RESEND_COOLDOWN_S = 60;

/** Canvas height of the wobble beside the form: twice its largest shown size, so it stays sharp on a dense screen. */
const WOBBLE_HEIGHT = 360;

/** The views inside the card: the start choice, the profile form, the e-mail login. */
type OnboardView = 'start' | 'profile' | 'login';

/** The profile being set up; replaces the old window-global draft. */
export interface OnboardDraft { name: string; color: ColorName; inputs: InputSelection; explicitInputs: boolean; country: string }

export interface OnboardingHandle extends ScreenHandle {
  /** Render-only color of the local draft; never a saved profile preference. */
  readonly previewColor: ColorName | null;
  /** The visible view inside the card; the attract match runs behind the start and login views (#1240). */
  readonly view: OnboardView;
}

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface OnboardingPorts extends DevicePorts {
  router: Pick<ScreenRouter, 'show'>;
  home: Pick<HomeReturn, 'title'>;
  actions: Pick<UiActions, 'requestTilt' | 'setLanguage' | 'saveSettings'>;
  /** News read on this device: a new profile starts without the backlog (#2161). */
  session: Pick<SessionView, 'newsRead'>;
  profileActions: Pick<ProfileActions, 'createFromDraft' | 'refreshButton'>;
  query: Pick<SessionQuery, 'tiltDenied'>;
  screens: Pick<ScreenRegistry, 'mainMenu'>;
  /** The sign-in request (link and code); the view's status tells whether the mail went out and how a code was received. `saves` lets a finished sign-in load the account profile; `open` is the fallback to the account tab. */
  cloud?: {
    account: {
      readonly view: Pick<AccountView, 'status' | 'session' | 'busy' | 'retryAfterMs'>;
      readonly actions: Pick<AccountActions, 'requestLink' | 'submitCode'>;
      readonly saves?: SoleProfileSaves;
      open?(): void;
    };
  } | null;
}

export function mountOnboarding(root: HTMLElement, ctx: OnboardingPorts): OnboardingHandle {
  const el = insertCard(root, ONBOARDING_DEF.id, HTML);
  let draft: OnboardDraft | null = null;
  let view: OnboardView = 'start';
  const code = mountLoginCode('ob-code', raw => { void signInWithCode(raw); });
  code.show(true);
  /** Shows one view; leaving the login also drops its mail state so it opens on the e-mail form again. */
  function showView(next: OnboardView): void {
    view = next;
    $('ob-start').hidden = next !== 'start';
    $('ob-profile').hidden = next !== 'profile';
    $('ob-loginview').hidden = next !== 'login';
    if (next !== 'login') resetLogin();
    $('ob-wobble').classList.remove('hop');   // a kept class would replay the hop when the form shows again
    title();
    paintWobble();
  }
  /** The new wobble beside the form, in the draft's colour (#2811). Its renderer loads with the form, not with the first screen. */
  let painted: ColorName | null = null;
  function paintWobble(): void {
    const color = draft?.color;
    if (view !== 'profile' || !color || color === painted) return;
    painted = color;
    const canvas = $<HTMLCanvasElement>('ob-wobble');
    import('../../render/skins/item-image')
      .then(m => painted === color ? m.drawResultWobble(canvas, { skin: { id: 'bumps', parts: [] }, fill: COLORS[color][0], face: 'neutral', side: 0, colorEffects: true }, WOBBLE_HEIGHT) : undefined)
      .then(() => { canvas.dataset.ready = ''; }, () => { if (painted === color) painted = null; });
  }
  /** One short hop as the answer to a choice; reduced motion has none (CSS). */
  function hop(): void {
    const { classList } = $('ob-wobble');
    classList.remove('hop'); void $('ob-wobble').offsetWidth; classList.add('hop');
  }
  /** Each view owns its visible h1 and names the dialog; the shared card title stays empty (#839, #891, #933). */
  function title(): void {
    if (el.hidden) return;
    setCardTitle('');
    const heading = view === 'start' ? 'ob-heading' : view === 'profile' ? 'ob-profile-heading'
      : $('ob-mail').hidden ? 'ob-login-heading' : 'ob-mail-heading';
    el.setAttribute('aria-labelledby', heading);
  }
  /** The e-mail form or the check-your-mail view; the mail view's change and resend buttons share the footer with Back (#2312). */
  function showMail(on: boolean): void {
    $('ob-login-form').hidden = on;
    for (const id of ['ob-mail', 'ob-mail-change', 'ob-resend']) $(id).hidden = !on;
  }
  /** Back to the e-mail form; the typed address stays, so a wrong one is quick to change (#2312). The wait of an address stays too. */
  function showForm(): void {
    showMail(false);
    code.clear(); paintSend();
    title();
  }
  function resetLogin(): void {
    showForm();
    setStatus('');
  }
  /** Every line in the login status but the wait note goes through here: a newer message ends the note (#2312). */
  let statusCopy: string | (() => string) = '';
  function paintStatus(): void { $('ob-login-status').textContent = typeof statusCopy === 'string' ? statusCopy : statusCopy(); }
  function setStatus(text: string | (() => string)): void {
    if (wait) wait.note = false;
    statusCopy = text; paintStatus();
  }
  // The mail request reads "Sending…" while it runs (#2312). One address at a time waits: after a sent mail the resend
  // cooldown, after a refused request the wait the server named (else the cooldown). The wait survives Back and "Change email";
  // another address sends at once. `sent`: a mail went to the address, so sending to it again opens its mail view unsent.
  // `note`: the status line counts the wait down, until a newer message replaces it.
  let sending = false, sentTo = '', tick: ReturnType<typeof setTimeout> | undefined;
  let wait: { email: string; until: number; sent: boolean; note: boolean } | null = null;
  const addressKey = (email: string): string => email.trim().toLowerCase();
  /** Whole seconds the address still waits; 0 for another address or none. */
  const waitLeft = (email: string): number => wait && wait.email === addressKey(email) ? Math.max(0, Math.ceil((wait.until - Date.now()) / 1000)) : 0;
  function paintSend(): void {
    // An ended wait goes with its note and its timer, whichever clock read ends it.
    if (wait && wait.until <= Date.now()) endWait();
    const send = $<HTMLButtonElement>('ob-login-send'), resend = $<HTMLButtonElement>('ob-resend');
    const typed = waitLeft($<HTMLInputElement>('ob-email').value ?? ''), left = waitLeft(sentTo);
    send.disabled = sending || (typed > 0 && !wait!.sent);
    send.textContent = t(sending ? 'account.sending' : 'account.send');
    resend.disabled = sending || left > 0;
    resend.textContent = sending ? t('account.sending') : left > 0 ? t('screens.onboard.resendIn', { seconds: left }) : t('account.resend');
    if (wait?.note) $('ob-login-status').textContent = t('screens.onboard.waitSeconds', { seconds: Math.ceil((wait.until - Date.now()) / 1000) });
  }
  function endWait(): void {
    if (wait?.note) $('ob-login-status').textContent = '';
    wait = null; clearTimeout(tick); tick = undefined;
  }
  function startWait(email: string, ms: number, sent: boolean, note: boolean): void {
    if (note) statusCopy = '';
    clearTimeout(tick);
    wait = { email: addressKey(email), until: Date.now() + ms, sent, note };
    const step = (): void => {
      paintSend();
      tick = wait ? setTimeout(step, (wait.until - Date.now()) % 1000 || 1000) : undefined;   // wakes on each whole second left
    };
    step();
  }
  const languages = [$<HTMLSelectElement>('ob-lang')];
  for (const language of languages) {
    for (const lang of LANGS) language.add(new Option(langLabel(lang), lang));
    language.addEventListener('change', () => { if (isLang(language.value)) void ctx.actions.setLanguage(language.value); });
  }

  function renderOnboard(): void {
    title();
    const d = draft || (draft = { name: randomName(Math.random), color: 'Orange', inputs: defaultInputs(ctx), explicitInputs: false, country: browserCountry() });
    $<HTMLInputElement>('ob-name').value = d.name;
    chips($('ob-color'), colorOptions(FREE_COLORS, null).filter((o): o is ChipOption<ColorName> => o.value !== 'random' && FREE_COLORS.includes(o.value)), d.color, v => { d.color = v; ctx.actions.saveSettings(); renderOnboard(); hop(); });
    paintWobble();
    $('ob-devrow').style.display = '';
    inputSelectionChips($('ob-dev'), ctx, d.inputs, value => {
      d.inputs = value; d.explicitInputs = true; renderOnboard();
    }, () => draft === d && !el.hidden, () => d.inputs);
    renderCountrySelect($<HTMLSelectElement>('ob-country'), d.country, $('ob-flag'));
    for (const language of languages) {
      for (const option of language.options) if (isLang(option.value)) option.text = langLabel(option.value);   // the active language shows its own name only (#2163)
      language.value = getLang();
    }
    if (sentTo) $('ob-mail-text').textContent = t('screens.onboard.mailText', { email: sentTo });
    paintStatus(); paintSend();
    // On every step, before any profile exists (#1378), as the last line under each view's buttons, so the row keeps one place (#2317).
    // The notice stays on the legal pages (#2163).
    for (const id of LEGAL_HOSTS) renderLegalLinks($(id), { notice: false });
  }
  $('ob-rnd').addEventListener('click', () => { draft!.name = randomName(Math.random); $<HTMLInputElement>('ob-name').value = draft!.name; hop(); });
  $('ob-name').addEventListener('input', e => { draft!.name = (e.target as HTMLInputElement).value; });
  $('ob-country').addEventListener('change', e => { draft!.country = (e.target as HTMLSelectElement).value; showFlagPreview($('ob-flag'), draft!.country); });
  $('ob-new').addEventListener('click', () => showView('profile'));
  $('ob-login').addEventListener('click', () => showView('login'));
  $('ob-back').addEventListener('click', () => showView('start'));
  $('ob-login-back').addEventListener('click', () => showView('start'));
  $('ob-login-form').addEventListener('submit', event => {
    event.preventDefault();
    const input = $<HTMLInputElement>('ob-email');
    if (sending) return;
    const email = input.value.trim();
    if (normalizedEmail(email) === null) { setStatus(emailRefused); return; }
    // An address that still waits is not mailed again: after a sent mail its mail view opens as it was left (#2312).
    if (waitLeft(email) > 0) { if (wait!.sent) showSent(email); return; }
    void sendLink(email);
  });
  $('ob-email').addEventListener('input', () => {
    if (statusCopy === emailRefused) setStatus('');
    // Back at the refused address: its countdown says again why Send is disabled.
    if (wait && !wait.sent && waitLeft($<HTMLInputElement>('ob-email').value) > 0) { wait.note = true; statusCopy = ''; }
    paintSend();
  });
  $('ob-resend').addEventListener('click', () => { if (sentTo) void sendLink(sentTo); });
  $('ob-mail-change').addEventListener('click', () => { resetLogin(); $('ob-email').focus(); });
  async function sendLink(email: string): Promise<void> {
    const account = ctx.cloud?.account;
    if (account?.view.busy) return;   // the service would drop it: nothing is sent, so there is no error to show (#2780)
    sending = true; paintSend();
    let sent: boolean | void;
    try { sent = await account?.actions.requestLink(email); } finally { sending = false; paintSend(); }
    if (sent === false) return;   // a request started in between, so the service dropped this one
    const status = account?.view.status;
    // After Back a sent mail still starts its cooldown; every text stays in the login view (#2710).
    if (status !== 'sent' && view !== 'login') return;
    if (status === 'sent') {
      // A resend mails a new code: the digits of the old one go.
      if (!$('ob-mail').hidden) code.clear();
      startWait(email, RESEND_COOLDOWN_S * 1000, true, false);
      if (view === 'login') showSent(email);
    } else if (status === 'rate-limited') {
      // Refused: the address waits as long as the server said, and the status line counts it down. A refused resend
      // keeps the mail that went before, so the address keeps its mail view.
      const sent = !$('ob-mail').hidden && addressKey(sentTo) === addressKey(email);
      startWait(email, account?.view.retryAfterMs ?? RESEND_COOLDOWN_S * 1000, sent, true);
    } else {
      // Not sent: keep the view (the form, or the mail view after a resend) so the player can try again, and say why.
      const id = status === 'unavailable' ? status : 'error';
      setStatus(status === 'email' ? emailRefused : () => withHint(id));
    }
  }
  /** Why no mail went out: the title of a status and its hint. */
  function withHint(id: 'email' | 'unavailable' | 'error'): string { return `${t(accountStatusKey(id))} ${t(accountStatusHintKey(id))}`; }
  /** The one line that an edit of the address clears. */
  function emailRefused(): string { return withHint('email'); }
  /** The check-your-mail view for the address the mail went to. */
  function showSent(email: string): void {
    sentTo = email;
    showMail(true);
    $('ob-mail-text').textContent = t('screens.onboard.mailText', { email });
    setStatus('');
    paintSend();
    title();
  }
  /** One line in the login status: the title of a status and its hint, so the player learns what to do next. */
  function say(id: 'wrong-code' | 'code-locked' | 'code-expired' | 'rate-limited' | 'unavailable' | 'error'): void {
    setStatus(() => `${t(accountStatusKey(id))} ${id === 'error' ? '' : t(accountStatusHintKey(id))}`.trim());
  }
  async function signInWithCode(raw: string): Promise<void> {
    const account = ctx.cloud?.account, started = draft;
    if (account?.view.busy) return;   // not sent, as in `sendLink`; the digits stay
    code.setBusy(true);
    try { await account?.actions.submitCode(raw); } finally { code.setBusy(false); }
    const status = account?.view.status;
    // The session exists in every view, so Back does not stop its completion (#2710); the texts below belong to the login view.
    if (account?.view.session && status === 'idle') { await finishSignIn(started); return; }
    if (view !== 'login') return;
    if (status === 'wrong-code') { say('wrong-code'); code.retry(); return; }
    if (status === 'code-locked' || status === 'code-expired') {
      // The code is dead: back to the e-mail form, which asks for a new mail; its mail is spent, so the address waits no more.
      endWait(); showForm(); say(status); return;
    }
    say(status === 'rate-limited' || status === 'unavailable' ? status : 'error');
  }
  /**
   * A signed-in player without a local profile gets the account profile, not the profile form: the sync adopts the
   * account save on its own when this device holds nothing, and the page reloads with it. If the sync does not become
   * ready (a conflict, a paused cloud), the account tab opens, as a sign-in link does; not once the player created a
   * profile in the meantime (`started` is no longer the draft), because the tab would then cover the menu or a match.
   */
  async function finishSignIn(started: OnboardDraft | null): Promise<void> {
    const account = ctx.cloud?.account;
    if (view === 'login') setStatus(() => t('screens.onboard.signedIn'));
    if (await pickSoleProfileSave(account?.saves)) return;
    setStatus('');
    if (draft === started) account?.open?.();
  }
  /** The country the browser locale names, or none (#2161); never one fixed country for everyone. */
  function browserCountry(): string {
    const nav = typeof navigator === 'undefined' ? null : navigator;
    return countryFromLocales(nav?.languages?.length ? nav.languages : nav?.language ? [nav.language] : []);
  }
  /** The first screen shows no unread backlog: every post but the newest counts as read (#2161). */
  function skipNewsBacklog(): void {
    const read = ctx.session.newsRead, missing = newsBacklog(NEWS).filter(id => !read.includes(id));
    if (!missing.length) return;
    read.push(...missing);
    ctx.actions.saveSettings();
  }
  $('ob-go').addEventListener('click', () => {
    const completed = draft;
    draft = null; // Invalidate pending permission callbacks before creating the profile.
    if (!completed) return;
    showView('start');
    const profile = ctx.profileActions.createFromDraft({ ...completed, name: completed.name.trim() });
    skipNewsBacklog();
    ctx.router.show('m-step1'); ctx.home.title(); ctx.profileActions.refreshButton(); ctx.screens.mainMenu.render(); replay($('m-step1'));   // Kachel-Sperre aufheben
    screenToast(t('screens.onboard.toast', { name: profile.name }), $('m-step1'));   // closes on the next screen (#2160)
  });
  applyI18n(el);
  return { el, def: ONBOARDING_DEF, render: renderOnboard, get previewColor() { return draft?.color ?? null; }, get view() { return view; } };
}
