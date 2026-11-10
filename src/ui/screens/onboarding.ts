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
import { LANGS, getLang, isLang, langName, t } from '../../i18n';

const HTML = `<div id="m-onboard" class="cv" hidden>
      <div class="label" data-i18n="screens.onboard.welcome"></div>
      <div class="row prow"><label class="rl" for="ob-name" data-i18n="screens.common.name"></label><input id="ob-name" maxlength="18" spellcheck="false" data-i18n-placeholder="screens.onboard.namePlaceholder"><button class="chip" id="ob-rnd" data-i18n-title="screens.common.randomName" data-i18n-aria-label="screens.common.randomName"><span aria-hidden="true">🎲</span></button></div>
      <div class="row"><span class="rl" data-i18n="screens.common.color"></span><span class="chips sw" id="ob-color"></span></div>
      <div class="row" id="ob-devrow"><span class="rl" data-i18n="screens.common.input"></span><span class="chips" id="ob-dev"></span></div>
      <div class="row"><label class="rl" for="ob-country" data-i18n="screens.common.country"></label><select id="ob-country"></select></div>
      <div class="row"><label class="rl" for="ob-lang" data-i18n="screens.settings.language"></label><select id="ob-lang"></select></div>
      <p style="font-size:12px;opacity:.6;margin:8px 0 0" data-i18n="screens.onboard.note"></p>
      <div class="actions"><button id="ob-go" class="primary" data-i18n="screens.onboard.go"></button></div>
    </div>`;

export const ONBOARDING_DEF: ScreenDef = { id: 'm-onboard', group: 'menu', primary: 'ob-go' };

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
}

export function mountOnboarding(root: HTMLElement, ctx: OnboardingPorts): OnboardingHandle {
  const el = insertCard(root, ONBOARDING_DEF.id, HTML);
  let draft: OnboardDraft | null = null;
  const language = $('ob-lang') as HTMLSelectElement;
  for (const lang of LANGS) language.add(new Option(langName(lang), lang));
  language.addEventListener('change', () => { if (isLang(language.value)) ctx.actions.setLanguage(language.value); });

  function renderOnboard(): void {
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
  $('ob-go').addEventListener('click', () => {
    const completed = draft;
    draft = null; // Invalidate pending permission callbacks before creating the profile.
    if (!completed) return;
    const profile = ctx.profileActions.createFromDraft({ ...completed, name: completed.name.trim() });
    ctx.router.show('m-step1'); ctx.profileActions.refreshButton(); ctx.screens.mainMenu.render(); replay($('m-step1'));   // Kachel-Sperre aufheben
    toast(t('screens.onboard.toast', { name: profile.name }));
  });
  applyI18n(el);
  return { el, def: ONBOARDING_DEF, render: renderOnboard, get previewColor() { return draft?.color ?? null; }, demoteTilt() { /* Permission rejection keeps the current draft selection. */ } };
}
