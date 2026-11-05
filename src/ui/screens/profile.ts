import type { ColorName } from '../../data/colors';
import type { UiContext, ProfileFrom } from '../context';
import type { ScreenDef } from '../router';
import type { Profile } from '../../config/types';
import { COLORS } from '../../data/colors';
import { countries } from '../../data/countries';
import { ACH, fmtTime } from '../../data/achievements';
import { achTier } from '../../profile/achievements';
import { levelProgress } from '../../profile/economy';
import { randomName } from '../../data/names';
import { $, esc, replay } from '../dom';
import { chips, type ChipOption } from '../components/chips';
import { toast } from '../components/toast';
import { setupConfirm, resetConfirmIdle } from '../components/confirm';
import { flagOf } from '../components/slot';
import { levelRing } from '../components/level-ring';
import { ballOptions } from '../components/ball-options';
import { colorOptions } from '../components/color-options';
import { insertCard, type ScreenHandle } from './types';
import { applyI18n } from '../i18n-dom';
import { t } from '../../i18n';
import type { TextKey } from '../../i18n';

const HTML = `<div id="m-profile" class="cv" hidden>
      <div class="pfhead" id="pf-head"></div>
      <div class="tabs" id="pf-tabs" hidden><button class="chip on" data-tab="stats" data-i18n="screens.profile.tabStats"></button><button class="chip" id="pf-tab-ach" data-tab="ach" data-i18n="screens.profile.tabAch"></button></div>
      <div class="sect" data-sec="settings">
        <div class="row" id="pf-switchrow"><span class="rl" data-i18n="screens.profile.profiles"></span><span class="chips" id="pf-switch"></span></div>
        <div class="row prow"><span class="rl" data-i18n="screens.common.name"></span><input id="pf-name" maxlength="18" spellcheck="false"><button class="chip" id="pf-rnd" data-i18n-title="screens.common.randomName">🎲</button></div>
        <div class="row"><span class="rl" data-i18n="screens.common.color"></span><span class="chips sw" id="pf-color"></span></div>
        <div class="row"><span class="rl" data-i18n="screens.profile.ball"></span><span class="chips sw balls" id="pf-ball"></span></div>
        <div class="row"><span class="rl" data-i18n="screens.common.country"></span><select id="pf-country"></select></div>
      </div>
      <div class="sect" data-sec="stats" hidden>
        <div id="pf-stats" class="statgrid"></div>
      </div>
      <div class="sect" data-sec="ach" hidden>
        <div class="label"><span data-i18n="screens.profile.tabAch"></span> <span id="pf-achcount" style="opacity:.6;font-size:16px;-webkit-text-stroke:0;color:#6b7390;font-family:Fredoka"></span></div>
        <div id="pf-ach" class="achgrid"></div>
      </div>
      <div class="actions">
        <span class="left" id="pf-statsgrp"><button id="pf-stats-open"></button></span>
        <span class="left" id="pf-resetgrp"><button id="pf-reset" class="danger" data-i18n="screens.profile.reset"></button><button id="pf-reset-cancel" hidden data-i18n="screens.common.cancel"></button><button id="pf-reset-go" class="danger" hidden disabled data-i18n="screens.profile.resetGo"></button></span>
        <span class="left" id="pf-delgrp"><button id="pf-del" class="danger" data-i18n="screens.profile.delete"></button><button id="pf-del-cancel" hidden data-i18n="screens.common.cancel"></button><button id="pf-del-go" class="danger" hidden disabled data-i18n="screens.profile.deleteGo"></button></span>
        <button id="pf-back" class="primary" data-i18n="screens.profile.save"></button>
      </div>
    </div>`;

/** Kopfzeile über den Tabs: Ring, Name, Fortschrittsbalken und Rest bis zum nächsten Level. */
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

export interface ProfileHandle extends ScreenHandle {
  show(from: ProfileFrom, tab?: string): void;
  setTab(t: string): void;
  tab(): string;
  onTabChange?: (tab: string) => void;
  /** Run close cleanup without navigating or rendering the originating setup. */
  leave(): void;
}

