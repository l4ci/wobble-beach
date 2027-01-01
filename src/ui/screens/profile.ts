import { screenDef } from './defs';
import type { ProfileActions, ProfileFrom, ScreenRegistry, SessionQuery, SessionView, UiActions } from '../context';
import type { HomeReturn, ScreenDef, ScreenRouter } from '../router';
import type { Profile } from '../../config/types';
import type { AccountUi } from '../contracts/account';
import type { BoardUi } from '../contracts/board';
import { COLORS, playerTextColor } from '../../data/colors';
import { levelProgress } from '../../profile/economy';
import { randomName } from '../../data/names';
import { $, esc, replay } from '../dom';
import { toast } from '../components/toast';
import { setupConfirm, resetConfirmIdle, dangerAsk } from '../components/confirm';
import { renderCountrySelect, showFlagPreview } from '../components/country-select';
import { profileFigure } from '../components/beach-picture';
import { mountProfileFace, profileFormHtml } from '../components/profile-form';
import { closeButton, closeLabel } from '../components/close-button';
import { enterScreen, insertCard, setCardTitle, type ScreenHandle } from './types';
import { referralDate } from '../labels';
import { applyI18n } from '../i18n-dom';
import { clipPlayerName } from '@wobble/shared/protocol';
import { t } from '../../i18n';

const HTML = `<div id="m-profile" class="cv menu-style" hidden>
      ${profileFormHtml('pf', '<p class="pf-note" id="pf-country-lock" hidden></p>')}
      <div class="actions">
        <span class="left" id="pf-delgrp">${dangerAsk('pf-del', 'screens.profile.delete', 'screens.profile.deleteText', 'screens.profile.deleteGo', 'trash')}</span>
        <button class="btn primary" id="pf-done" type="button" data-i18n="screens.profile.done"></button>
      </div>
      ${closeButton('pf-back', 'screens.common.close')}
    </div>`;

export const PROFILE_DEF: ScreenDef = screenDef('m-profile');

/** Main-menu profile button (colour, name, level, progress to the next level) and the `--p`/`--pl` accent colours; `xp` null = no level (purist mode). */
export function updateProfileButton(profile: Profile | null, xp: number | null): void {
  if (!profile) return;
  const pill = $('m-profile1'), progress = xp === null ? null : levelProgress(xp);
  pill.innerHTML = `<i style="background:${COLORS[profile.color][0]}"></i><span class="pf-name">${esc(profile.name)}</span>${progress ? `<b class="pf-level">${progress.level}</b><span class="pf-xp" aria-hidden="true"><u style="width:${Math.floor(100 * progress.into / progress.span)}%"></u></span>` : ''}`;
  // Plain-text name for the accessible label; the main menu appends the account state to it.
  const label = progress ? `${profile.name} · ${t('screens.profile.level', { level: progress.level })}` : profile.name;
  pill.dataset.label = label;
  pill.setAttribute('aria-label', label + (pill.dataset.accountState ?? ''));
  document.documentElement.style.setProperty('--p', COLORS[profile.color][0]);
  document.documentElement.style.setProperty('--pl', COLORS[profile.color][1]);
  // Text in the profile colour (the "vs" lines) uses the readable tint (#1838); dots, rings and bars keep `--p`.
  document.documentElement.style.setProperty('--p-text', playerTextColor(COLORS[profile.color][0]));
}

export interface ProfileHandle extends ScreenHandle {
  show(from: ProfileFrom): void;
  /** Opener of the open editor; Close returns to it. */
  from(): ProfileFrom;
  /** Close the editor and return to its opener; the app's close rules call it last. */
  close(): void;
  /** The country lock follows the board entry: repaint it, only while the editor is visible. */
  renderBoard(): void;
  /** Run close cleanup without navigating or rendering the originating setup. */
  leave(): void;
}

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface ProfilePorts {
  cloud?: { account: Pick<AccountUi, 'view'>; board: Pick<BoardUi, 'view'> } | null;
  router: Pick<ScreenRouter, 'show'>;
  home: HomeReturn;
  actions: Pick<UiActions, 'applyColors' | 'applyProfileToPlayer1' | 'showOwnProfile'>;
  profileActions: Pick<ProfileActions, 'deleteActive' | 'refreshButton' | 'setCountry' | 'setName'>;
  query: Pick<SessionQuery, 'features' | 'phase'>;
  screens: Pick<ScreenRegistry, 'matchSetup' | 'onboarding' | 'tournamentSetup'>;
  session: SessionView;
}

/**
 * The editor of the active profile (#2888): name, country and delete, nothing else. Every change is saved at once; Done and the X close.
 * `close` runs for both and for Escape; it owns the back rules and ends in `handle.close()`.
 */
