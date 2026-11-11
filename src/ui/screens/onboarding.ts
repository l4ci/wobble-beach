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
import type { AccountActions, AccountView } from '../contracts/account';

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
        <div class="row prow"><input id="ob-name" maxlength="18" spellcheck="false" data-i18n-placeholder="screens.onboard.namePlaceholder"><button class="chip" id="ob-rnd" data-i18n-title="screens.common.randomName">🎲</button></div>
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
  /** The sign-in link request; the view's status tells whether the mail went out. */
  account?: { readonly view: Pick<AccountView, 'status'>; readonly actions: Pick<AccountActions, 'requestLink'> };
}

export function mountOnboarding(root: HTMLElement, ctx: OnboardingPorts): OnboardingHandle {
  const el = insertCard(root, ONBOARDING_DEF.id, HTML);
  let draft: OnboardDraft | null = null;
  let view: OnboardView = 'start';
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
  function title(): void { if (!el.hidden) $('m-title').textContent = view === 'start' ? '' : 'Wobble Beach'; }
  function resetLogin(): void {
    $('ob-login-form').hidden = false; $('ob-mail').hidden = true;
    $('ob-login-status').textContent = '';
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
