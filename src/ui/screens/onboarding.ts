import type { DevicePorts, ProfileActions, ScreenRegistry, SessionQuery, UiActions, UiContext } from '../context';
import type { ScreenDef, ScreenRouter } from '../router';
import { FREE_COLORS, type ColorName } from '../../data/colors';
import { defaultInputs, type InputSelection } from '../../profile/input-selection';
import { inputSelectionChips } from '../components/input-selection';
import { randomName } from '../../data/names';
import { $, replay } from '../dom';
import { chips, type ChipOption } from '../components/chips';
import { toast } from '../components/toast';
import { colorOptions } from '../components/color-options';
import { insertCard, type ScreenHandle } from './types';
import { renderCountrySelect } from './profile';
import { applyI18n } from '../i18n-dom';
import { LANGS, getLang, isLang, langName, t, type TextKey } from '../../i18n';
import { logoHtml } from '../components/logo';
import type { AccountActions, AccountSaveCandidate, AccountSaveActions, AccountSaveView, AccountView } from '../contracts/account';
import { loginCodeHtml, mountLoginCode } from '../components/login-code';
import { parseDocKey } from '../../storage/doc-keys';

const HTML = `<div id="m-onboard" class="cv" hidden>
      <div id="ob-start">
        <div class="ob-brand">${logoHtml('ob-logo-ball', 'wb-ob')}</div>
        <div class="actions ob-choices">
          <button id="ob-new" class="primary" data-i18n="screens.onboard.startNew"></button>
          <button id="ob-login" data-i18n="screens.onboard.startLogin"></button>
        </div>
      </div>
      <div id="ob-profile" hidden>
        <div class="label" data-i18n="screens.onboard.welcome"></div>
        <div class="row prow"><label class="rl" for="ob-name" data-i18n="screens.common.name"></label><input id="ob-name" maxlength="18" spellcheck="false" data-i18n-placeholder="screens.onboard.namePlaceholder"><button class="chip" id="ob-rnd" data-i18n-title="screens.common.randomName" data-i18n-aria-label="screens.common.randomName"><span aria-hidden="true">🎲</span></button></div>
        <div class="row"><span class="rl" data-i18n="screens.common.color"></span><span class="chips sw" id="ob-color"></span></div>
        <div class="row" id="ob-devrow"><span class="rl" data-i18n="screens.common.input"></span><span class="chips" id="ob-dev"></span></div>
        <div class="row"><label class="rl" for="ob-country" data-i18n="screens.common.country"></label><select id="ob-country"></select></div>
        <div class="row"><label class="rl" for="ob-lang" data-i18n="screens.settings.language"></label><select id="ob-lang"></select></div>
        <p style="font-size:12px;opacity:.6;margin:8px 0 0" data-i18n="screens.onboard.note"></p>
        <div class="actions"><button id="ob-back" data-i18n="screens.onboard.back"></button><button id="ob-go" class="primary" data-i18n="screens.onboard.go"></button></div>
      </div>
      <div id="ob-loginview" hidden>
        <form id="ob-login-form">
          <div class="label" data-i18n="screens.onboard.loginTitle"></div>
          <p style="font-size:12px;opacity:.6;margin:0 0 8px" data-i18n="screens.onboard.loginText"></p>
          <div class="row prow"><label class="rl" for="ob-email" data-i18n="account.email"></label><input id="ob-email" type="email" autocomplete="email" maxlength="254" required></div>
          <div class="actions"><button id="ob-login-send" class="primary" type="submit" data-i18n="account.send"></button></div>
        </form>
        <div id="ob-mail" hidden>
          <div class="label" data-i18n="screens.onboard.mailTitle"></div>
          <p id="ob-mail-text"></p>
          ${loginCodeHtml('ob-code')}
        </div>
        <p id="ob-login-status" class="kstatus" role="status" aria-live="polite"></p>
        <div class="actions"><button id="ob-login-back" data-i18n="screens.onboard.back"></button></div>
      </div>
    </div>`;