export function mountProfile(root: HTMLElement, ctx: UiContext): ProfileHandle {
  const el = insertCard(root, PROFILE_DEF.id, HTML);
  const s = ctx.session, a = ctx.actions;
  let pfTab = 'settings', pfDirty = false, active = false;
  let profileFrom: ProfileFrom = 'step1';
  let statsFromProfile = false;   // Statistik-Ansicht aus dem Profil geöffnet: Zurück führt ins Profil statt ins Menü

  function pfBackLabel(): string { return t(pfTab !== 'settings' ? statsFromProfile ? 'screens.common.back' : 'screens.profile.close' : pfDirty ? 'screens.profile.saveClose' : 'screens.profile.pick'); }
  /** Texte, die vom aktiven Tab und der Sprache abhängen (Titel, Statistik-Knopf, Zurück-Knopf). */
  function renderTabTexts(): void {
    $('pf-stats-open').textContent = t(ctx.query.features.achievements ? 'screens.profile.statsAch' : 'screens.profile.tabStats');
    // Mit Level-Kopfzeile ersetzt sie den Titel; im Puristen-Modus (keine Kopfzeile) bleibt der Tab-Titel
    if (!el.hidden) $('m-title').textContent = ctx.query.features.progression ? '' : t(pfTab === 'settings' ? 'screens.title.profile' : pfTab === 'stats' ? 'screens.title.stats' : 'screens.title.achievements');
    $('pf-back').textContent = pfBackLabel();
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
        resetConfirmIdle('pf-reset'); resetConfirmIdle('pf-del');
      });
    }
    $('pf-delgrp').style.display = (canSwitch && s.profiles.length > 1 && pfTab === 'settings') ? '' : 'none';
    renderTabTexts();
    if (document.activeElement !== $('pf-name')) ($('pf-name') as HTMLInputElement).value = profile.name;
    chips($('pf-color'), colorOptions(ctx, null).filter((o): o is ChipOption<ColorName> => o.value !== 'random'), profile.color, ctx.profileActions.setColor);
    chips($('pf-ball'), ballOptions(ctx), profile.ball, ctx.profileActions.setBall);
    renderCountrySelect($('pf-country') as HTMLSelectElement, profile.country);
    const st = s.stats[profile.id];
    renderHead();
    const q = st.games ? Math.round(100 * st.wins / st.games) : 0;
    const cell = (v: string | number, k: TextKey) => `<div class="stat"><b>${v}</b><span>${t(k)}</span></div>`;
    $('pf-stats').innerHTML = cell(st.games, 'screens.stat.games') + cell(st.wins, 'screens.stat.wins') + cell(st.losses, 'screens.stat.losses') + cell(q + ' %', 'screens.stat.winRate') +
      cell(`${st.points} : ${st.pointsAgainst}`, 'screens.stat.points') + cell(st.touches, 'screens.stat.touches') + cell(st.smashes, 'screens.stat.smashes') + cell(st.faults, 'screens.stat.faults') +
      cell(st.longestRally, 'screens.stat.rally') + cell(st.bestStreak, 'screens.stat.streak') + cell(`${st.botWins[0]}·${st.botWins[1]}·${st.botWins[2]}`, 'screens.stat.botWins') +
      cell(`${st.tournamentWins}/${st.tournaments}`, 'screens.stat.tournaments') + cell(fmtTime(st.seconds), 'screens.stat.time') +
      (ctx.query.features.progression ? cell(st.gold, 'screens.stat.gold') : '');
    $('pf-tab-ach').style.display = ctx.query.features.achievements ? '' : 'none';
    const total = ACH.reduce((x, ac) => x + ac.tiers.length, 0), got = ACH.reduce((x, ac) => x + achTier(ac, st), 0);
    $('pf-achcount').textContent = t('screens.profile.stages', { got, total });
    $('pf-ach').innerHTML = ACH.map(ac => {
      const tier = achTier(ac, st), v = ac.val(st), maxed = tier >= ac.tiers.length;
      const nextN = maxed ? ac.tiers[ac.tiers.length - 1][0] : ac.tiers[tier][0], prevN = tier > 0 ? ac.tiers[tier - 1][0] : 0;
      const pct = maxed ? 100 : Math.min(100, Math.round(100 * (v - prevN) / (nextN - prevN)));
      const f = ac.fmt || ((x: number) => x);
      const title = tier > 0 ? ac.tiers[tier - 1][1] : ac.tiers[0][1];
      const sub = maxed ? t('screens.ach.maxed', { value: f(v) }) : `${f(v)} / ${f(nextN)} → ${ac.tiers[tier][1]}`;
      const stars = ac.tiers.map((_, k) => k < tier ? '★' : '☆').join('');
      if (ac.hidden && tier === 0) return `<div class="ach locked"><span class="ic">❓</span><div style="flex:1"><b>${t('screens.ach.hiddenTitle')}</b><small>${t('screens.ach.hiddenSub')}</small></div></div>`;
      return `<div class="ach ${tier > 0 ? '' : 'locked'}"><span class="ic">${ac.ic}</span><div style="flex:1"><b>${title} <span style="opacity:.6;font-weight:400;font-size:11px">${stars}</span></b><small>${ac.name} · ${sub}</small><div class="bar"><i style="width:${pct}%"></i></div></div></div>`;
    }).join('');
  }
  function setProfileTab(t: string): void {
    if (t === 'ach' && !ctx.query.features.achievements) t = 'stats';   // Puristen-Modus: kein Erfolge-Tab
    const changed = pfTab !== t;
    pfTab = t;
    $('m-profile').classList.toggle('pfx', t !== 'settings');   // Kopf-Widget liegt in Stats/Erfolge über dem Kartenrand
    $('pf-tabs').hidden = t === 'settings';   // Profil und Statistik/Erfolge sind getrennte Ansichten (#138)
    $('pf-statsgrp').style.display = t === 'settings' ? '' : 'none';
    document.querySelectorAll<HTMLElement>('#pf-tabs .chip').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
    document.querySelectorAll<HTMLElement>('#m-profile [data-sec]').forEach(sec => { sec.hidden = sec.dataset.sec !== t; });
    $('pf-resetgrp').style.display = t === 'settings' ? 'none' : '';
    $('pf-delgrp').style.display = (t === 'settings' && ctx.query.phase !== 'paused' && s.profiles.length > 1) ? '' : 'none';
    renderTabTexts();
    resetConfirmIdle('pf-reset'); resetConfirmIdle('pf-del');
    placeHead();
    if (changed) handle.onTabChange?.(pfTab);
  }
  /** Das Widget ist in Stats/Erfolge `position:fixed` (die scrollende Karte würde es abschneiden) und wird mittig auf die Oberkante der Karte gesetzt. */
  function placeHead(): void {
    const head = $('pf-head'), card = $('cardwrap'), pane = $('m-profile');
    if (!pane.classList.contains('pfx') || pane.hidden || head.style.display === 'none') { head.style.width = head.style.left = head.style.top = ''; pane.style.removeProperty('--pfx-pad'); return; }
    // Platz unter dem Widget: halbe Höhe (Karte mittig) – reicht die Karte bis an den Rand, wandert das Widget nicht höher als 4px und der Platz wächst.
    pane.style.setProperty('--pfx-pad', `${head.offsetHeight / 2 + 12}px`);
    const r = card.getBoundingClientRect();
    const top = Math.max(4, r.top - head.offsetHeight / 2);
    pane.style.setProperty('--pfx-pad', `${top + head.offsetHeight - r.top + 12}px`);
    head.style.width = `${r.width - 96}px`;
    head.style.left = `${r.left + 48}px`;
    head.style.top = `${top}px`;
  }
  window.addEventListener('resize', placeHead);
  function showProfile(from: ProfileFrom, tab?: string): void {
    profileFrom = from; pfDirty = false; statsFromProfile = false; active = true;
    ($('pf-name') as HTMLInputElement).value = s.profile!.name;
    ctx.router.show('m-profile'); $('m-title').textContent = ''; renderProfile(); setProfileTab(tab || 'settings');
  }

  document.querySelectorAll<HTMLElement>('#pf-tabs .chip').forEach(b => b.addEventListener('click', () => setProfileTab(b.dataset.tab!)));
  $('pf-stats-open').addEventListener('click', () => { statsFromProfile = true; setProfileTab('stats'); });
  $('pf-back').addEventListener('click', () => {
    resetConfirmIdle('pf-reset'); resetConfirmIdle('pf-del');
    if (pfTab !== 'settings' && statsFromProfile) { statsFromProfile = false; setProfileTab('settings'); return; }
    leaveProfile();
    if (profileFrom === 'step2') { ctx.router.show('m-step2'); ctx.screens.matchSetup.render(); replay($('m-step2'), true); }
    else if (profileFrom === 'tour') { ctx.router.show('m-tour'); ctx.screens.tournamentSetup.render(); replay($('m-tour'), true); }
    else { ctx.router.show('m-step1'); replay($('m-step1'), true); }
  });
  function leaveProfile(): void {
    if (!active) return;
    active = false;
    resetConfirmIdle('pf-reset'); resetConfirmIdle('pf-del');
    if (pfDirty) toast(t('screens.profile.toastSaved'));
    pfDirty = false; statsFromProfile = false;
    $('m-title').textContent = 'Wobble Beach';
    if (profileFrom === 'step2') { if (s.mode === 'bot') a.applyProfileToPlayer1(); a.applyColors(false); }
    else if (profileFrom === 'tour') ctx.screens.tournamentSetup.syncProfiles();
    ctx.profileActions.refreshButton();
  }
  $('pf-name').addEventListener('input', e => { const v = (e.target as HTMLInputElement).value.trim(); if (v) { ctx.profileActions.setName(v.slice(0, 18)); renderHead(); const on = $('pf-switch').querySelector('.chip.on'); if (on) on.textContent = '👤 ' + s.profile!.name; pfDirty = true; $('pf-back').textContent = pfBackLabel(); } });
  $('pf-rnd').addEventListener('click', () => { pfDirty = true; ctx.profileActions.setName(randomName(Math.random)); renderProfile(); });
  $('pf-country').addEventListener('change', e => ctx.profileActions.setCountry((e.target as HTMLSelectElement).value));
  setupConfirm('pf-reset', 'screens.profile.resetGo', () => { ctx.profileActions.resetStats(); renderProfile(); toast(t(ctx.query.features.achievements ? 'screens.profile.toastResetAch' : 'screens.profile.toastReset')); });
  setupConfirm('pf-del', 'screens.profile.deleteGo', () => {
    if (s.profiles.length < 2) return;
    const gone = ctx.profileActions.deleteActive();
    renderProfile(); toast(t('screens.profile.toastDeleted', { name: gone.name }));
  });
  applyI18n(el);
  const handle: ProfileHandle = { el, def: PROFILE_DEF, render: renderProfile, show: showProfile, setTab: setProfileTab, tab: () => pfTab, leave: leaveProfile };
  return handle;
}
