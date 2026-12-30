import type { ProfileActions, SessionQuery, UiActions } from '../context';
import type { HomeReturn, ScreenRouter } from '../router';
import type { NewProfile } from '../contracts/actions';
import { clipPlayerName } from '@wobble/shared/protocol';
import { defaultSkinRef } from '../../config/skin';
import { randomName } from '../../data/names';
import { closeButton } from '../components/close-button';
import { profileFigure } from '../components/beach-picture';
import { renderCountrySelect, showFlagPreview } from '../components/country-select';
import { mountProfileFace, profileFormHtml } from '../components/profile-form';
import { toast } from '../components/toast';
import { insertCard, setCardTitle, type ScreenHandle } from './types';
import { $ } from '../dom';
import { applyI18n } from '../i18n-dom';
import { t } from '../../i18n';
import { NEW_PROFILE_DEF } from './defs';

const HTML = `<div id="m-newprofile" class="cv menu-style" hidden>
  ${profileFormHtml('np')}
  <div class="actions"><button class="btn primary" id="np-create" type="button" data-i18n="screens.profile.create"></button></div>
  ${closeButton('np-back', 'screens.common.close')}
</div>`;
export { NEW_PROFILE_DEF } from './defs';

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface NewProfilePorts {
  router: Pick<ScreenRouter, 'show'>;
  home: Pick<HomeReturn, 'to'>;
  actions: Pick<UiActions, 'saveSettings'>;
  profileActions: Pick<ProfileActions, 'create' | 'draft'>;
  query: Pick<SessionQuery, 'features' | 'phase'>;
}
export type NewProfileHandle = ScreenHandle & {
  /** Shows the window with a new suggestion. */
  open(): void;
};

/** "New profile" (#2888): a suggested name and country to change. Only Create makes a profile and plays with it; the X leaves nothing behind. */
export function mountNewProfile(root: HTMLElement, ctx: NewProfilePorts): NewProfileHandle {
  const el = insertCard(root, NEW_PROFILE_DEF.id, HTML);
  const face = mountProfileFace('np'), name = $<HTMLInputElement>('np-name'), country = $<HTMLSelectElement>('np-country');
  let draft: NewProfile | null = null;
  function render(): void {
    applyI18n(el);
    if (!el.hidden) setCardTitle(t('screens.profile.new'));
    if (!draft) return;
    if (document.activeElement !== name) name.value = draft.name;
    renderCountrySelect(country, draft.country, $('np-flag'));
    face(profileFigure({ skin: defaultSkinRef(), color: draft.color }, 'cheer', ctx.query.features.skins));
  }
  function open(): void {
    draft = ctx.profileActions.draft();
    ctx.router.show(NEW_PROFILE_DEF.id);
    render();
  }
  name.addEventListener('input', () => { if (draft) draft = { ...draft, name: clipPlayerName(name.value) }; });
  $('np-rnd').addEventListener('click', () => { if (draft) { draft = { ...draft, name: randomName(Math.random) }; render(); } });
  country.addEventListener('change', () => { if (draft) { draft = { ...draft, country: country.value }; showFlagPreview($('np-flag'), country.value); } });
  $('np-create').addEventListener('click', () => {
    if (!draft || ctx.query.phase === 'paused') return;   // the active player would change mid-game
    const made = ctx.profileActions.create(draft);
    draft = null;
    ctx.actions.saveSettings();
    $('np-back').click();   // one way back, through history: Back never leads to the filled form again
    toast(t('screens.profile.toastNew', { name: made.name }));
  });
  $('np-back').addEventListener('click', () => { draft = null; ctx.home.to('m-step1'); });
  render();
  return { el, def: NEW_PROFILE_DEF, render, open };
}
