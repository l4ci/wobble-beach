import type { UiContext, ProfileFrom } from '../context';
import type { ScreenDef } from '../router';
import type { Profile } from '../../config/types';
import { COLORS } from '../../data/colors';
import { countries } from '../../data/countries';
import { levelProgress } from '../../profile/economy';
import { randomName } from '../../data/names';
import { $, esc, replay } from '../dom';
import { chips } from '../components/chips';
import { toast } from '../components/toast';
import { setupConfirm, resetConfirmIdle } from '../components/confirm';
import { flagOf } from '../components/slot';
import { levelRing } from '../components/level-ring';
import { insertCard, type ScreenHandle } from './types';
import { applyI18n } from '../i18n-dom';
import { t } from '../../i18n';

const HTML = `<div id="m-profile" class="cv" hidden>
      <div class="pfhead" id="pf-head"></div>
      <div class="sect" data-sec="settings">
        <div class="row" id="pf-switchrow"><span class="rl" data-i18n="screens.profile.profiles"></span><span class="chips" id="pf-switch"></span></div>
        <div class="row prow"><span class="rl" data-i18n="screens.common.name"></span><input id="pf-name" maxlength="18" spellcheck="false"><button class="chip" id="pf-rnd" data-i18n-title="screens.common.randomName">🎲</button></div>
        <div class="row"><span class="rl" data-i18n="screens.common.country"></span><select id="pf-country"></select></div>
      </div>
      <div class="actions">
        <span class="left" id="pf-statsgrp"><button id="pf-stats-open"></button></span>
        <span class="left" id="pf-delgrp"><button id="pf-del" class="danger" data-i18n="screens.profile.delete"></button><button id="pf-del-cancel" hidden data-i18n="screens.common.cancel"></button><button id="pf-del-go" class="danger" hidden disabled data-i18n="screens.profile.deleteGo"></button></span>
        <button id="pf-back" class="primary" data-i18n="screens.common.close"></button>
      </div>
    </div>`;

/** Kopfzeile des Profils: Ring, Name, Fortschrittsbalken und Rest bis zum nächsten Level. */
export function profileHeader(profile: Profile, xp: number): string {
  const { level, into, span, left } = levelProgress(xp), pct = Math.round(1000 * into / span) / 10;
  return `${levelRing(xp, 56)}<div class="meta"><span class="name">${esc(profile.name)} ${flagOf(profile.country)}</span>`
    + `<div class="xpbar"><i style="width:${pct}%"></i></div>`
    + `<div class="xpline"><span>${t('screens.profile.level', { level })}</span><span>${t('screens.profile.xpLeft', { left, next: level + 1 })}</span></div></div>`;
}

export const PROFILE_DEF: ScreenDef = { id: 'm-profile', group: 'menu', primary: 'pf-back' };

export function renderCountrySelect(sel: HTMLSelectElement, value: string): void {
  sel.innerHTML = ''; for (const [c, l] of countries()) sel.add(new Option(l, c, false, c === value));
}

/** Main-menu profile button and the `--p`/`--pl` accent colours; `xp` null = ohne Level-Ring (Puristen-Modus). */
export function updateProfileButton(profile: Profile | null, xp: number | null): void {
  if (!profile) return;
  $('m-profile1').innerHTML = `<i style="background:${COLORS[profile.color][0]}"></i><span>${esc(profile.name)} ${flagOf(profile.country)}</span>${xp === null ? '' : levelRing(xp)}`;
  document.documentElement.style.setProperty('--p', COLORS[profile.color][0]);
  document.documentElement.style.setProperty('--pl', COLORS[profile.color][1]);
}

export type ProfileTab = 'settings';

export interface ProfileHandle extends ScreenHandle {
  show(from: ProfileFrom, tab?: ProfileTab): void;
  /** Show the still open profile again (back from the stats screen) without resetting its opener or edits. */
  reopen(tab?: ProfileTab): void;
  setTab(t: ProfileTab): void;
  tab(): ProfileTab;
  onTabChange?: (tab: ProfileTab) => void;
  /** Close the profile and return to its opener. */
  close(): void;
  /** Run close cleanup without navigating or rendering the originating setup. */
  leave(): void;
}

