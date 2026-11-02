import type { ColorName } from '../../data/colors';
import type { UiContext, ProfileFrom } from '../context';
import type { ScreenDef } from '../router';
import type { Profile } from '../../storage/types';
import { COLORS } from '../../data/colors';
import { COUNTRIES } from '../../data/countries';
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

const HTML = `<div id="m-profile" class="cv" hidden>
      <div class="pfhead" id="pf-head"></div>
      <div class="tabs" id="pf-tabs" hidden><button class="chip on" data-tab="stats">Statistik</button><button class="chip" id="pf-tab-ach" data-tab="ach">Erfolge</button></div>
      <div class="sect" data-sec="settings">
        <div class="row" id="pf-switchrow"><span class="rl">Profile</span><span class="chips" id="pf-switch"></span></div>
        <div class="row prow"><span class="rl">Name</span><input id="pf-name" maxlength="18" spellcheck="false"><button class="chip" id="pf-rnd" title="Zufallsname">🎲</button></div>
        <div class="row"><span class="rl">Farbe</span><span class="chips sw" id="pf-color"></span></div>
        <div class="row"><span class="rl">Ball</span><span class="chips sw balls" id="pf-ball"></span></div>
        <div class="row"><span class="rl">Land</span><select id="pf-country"></select></div>
      </div>
      <div class="sect" data-sec="stats" hidden>
        <div id="pf-stats" class="statgrid"></div>
      </div>
      <div class="sect" data-sec="ach" hidden>
        <div class="label">Erfolge <span id="pf-achcount" style="opacity:.6;font-size:16px;-webkit-text-stroke:0;color:#6b7390;font-family:Fredoka"></span></div>
        <div id="pf-ach" class="achgrid"></div>
      </div>
      <div class="actions">
        <span class="left" id="pf-statsgrp"><button id="pf-stats-open"></button></span>
        <span class="left" id="pf-resetgrp"><button id="pf-reset" class="danger">Zurücksetzen</button><button id="pf-reset-cancel" hidden>Abbrechen</button><button id="pf-reset-go" class="danger" hidden disabled>Wirklich zurücksetzen</button></span>
        <span class="left" id="pf-delgrp"><button id="pf-del" class="danger">Profil löschen</button><button id="pf-del-cancel" hidden>Abbrechen</button><button id="pf-del-go" class="danger" hidden disabled>Wirklich löschen</button></span>
        <button id="pf-back" class="primary">Speichern</button>
      </div>
    </div>`;

/** Kopfzeile über den Tabs: Ring, Name, Fortschrittsbalken und Rest bis zum nächsten Level. */
export function profileHeader(profile: Profile, xp: number): string {
  const { level, into, span, left } = levelProgress(xp), pct = Math.round(1000 * into / span) / 10;
  return `${levelRing(xp, 56)}<div class="meta"><span class="name">${esc(profile.name)} ${flagOf(profile.country)}</span>`
    + `<div class="xpbar"><i style="width:${pct}%"></i></div>`
    + `<div class="xpline"><span>Level ${level}</span><span>noch <b>${left} XP</b> bis Level ${level + 1}</span></div></div>`;
}

export const PROFILE_DEF: ScreenDef = { id: 'm-profile', group: 'menu', primary: 'pf-back' };

export function renderCountrySelect(sel: HTMLSelectElement, value: string): void {
  sel.innerHTML = ''; for (const [c, l] of COUNTRIES) sel.add(new Option(l, c, false, c === value));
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
}