export function mountProfile(root: HTMLElement, ctx: ProfilePorts, close?: () => void): ProfileHandle {
  const el = insertCard(root, PROFILE_DEF.id, HTML);
  const s = ctx.session, a = ctx.actions;
  const face = mountProfileFace('pf');
  let dirty = false, active = false, from: ProfileFrom = 'step1';

  function render(): void {
    const profile = s.profile;
    if (!profile) return;
    if (!el.hidden) setCardTitle(t('screens.profile.editTitle'));
    closeLabel($('pf-back')).textContent = t('screens.common.close');
    renderDeleteText();
    // Not mid-game: the active player would change.
    $('pf-delgrp').style.display = ctx.query.phase === 'paused' ? 'none' : '';
    if (document.activeElement !== $('pf-name')) $<HTMLInputElement>('pf-name').value = profile.name;
    renderCountrySelect($<HTMLSelectElement>('pf-country'), profile.country, $('pf-flag'));
    face(profileFigure(profile, 'cheer', ctx.query.features.skins));
    renderCountryLock();
  }
  function renderDeleteText(): void { if (s.profile) $('pf-del-text').textContent = t('screens.profile.deleteText', { name: s.profile.name }); }
  /** While the lock of the board country (#1699) runs, the board profile's country cannot change: its select is disabled and the note names the date. */
  function renderCountryLock(): void {
    const view = ctx.cloud?.board.view(), until = view && view.status !== 'off' ? view.countryChangeAt : null;
    const locked = until !== null && until > Date.now() && view?.boardProfileId === s.profile?.id;
    const sel = $<HTMLSelectElement>('pf-country'), note = $('pf-country-lock');
    sel.disabled = locked; note.hidden = !locked;
    note.textContent = locked ? t('screens.profile.countryLocked', { date: referralDate(until) }) : '';
    if (locked) sel.setAttribute('aria-describedby', 'pf-country-lock'); else sel.removeAttribute('aria-describedby');
  }
  function show(opener: ProfileFrom): void {
    from = opener; dirty = false; active = true;
    if (s.profile) $<HTMLInputElement>('pf-name').value = s.profile.name;
    resetConfirmIdle('pf-del');
    ctx.router.show(PROFILE_DEF.id); render();
  }
  function leave(): void {
    if (!active) return;
    active = false;
    resetConfirmIdle('pf-del');
    if (dirty) toast(t('screens.profile.toastSaved'));
    dirty = false;
    ctx.home.title();
    if (from === 'step2') { if (s.mode === 'bot') a.applyProfileToPlayer1(); a.applyColors(false); }
    else if (from === 'tour') ctx.screens.tournamentSetup.syncProfiles();
    ctx.profileActions.refreshButton();
  }
  function closeProfile(): void {
    leave();
    if (from === 'step2') { ctx.router.show('m-step2'); enterScreen(ctx.screens.matchSetup); replay($('m-step2'), true); }
    else if (from === 'tour') { ctx.router.show('m-tour'); ctx.screens.tournamentSetup.render(); replay($('m-tour'), true); }
    else if (from === 'card') a.showOwnProfile();
    else ctx.home.to('m-step1');
  }

  $('pf-back').addEventListener('click', () => (close ?? closeProfile)());
  // Done is the X with a name: one click path, so history and the close rules see one button.
  $('pf-done').addEventListener('click', () => $('pf-back').click());
  $('pf-name').addEventListener('input', e => { const v = clipPlayerName((e.target as HTMLInputElement).value); if (v) { ctx.profileActions.setName(v); dirty = true; } });
  $('pf-rnd').addEventListener('click', () => { dirty = true; ctx.profileActions.setName(randomName(Math.random)); render(); });
  $('pf-country').addEventListener('change', e => { const v = (e.target as HTMLSelectElement).value; showFlagPreview($('pf-flag'), v); ctx.profileActions.setCountry(v); });
  // The sentence names the profile as it is now, so a rename without a re-render is covered.
  $('pf-del').addEventListener('click', renderDeleteText);
  setupConfirm('pf-del', 'screens.profile.deleteGo', () => {
    if (ctx.query.phase === 'paused' || !s.profile) return;
    const gone = ctx.profileActions.deleteActive();
    dirty = false;   // the edited profile is gone: a later leave has nothing to report as saved
    if (s.profile) { $('pf-back').click(); toast(t('screens.profile.toastDeleted', { name: gone.name })); return; }
    active = false;
    ctx.home.title();
    ctx.router.show('m-onboard'); ctx.screens.onboarding.render();
  }, { box: 'pf-del-box' });
  applyI18n(el);
  return { el, def: PROFILE_DEF, render, show, from: () => from, close: closeProfile, leave, renderBoard: () => { if (!el.hidden) renderCountryLock(); } };
}