/** Enter acts on the main control of the visible view: "New here" on the start view, the create button on the profile form. */
export const ONBOARDING_DEF: ScreenDef = { id: 'm-onboard', group: 'menu', primary: root => root.querySelector<HTMLElement>('#ob-start:not([hidden]) #ob-new, #ob-profile:not([hidden]) #ob-go') };

/** The views inside the card: the start choice, the profile form, the e-mail login. */
type OnboardView = 'start' | 'profile' | 'login';

/** The profile being set up; replaces the old window-global draft. */
export interface OnboardDraft { name: string; color: ColorName; inputs: InputSelection; explicitInputs: boolean; country: string }

export interface OnboardingHandle extends ScreenHandle {
  /** Render-only color of the local draft; never a saved profile preference. */
  readonly previewColor: ColorName | null;
  /** Neigung wurde verweigert: ein Entwurf mit „Neigung“ wird zu Touch. */
  demoteTilt(): void;
}

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface OnboardingPorts extends DevicePorts {
  router: Pick<ScreenRouter, 'show'>;
  actions: Pick<UiActions, 'requestTilt' | 'setLanguage'>;
  profileActions: Pick<ProfileActions, 'createFromDraft' | 'refreshButton'>;
  query: Pick<SessionQuery, 'tiltDenied'>;
  screens: Pick<ScreenRegistry, 'mainMenu'>;
  /** The sign-in request (link and code); the view's status tells whether the mail went out and how a code was received. `saves` lets a finished sign-in load the account profile; `open` is the fallback to the account tab. */
  account?: {
    readonly view: Pick<AccountView, 'status' | 'session'>;
    readonly actions: Pick<AccountActions, 'requestLink' | 'submitCode'>;
    readonly saves?: { readonly view: Pick<AccountSaveView, 'status' | 'candidates'>; readonly actions: Pick<AccountSaveActions, 'newDevice' | 'select'> };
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
  /** The start view carries the logo, so the card title would say the name twice. */
  function title(): void {
    if (el.hidden) return;
    $('m-title').textContent = view === 'start' ? '' : 'Wobble Beach';
    // The card is a dialog named by the title (#839). With the title empty it needs its own name.
    if (view === 'start') el.setAttribute('aria-label', 'Wobble Beach'); else el.removeAttribute('aria-label');
  }
  function resetLogin(): void {
    $('ob-login-form').hidden = false; $('ob-mail').hidden = true;
    $('ob-login-status').textContent = '';
    code.clear();
  }
  const language = $('ob-lang') as HTMLSelectElement;
  for (const lang of LANGS) language.add(new Option(langName(lang), lang));
  language.addEventListener('change', () => { if (isLang(language.value)) ctx.actions.setLanguage(language.value); });

  function renderOnboard(): void {
    title();
    const d = draft || (draft = { name: randomName(Math.random), color: 'Orange', inputs: defaultInputs(ctx), explicitInputs: false, country: 'DE' });
    ($('ob-name') as HTMLInputElement).value = d.name;
    chips($('ob-color'), colorOptions(FREE_COLORS, null).filter((o): o is ChipOption<ColorName> => o.value !== 'random' && FREE_COLORS.includes(o.value)), d.color, v => d.color = v);
    $('ob-devrow').style.display = '';
    inputSelectionChips($('ob-dev'), ctx, d.inputs, value => {
      d.inputs = value; d.explicitInputs = true; renderOnboard();
    }, () => draft === d && !el.hidden, () => d.inputs);
    renderCountrySelect($('ob-country') as HTMLSelectElement, d.country);
    language.value = getLang();
  }
  $('ob-rnd').addEventListener('click', () => { draft!.name = randomName(Math.random); ($('ob-name') as HTMLInputElement).value = draft!.name; });
  $('ob-name').addEventListener('input', e => { draft!.name = (e.target as HTMLInputElement).value; });
  $('ob-country').addEventListener('change', e => { draft!.country = (e.target as HTMLSelectElement).value; });
  $('ob-new').addEventListener('click', () => showView('profile'));
  $('ob-login').addEventListener('click', () => showView('login'));
  $('ob-back').addEventListener('click', () => showView('start'));
  $('ob-login-back').addEventListener('click', () => showView('start'));
  $('ob-login-form').addEventListener('submit', event => {
    event.preventDefault();
    const input = $('ob-email') as HTMLInputElement;
    if (input.checkValidity()) void sendLink(input.value.trim());
  });
  async function sendLink(email: string): Promise<void> {
    const account = ctx.account, send = $('ob-login-send') as HTMLButtonElement;
    send.disabled = true;
    try { await account?.actions.requestLink(email); } finally { send.disabled = false; }
    if (view !== 'login') return;
    const status = account?.view.status;
    if (status === 'sent') {
      $('ob-login-form').hidden = true; $('ob-mail').hidden = false;
      $('ob-mail-text').textContent = t('screens.onboard.mailText', { email });
      $('ob-login-status').textContent = '';
    } else {
      // Not sent: keep the form so the player can try again, and say why.
      $('ob-login-status').textContent = t((status === 'rate-limited' || status === 'unavailable' ? `account.status.${status}` : 'account.status.error') as TextKey);
    }
  }
  /** One line in the login status: the title of a status and its hint, so the player learns what to do next. */
  function say(key: 'account.status.wrong-code' | 'account.status.code-locked' | 'account.status.code-expired' | 'account.status.rate-limited' | 'account.status.unavailable' | 'account.status.error'): void {
    $('ob-login-status').textContent = `${t(key as TextKey)} ${key === 'account.status.error' ? '' : t(`${key}.hint` as TextKey)}`.trim();
  }
  async function signInWithCode(raw: string): Promise<void> {
    const account = ctx.account;
    code.setBusy(true);
    try { await account?.actions.submitCode(raw); } finally { code.setBusy(false); }
    if (view !== 'login') return;
    const status = account?.view.status;
    if (account?.view.session && status === 'idle') { await finishSignIn(); return; }
    if (status === 'wrong-code') { say('account.status.wrong-code'); code.retry(); return; }
    if (status === 'code-locked' || status === 'code-expired') {
      // The code is dead: back to the e-mail form, which asks for a new mail.
      $('ob-login-form').hidden = false; $('ob-mail').hidden = true; code.clear();
      say(`account.status.${status}`); return;
    }
    say(status === 'rate-limited' || status === 'unavailable' ? `account.status.${status}` : 'account.status.error');
  }
  const hasProfile = (c: AccountSaveCandidate): boolean => c.collection.some(doc => parseDocKey(doc.key)?.kind === 'profile');
  /**
   * A signed-in player without a local profile gets the account profile, not the profile form: the one save that
   * holds a profile is chosen, and the page reloads with it. If the choice is not clear (no saved profile, or a
   * second save with one), the account tab opens with the choice, as a sign-in link does.
   */
  async function finishSignIn(): Promise<void> {
    const account = ctx.account, saves = account?.saves;
    $('ob-login-status').textContent = t('screens.onboard.signedIn');
    if (saves?.view.status === 'device-bound') await saves.actions.newDevice();
    const candidates = saves?.view.status === 'choose' ? saves.view.candidates : [];
    const mine = candidates.find(c => c.source === 'account' && !c.localId);
    if (saves && mine && hasProfile(mine) && !candidates.some(c => c !== mine && hasProfile(c))) {
      await saves.actions.select('account');
      if (saves.view.status === 'ready') return;
    }
    $('ob-login-status').textContent = '';
    account?.open?.();
  }
  $('ob-go').addEventListener('click', () => {
    const completed = draft;
    draft = null; // Invalidate pending permission callbacks before creating the profile.
    if (!completed) return;
    showView('start');
    const profile = ctx.profileActions.createFromDraft({ ...completed, name: completed.name.trim() });
    ctx.router.show('m-step1'); $('m-title').textContent = 'Wobble Beach'; ctx.profileActions.refreshButton(); ctx.screens.mainMenu.render(); replay($('m-step1'));   // Kachel-Sperre aufheben
    toast(t('screens.onboard.toast', { name: profile.name }));
  });
  applyI18n(el);
  return { el, def: ONBOARDING_DEF, render: renderOnboard, get previewColor() { return draft?.color ?? null; }, demoteTilt() { /* Permission rejection keeps the current draft selection. */ } };
}