export function mountProfile(root: HTMLElement, ctx: UiContext): ProfileHandle {
  const el = insertCard(root, PROFILE_DEF.id, HTML);
  const s = ctx.session, a = ctx.actions;
  let pfTab = 'settings', pfDirty = false;
  let profileFrom: ProfileFrom = 'step1';
  let statsFromProfile = false;   // Statistik-Ansicht aus dem Profil geöffnet: Zurück führt ins Profil statt ins Menü

  function pfBackLabel(): string { return pfTab !== 'settings' ? statsFromProfile ? 'Zurück' : 'Schließen' : pfDirty ? 'Speichern & schließen' : 'Auswählen'; }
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
      const opts = s.profiles.map(p => ({ value: p.id, label: '👤 ' + p.name })).concat([{ value: '__new', label: '+ Neu' }]);
      chips($('pf-switch'), opts, profile.id, v => {
        if (v === '__new') {
          const np = ctx.profileActions.create();
          toast(`Neues Profil „${np.name}“ angelegt.`);
        } else ctx.profileActions.switchTo(v);
        resetConfirmIdle('pf-reset'); resetConfirmIdle('pf-del');
      });
    }
    $('pf-delgrp').style.display = (canSwitch && s.profiles.length > 1 && pfTab === 'settings') ? '' : 'none';
    $('pf-back').textContent = pfBackLabel();
    if (document.activeElement !== $('pf-name')) ($('pf-name') as HTMLInputElement).value = profile.name;
    chips($('pf-color'), colorOptions(ctx, null).filter((o): o is ChipOption<ColorName> => o.value !== 'random'), profile.color, ctx.profileActions.setColor);
    chips($('pf-ball'), ballOptions(ctx), profile.ball, ctx.profileActions.setBall);
    renderCountrySelect($('pf-country') as HTMLSelectElement, profile.country);
    const st = s.stats[profile.id];
    renderHead();
    const q = st.games ? Math.round(100 * st.wins / st.games) : 0;
    const cell = (v: string | number, l: string) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`;
    $('pf-stats').innerHTML = cell(st.games, 'Spiele') + cell(st.wins, 'Siege') + cell(st.losses, 'Niederlagen') + cell(q + ' %', 'Siegquote') +
      cell(`${st.points} : ${st.pointsAgainst}`, 'Punkte') + cell(st.touches, 'Ballkontakte') + cell(st.smashes, 'Schmetterbälle') + cell(st.faults, 'Vierfach-Fehler') +
      cell(st.longestRally, 'Längster Ballwechsel') + cell(st.bestStreak, 'Beste Serie') + cell(`${st.botWins[0]}·${st.botWins[1]}·${st.botWins[2]}`, 'Bot-Siege L·M·S') +
      cell(`${st.tournamentWins}/${st.tournaments}`, 'Turniersiege') + cell(fmtTime(st.seconds), 'Spielzeit') +
      (ctx.query.features.progression ? cell(st.gold, 'Gold') : '');
    $('pf-tab-ach').style.display = ctx.query.features.achievements ? '' : 'none';
    const total = ACH.reduce((x, ac) => x + ac.tiers.length, 0), got = ACH.reduce((x, ac) => x + achTier(ac, st), 0);
    $('pf-achcount').textContent = `${got} / ${total} Stufen`;
    $('pf-ach').innerHTML = ACH.map(ac => {
      const t = achTier(ac, st), v = ac.val(st), maxed = t >= ac.tiers.length;
      const nextN = maxed ? ac.tiers[ac.tiers.length - 1][0] : ac.tiers[t][0], prevN = t > 0 ? ac.tiers[t - 1][0] : 0;
      const pct = maxed ? 100 : Math.min(100, Math.round(100 * (v - prevN) / (nextN - prevN)));
      const f = ac.fmt || ((x: number) => x);
      const title = t > 0 ? ac.tiers[t - 1][1] : ac.tiers[0][1];
      const sub = maxed ? `Maximal · ${f(v)}` : `${f(v)} / ${f(nextN)} → ${ac.tiers[t][1]}`;
      const stars = ac.tiers.map((_, k) => k < t ? '★' : '☆').join('');
      if (ac.hidden && t === 0) return `<div class="ach locked"><span class="ic">❓</span><div style="flex:1"><b>Versteckt oder unentdeckt</b><small>Finde heraus, was es auslöst</small></div></div>`;
      return `<div class="ach ${t > 0 ? '' : 'locked'}"><span class="ic">${ac.ic}</span><div style="flex:1"><b>${title} <span style="opacity:.6;font-weight:400;font-size:11px">${stars}</span></b><small>${ac.name} · ${sub}</small><div class="bar"><i style="width:${pct}%"></i></div></div></div>`;
    }).join('');
  }
  function setProfileTab(t: string): void {
    if (t === 'ach' && !ctx.query.features.achievements) t = 'stats';   // Puristen-Modus: kein Erfolge-Tab
    pfTab = t;
    $('pf-tabs').hidden = t === 'settings';   // Profil und Statistik/Erfolge sind getrennte Ansichten (#138)
    $('pf-statsgrp').style.display = t === 'settings' ? '' : 'none';
    $('pf-stats-open').textContent = ctx.query.features.achievements ? 'Statistik & Erfolge' : 'Statistik';
    // Mit Level-Kopfzeile ersetzt sie den Titel; im Puristen-Modus (keine Kopfzeile) bleibt der Tab-Titel
    $('m-title').textContent = ctx.query.features.progression ? '' : t === 'settings' ? 'Profil' : t === 'stats' ? 'Statistik' : 'Erfolge';
    document.querySelectorAll<HTMLElement>('#pf-tabs .chip').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
    document.querySelectorAll<HTMLElement>('#m-profile [data-sec]').forEach(sec => { sec.hidden = sec.dataset.sec !== t; });
    $('pf-resetgrp').style.display = t === 'settings' ? 'none' : '';
    $('pf-delgrp').style.display = (t === 'settings' && ctx.query.phase !== 'paused' && s.profiles.length > 1) ? '' : 'none';
    $('pf-back').textContent = pfBackLabel();
    resetConfirmIdle('pf-reset'); resetConfirmIdle('pf-del');
  }
  function showProfile(from: ProfileFrom, tab?: string): void {
    profileFrom = from; pfDirty = false; statsFromProfile = false; ctx.router.show('m-profile'); $('m-title').textContent = ''; renderProfile(); setProfileTab(tab || 'settings');
  }

  document.querySelectorAll<HTMLElement>('#pf-tabs .chip').forEach(b => b.addEventListener('click', () => setProfileTab(b.dataset.tab!)));
  $('pf-stats-open').addEventListener('click', () => { statsFromProfile = true; setProfileTab('stats'); });
  $('pf-back').addEventListener('click', () => {
    resetConfirmIdle('pf-reset'); resetConfirmIdle('pf-del');
    if (pfTab !== 'settings' && statsFromProfile) { statsFromProfile = false; setProfileTab('settings'); return; }
    if (pfTab === 'settings' && pfDirty) toast('Profil gespeichert.');
    $('m-title').textContent = 'Wobble Beach';   // die Kopfzeile ersetzte den Titel; auf jedem Rückweg wieder setzen
    if (profileFrom === 'step2') { ctx.router.show('m-step2'); if (s.mode === 'bot') a.applyProfileToPlayer1(); a.applyColors(false); ctx.screens.matchSetup.render(); }
    else if (profileFrom === 'tour') { ctx.router.show('m-tour'); ctx.screens.tournamentSetup.syncProfiles(); ctx.screens.tournamentSetup.render(); }
    else { ctx.router.show('m-step1'); $('m-title').textContent = 'Wobble Beach'; replay($('m-step1')); }
    ctx.profileActions.refreshButton();
  });
  $('pf-name').addEventListener('input', e => { const v = (e.target as HTMLInputElement).value.trim(); if (v) { ctx.profileActions.setName(v.slice(0, 18)); renderHead(); const on = $('pf-switch').querySelector('.chip.on'); if (on) on.textContent = '👤 ' + s.profile!.name; pfDirty = true; $('pf-back').textContent = pfBackLabel(); } });
  $('pf-rnd').addEventListener('click', () => { pfDirty = true; ctx.profileActions.setName(randomName(Math.random)); renderProfile(); });
  $('pf-country').addEventListener('change', e => ctx.profileActions.setCountry((e.target as HTMLSelectElement).value));
  setupConfirm('pf-reset', 'Wirklich zurücksetzen', () => { ctx.profileActions.resetStats(); renderProfile(); toast(ctx.query.features.achievements ? 'Statistiken und Erfolge zurückgesetzt.' : 'Statistiken zurückgesetzt.'); });
  setupConfirm('pf-del', 'Wirklich löschen', () => {
    if (s.profiles.length < 2) return;
    const gone = ctx.profileActions.deleteActive();
    renderProfile(); toast(`Profil „${gone.name}“ gelöscht.`);
  });
  return { el, def: PROFILE_DEF, render: renderProfile, show: showProfile, setTab: setProfileTab };
}
