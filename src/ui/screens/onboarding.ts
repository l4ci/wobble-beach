import type { DevicePorts, ProfileActions, ScreenRegistry, SessionQuery, SessionView, UiActions } from '../context';
import type { HomeReturn, ScreenDef, ScreenRouter } from '../router';
import { FREE_COLORS, type ColorName } from '../../data/colors';
import { defaultInputs, type InputSelection } from '../../profile/input-selection';
import { inputSelectionChips } from '../components/input-selection';
import { randomName } from '../../data/names';
import { countryFromLocales } from '../../data/countries';
import { NEWS, newsBacklog } from '../../data/news';
import { $, replay } from '../dom';
import { chips, type ChipOption } from '../components/chips';
import { screenToast } from '../components/toast';
import { colorOptions } from '../components/color-options';
import { insertCard, type ScreenHandle } from './types';
import { renderCountrySelect, showFlagPreview } from './profile';
import { applyI18n } from '../i18n-dom';
import { PLAYER_NAME_MAX } from '@wobble/shared/protocol';
import { LANGS, getLang, isLang, langLabel, t } from '../../i18n';
import { accountStatusHintKey, accountStatusKey } from '../text-keys';
import { logoHtml } from '../components/logo';
import type { AccountActions, AccountView } from '../contracts/account';
import { pickSoleProfileSave, type SoleProfileSaves } from '../components/sole-profile-save';
import { loginCodeHtml, mountLoginCode } from '../components/login-code';
import { diceIcon } from '../components/participant-mark';
import { legalLinksHost, renderLegalLinks } from '../legal/links';

const HTML = `<div id="m-onboard" class="cv" hidden>
      <div id="ob-start">
        <div class="ob-brand"><h1 id="ob-heading">${logoHtml('ob-logo-ball', 'wb-ob')}</h1></div>
        <p id="ob-explanation" class="ob-explanation" data-i18n="screens.onboard.explanation"></p>
        <div class="row ob-language"><label class="rl" for="ob-start-lang" data-i18n="screens.settings.language"></label><select id="ob-start-lang"></select></div>
        <div class="actions ob-choices">
          <button id="ob-new" class="primary" data-i18n="screens.onboard.startNew"></button>
          <button id="ob-login" data-i18n="screens.onboard.startLogin"></button>
        </div>
      </div>
      <div id="ob-profile" class="ob-body" hidden>
        <h1 id="ob-profile-heading" class="label ob-title" data-i18n="screens.onboard.welcome"></h1>
        <div class="row prow"><label class="rl" for="ob-name" data-i18n="screens.common.name"></label><input id="ob-name" maxlength="${PLAYER_NAME_MAX}" autocomplete="nickname" spellcheck="false" data-i18n-placeholder="screens.onboard.namePlaceholder"><button class="chip" id="ob-rnd" data-i18n-title="screens.common.randomName" data-i18n-aria-label="screens.common.randomName">${diceIcon()}</button></div>
        <div class="row"><span class="rl" data-i18n="screens.common.color"></span><span class="chips sw" id="ob-color"></span></div>
        <div class="row" id="ob-devrow"><span class="rl" data-i18n="screens.common.input"></span><span class="chips" id="ob-dev"></span></div>
        <div class="row"><label class="rl" for="ob-country" data-i18n="screens.common.country"></label><select id="ob-country"></select><span class="flag-preview" id="ob-flag" aria-hidden="true"></span></div>
        <div class="row"><label class="rl" for="ob-lang" data-i18n="screens.settings.language"></label><select id="ob-lang"></select></div>
        <div class="actions"><button id="ob-back" data-i18n="screens.onboard.back"></button><button id="ob-go" class="primary" data-i18n="screens.onboard.go"></button></div>
      </div>
      <div id="ob-loginview" class="ob-body" hidden>
        <form id="ob-login-form">
          <h1 id="ob-login-heading" class="label ob-title" data-i18n="screens.onboard.loginTitle"></h1>
          <p class="ob-login-explanation" data-i18n="screens.onboard.loginText"></p>
          <div class="row prow"><label class="rl" for="ob-email" data-i18n="account.email"></label><input id="ob-email" type="email" autocomplete="email" maxlength="254" required></div>
          <div class="actions"><button id="ob-login-send" class="primary" type="submit" data-i18n="account.send"></button></div>
        </form>
        <div id="ob-mail" hidden>
          <h1 id="ob-mail-heading" class="label ob-title" data-i18n="screens.onboard.mailTitle"></h1>
          <p id="ob-mail-text"></p>
          ${loginCodeHtml('ob-code')}
        </div>
        <p id="ob-login-status" class="kstatus" role="status" aria-live="polite"></p>
        <div class="actions"><button id="ob-login-back" data-i18n="screens.onboard.back"></button></div>
      </div>
      ${legalLinksHost('ob-legal')}
    </div>`;