export function mountProfile(root: HTMLElement, ctx: UiContext): ProfileHandle {
  const el = insertCard(root, PROFILE_DEF.id, HTML);
  const s = ctx.session, a = ctx.actions;
  let pfTab: ProfileTab = 'settings', pfDirty = false, active = false;
  let profileFrom: ProfileFrom = 'step1';

  /** Texte, die von der Sprache abhängen (Titel, Statistik-Knopf, Schließen-Knopf). */
  function renderTabTexts(): void {
    $('pf-stats-open').textContent = t(ctx.query.features.achievements ? 'screens.profile.statsAch' : 'screens.profile.tabStats');
    // Mit Level-Kopfzeile ersetzt sie den Titel; im Puristen-Modus (keine Kopfzeile) steht der Titel
    if (!el.hidden) $('m-title').textContent = ctx.query.features.progression ? '' : t('screens.title.profile');
    $('pf-back').textContent = t('screens.common.close');
  }
  function renderHead(): void {
    const on = ctx.query.features.progression;   // Puristen-Modus: keine Level-Kopfzeile
    $('pf-head').style.display = on ? '' : 'none';
    if (on) $('pf-head').innerHTML = profileHeader(s.profile!, s.stats[s.profile!.id]?.xp ?? 0);
  }
  function renderProfile(): void {
    const profile = s.profile!;
    // Profil wechseln / neu anlegen – nicht mitten im Spiel (dort würde der aktive Spieler wechseln)
    const canSwitch = ctx.query.phase !== 'paused';
    $('pf-switchrow').style.display = canSwitch ? '' : 'none';
    if (canSwitch) {
      const opts = s.profiles.map(p => ({ value: p.id, label: '👤 ' + p.name })).concat([{ value: '__new', label: t('screens.profile.new') }]);
      chips($('pf-switch'), opts, profile.id, v => {
        if (v === '__new') {
          const np = ctx.profileActions.create();
          toast(t('screens.profile.toastNew', { name: np.name }));
        } else ctx.profileActions.switchTo(v);
        resetConfirmIdle('pf-del');
      });
    }
    $('pf-delgrp').style.display = (canSwitch && pfTab === 'settings') ? '' : 'none';
    renderTabTexts();
    if (document.activeElement !== $('pf-name')) ($('pf-name') as HTMLInputElement).value = profile.name;
    renderCountrySelect($('pf-country') as HTMLSelectElement, profile.country);
    renderHead();
  }
  function setProfileTab(next: ProfileTab): void {
    const changed = pfTab !== next;
    pfTab = next;
    $('pf-delgrp').style.display = (next === 'settings' && ctx.query.phase !== 'paused') ? '' : 'none';
    renderTabTexts();
    resetConfirmIdle('pf-del');
    if (changed) handle.onTabChange?.(pfTab);
  }
  function showProfile(from: ProfileFrom, tab: ProfileTab = 'settings'): void {
    profileFrom = from; pfDirty = false; active = true;
    ($('pf-name') as HTMLInputElement).value = s.profile!.name;
    ctx.router.show('m-profile'); $('m-title').textContent = ''; renderProfile(); setProfileTab(tab);
  }
  function reopenProfile(tab: ProfileTab = 'settings'): void {
    if (!active) { showProfile('step1', tab); return; }
    ctx.router.show('m-profile'); renderProfile(); setProfileTab(tab);
  }
  function closeProfile(): void {
    leaveProfile();
    if (profileFrom === 'step2') { ctx.router.show('m-step2'); ctx.screens.matchSetup.render(); replay($('m-step2'), true); }
    else if (profileFrom === 'tour') { ctx.router.show('m-tour'); ctx.screens.tournamentSetup.render(); replay($('m-tour'), true); }
    else { ctx.router.show('m-step1'); replay($('m-step1'), true); }
  }

  // The profile stays open underneath the stats screen: its opener and pending edits survive the detour.
  $('pf-stats-open').addEventListener('click', () => { resetConfirmIdle('pf-del'); ctx.actions.showStats('profile', 'stats'); });
  $('pf-back').addEventListener('click', closeProfile);
  function leaveProfile(): void {
    if (!active) return;
    active = false;
    resetConfirmIdle('pf-del');
    if (pfDirty) toast(t('screens.profile.toastSaved'));
    pfDirty = false;
    $('m-title').textContent = 'Wobble Beach';
    if (profileFrom === 'step2') { if (s.mode === 'bot') a.applyProfileToPlayer1(); a.applyColors(false); }
    else if (profileFrom === 'tour') ctx.screens.tournamentSetup.syncProfiles();
    ctx.profileActions.refreshButton();
  }
  $('pf-name').addEventListener('input', e => { const v = (e.target as HTMLInputElement).value.trim(); if (v) { ctx.profileActions.setName(v.slice(0, 18)); renderHead(); const on = $('pf-switch').querySelector('.chip.on'); if (on) on.textContent = '👤 ' + s.profile!.name; pfDirty = true; } });
  $('pf-rnd').addEventListener('click', () => { pfDirty = true; ctx.profileActions.setName(randomName(Math.random)); renderProfile(); });
  $('pf-country').addEventListener('change', e => ctx.profileActions.setCountry((e.target as HTMLSelectElement).value));
  setupConfirm('pf-del', 'screens.profile.deleteGo', () => {
    if (ctx.query.phase === 'paused' || !s.profile) return;
    const gone = ctx.profileActions.deleteActive();
    if (!s.profile) {
      $('m-title').textContent = 'Wobble Beach';
      ctx.router.show('m-onboard'); ctx.screens.onboarding.render();
      return;
    }
    renderProfile(); toast(t('screens.profile.toastDeleted', { name: gone.name }));
  });
  applyI18n(el);
  const handle: ProfileHandle = { el, def: PROFILE_DEF, render: renderProfile, show: showProfile, reopen: reopenProfile, setTab: setProfileTab, tab: () => pfTab,
    close: closeProfile, leave: leaveProfile };
  return handle;
}