/** Enter acts on the main control of the visible view: "Play now" on the start view, the create button on the profile form. */
export const ONBOARDING_DEF: ScreenDef = { id: 'm-onboard', group: 'menu', primary: root => root.querySelector<HTMLElement>('#ob-start:not([hidden]) #ob-new, #ob-profile:not([hidden]) #ob-go') };

/** The views inside the card: the start choice, the profile form, the e-mail login. */
type OnboardView = 'start' | 'profile' | 'login';

/** The profile being set up; replaces the old window-global draft. */
export interface OnboardDraft { name: string; color: ColorName; inputs: InputSelection; explicitInputs: boolean; country: string }

export interface OnboardingHandle extends ScreenHandle {
  /** Render-only color of the local draft; never a saved profile preference. */
  readonly previewColor: ColorName | null;
  /** The visible view inside the card; the attract match runs behind the start and login views (#1240). */
  readonly view: OnboardView;
  /** Tilt was denied: a draft with "tilt" becomes touch. */
  demoteTilt(): void;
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
  account?: {
    readonly view: Pick<AccountView, 'status' | 'session'>;
    readonly actions: Pick<AccountActions, 'requestLink' | 'submitCode'>;
    readonly saves?: SoleProfileSaves;
    open?(): void;
  };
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
    title();
  }
  /** Each view owns its visible h1 and names the dialog; the shared card title stays empty (#839, #891, #933). */
  function title(): void {
    if (el.hidden) return;
    $('m-title').textContent = '';
    const heading = view === 'start' ? 'ob-heading' : view === 'profile' ? 'ob-profile-heading'
      : $('ob-mail').hidden ? 'ob-login-heading' : 'ob-mail-heading';
    el.setAttribute('aria-labelledby', heading);
  }
  function resetLogin(): void {
    $('ob-login-form').hidden = false; $('ob-mail').hidden = true;
    $('ob-login-status').textContent = '';
    code.clear();
  }
  const languages = ['ob-start-lang', 'ob-lang'].map(id => $<HTMLSelectElement>(id));
  for (const language of languages) {
    for (const lang of LANGS) language.add(new Option(langLabel(lang), lang));
    language.addEventListener('change', () => { if (isLang(language.value)) void ctx.actions.setLanguage(language.value); });
  }

  function renderOnboard(): void {
    title();
    const d = draft || (draft = { name: randomName(Math.random), color: 'Orange', inputs: defaultInputs(ctx), explicitInputs: false, country: browserCountry() });
    $<HTMLInputElement>('ob-name').value = d.name;
    chips($('ob-color'), colorOptions(FREE_COLORS, null).filter((o): o is ChipOption<ColorName> => o.value !== 'random' && FREE_COLORS.includes(o.value)), d.color, v => d.color = v);
    $('ob-devrow').style.display = '';
    inputSelectionChips($('ob-dev'), ctx, d.inputs, value => {
      d.inputs = value; d.explicitInputs = true; renderOnboard();
    }, () => draft === d && !el.hidden, () => d.inputs);
    renderCountrySelect($<HTMLSelectElement>('ob-country'), d.country, $('ob-flag'));
    for (const language of languages) {
      for (const option of language.options) if (isLang(option.value)) option.text = langLabel(option.value);   // the active language shows its own name only (#2163)
      language.value = getLang();
    }
    renderLegalLinks($('ob-legal'), { notice: false });   // on every step, before any profile exists (#1378); the notice stays on the legal pages (#2163)
  }
  $('ob-rnd').addEventListener('click', () => { draft!.name = randomName(Math.random); $<HTMLInputElement>('ob-name').value = draft!.name; });
  $('ob-name').addEventListener('input', e => { draft!.name = (e.target as HTMLInputElement).value; });
  $('ob-country').addEventListener('change', e => { draft!.country = (e.target as HTMLSelectElement).value; showFlagPreview($('ob-flag'), draft!.country); });
  $('ob-new').addEventListener('click', () => showView('profile'));
  $('ob-login').addEventListener('click', () => showView('login'));
  $('ob-back').addEventListener('click', () => showView('start'));
  $('ob-login-back').addEventListener('click', () => showView('start'));
  $('ob-login-form').addEventListener('submit', event => {
    event.preventDefault();
    const input = $<HTMLInputElement>('ob-email');
    if (input.checkValidity()) void sendLink(input.value.trim());
  });
  async function sendLink(email: string): Promise<void> {
    const account = ctx.account, send = $<HTMLButtonElement>('ob-login-send');
    send.disabled = true;
    try { await account?.actions.requestLink(email); } finally { send.disabled = false; }
    if (view !== 'login') return;
    const status = account?.view.status;
    if (status === 'sent') {
      $('ob-login-form').hidden = true; $('ob-mail').hidden = false;
      $('ob-mail-text').textContent = t('screens.onboard.mailText', { email });
      $('ob-login-status').textContent = '';
      title();
    } else {
      // Not sent: keep the form so the player can try again, and say why.
      $('ob-login-status').textContent = t(accountStatusKey(status === 'rate-limited' || status === 'unavailable' ? status : 'error'));
    }
  }
  /** One line in the login status: the title of a status and its hint, so the player learns what to do next. */
  function say(id: 'wrong-code' | 'code-locked' | 'code-expired' | 'rate-limited' | 'unavailable' | 'error'): void {
    $('ob-login-status').textContent = `${t(accountStatusKey(id))} ${id === 'error' ? '' : t(accountStatusHintKey(id))}`.trim();
  }
  async function signInWithCode(raw: string): Promise<void> {
    const account = ctx.account;
    code.setBusy(true);
    try { await account?.actions.submitCode(raw); } finally { code.setBusy(false); }
    if (view !== 'login') return;
    const status = account?.view.status;
    if (account?.view.session && status === 'idle') { await finishSignIn(); return; }
    if (status === 'wrong-code') { say('wrong-code'); code.retry(); return; }
    if (status === 'code-locked' || status === 'code-expired') {
      // The code is dead: back to the e-mail form, which asks for a new mail.
      $('ob-login-form').hidden = false; $('ob-mail').hidden = true; code.clear();
      title(); say(status); return;
    }
    say(status === 'rate-limited' || status === 'unavailable' ? status : 'error');
  }
  /**
   * A signed-in player without a local profile gets the account profile, not the profile form: the sync adopts the
   * account save on its own when this device holds nothing, and the page reloads with it. If the sync does not become
   * ready (a conflict, a paused cloud), the account tab opens, as a sign-in link does.
   */
  async function finishSignIn(): Promise<void> {
    const account = ctx.account;
    $('ob-login-status').textContent = t('screens.onboard.signedIn');
    if (await pickSoleProfileSave(account?.saves)) return;
    $('ob-login-status').textContent = '';
    account?.open?.();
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
  return { el, def: ONBOARDING_DEF, render: renderOnboard, get previewColor() { return draft?.color ?? null; }, get view() { return view; }, demoteTilt() { /* Permission rejection keeps the current draft selection. */ } };
}
