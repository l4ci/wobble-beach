import type { DevicePorts, SessionQuery, SessionView, UiActions } from '../context';
import type { ScreenDef, ScreenRouter } from '../router';
import type { Profile } from '../../config/types';
import { effectiveDevice, resolveActiveRef } from '../../profile/player-slots';
import type { TourPlayer } from '../../tournament/model';
import { newPlayerStats } from '../../tournament/model';
import { dedupeTourColors, tourRandomColors, type ColorPoolOf } from '../../tournament/bracket';
import { ownedColors } from '../../profile/colors';
import { startRun } from '../../tournament/run';
import { mathRng } from '../../sim/rng';
import { COLORS, colorLabel, fallbackColor } from '../../data/colors';
import { randomName } from '../../data/names';
import { $, replay } from '../dom';
import { chips } from '../components/chips';
import { registry as marks } from '../../render/icons/mark-registry';
import { ruleLabel } from '../components/rule-icons';
import { renderSlot } from '../components/slot';
import { tourDeviceOptions } from '../tournament-devices';
import { deviceSelectionChips } from '../components/input-selection';
import { t } from '../../i18n';
import { applyI18n } from '../i18n-dom';
import { insertScreen, type ScreenHandle } from './types';

const HTML = `<div id="m-tour" hidden>
    <button class="back btn" id="t-back" data-i18n="menu.back"></button>
    <div class="setup-flow">
    <div class="vs head fly" id="t-head"></div>
    <div class="setup fly d1">
      <div class="row"><span class="rl" data-i18n="menu.setup.sets"></span><span class="chips" id="t-sets"></span></div>
      <div class="row"><span class="rl" data-i18n="menu.setup.speed"></span><span class="chips" id="t-speed"></span></div>
      <div class="row"><span class="rl" data-i18n="menu.tsetup.format"></span><span class="chips" id="t-format"></span></div>
      <div class="slots" id="t-players"></div>
    </div>
    <button class="go fly d2" id="t-start"></button>
    </div>
  </div>`;

export const TOURNAMENT_SETUP_DEF: ScreenDef = { id: 'm-tour', group: 'menu', primary: 't-start' };

export interface TournamentSetupHandle extends ScreenHandle {
  addPlayer(persist?: boolean): void;
  /** Syncs profile slots with the current profile data; deleted profiles are detached. */
  syncProfiles(): void;
  profilePlayer(p?: Profile): TourPlayer;
}

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface TournamentSetupPorts extends DevicePorts {
  router: Pick<ScreenRouter, 'show' | 'hide'>;
  actions: Pick<UiActions, 'applyModeDefaults' | 'requestTilt' | 'saveSettings' | 'showProfile' | 'showTournament'>;
  query: Pick<SessionQuery, 'inputSelection' | 'profileById' | 'tiltDenied'>;
  session: SessionView;
}

export function mountTournamentSetup(root: HTMLElement, ctx: TournamentSetupPorts): TournamentSetupHandle {
  const el = insertScreen(root, TOURNAMENT_SETUP_DEF.id, HTML);
  const s = ctx.session, tour = s.tour;

  const poolOf: ColorPoolOf = pl => ownedColors((pl.profileId ? ctx.query.profileById(pl.profileId) : null) ?? s.profile);
  function tourProfilePlayer(p?: Profile): TourPlayer {
    const q = p || s.profile!;
    return { name: q.name, color: q.color, device: effectiveDevice(ctx.query.inputSelection(q.id)[0], ctx.query.tiltDenied), stats: newPlayerStats(), profileId: q.id };
  }
  function syncTourProfile(): void {   // Profil-Slots mit den aktuellen Profildaten abgleichen; gelöschte Profile lösen
    for (const pl of tour.players) {
      pl.profileId = resolveActiveRef(pl.profileId, s.profile ? s.profile.id : null);
      if (!pl.profileId) continue;
      const p = ctx.query.profileById(pl.profileId);
      if (!p) { pl.profileId = null; continue; }
      pl.name = p.name; pl.color = p.color; if (!pl.device || pl.device === 'auto') pl.device = tourProfilePlayer(p).device;
    }
    dedupeTourColors(tour.players, poolOf);
  }
  function addTourPlayer(persist = true): void {
    const keys = ownedColors(s.profile);
    const used = new Set(tour.players.map(p => p.color));
    const color = fallbackColor([...used], keys) || keys[Math.floor(Math.random() * keys.length)];
    const device = effectiveDevice(ctx.query.inputSelection(null)[0], ctx.query.tiltDenied);
    tour.players.push({ name: randomName(Math.random), color, device, stats: newPlayerStats(), profileId: null });
    if (persist) ctx.actions.saveSettings();
    renderTourSetup();
  }
  function renderTourSetup(): void {
    const n = tour.players.length;
    $('t-head').innerHTML = `${t('menu.tsetup.title')}<small>${t('menu.tsetup.sub', { n, format: tour.format === 'double' ? 'Double' : 'Single' })}</small>`;
    chips($('t-sets'), [{ value: 1, label: t('menu.setup.oneSet') }, { value: 3, label: t('menu.setup.bo3') }, { value: 5, label: t('menu.setup.bo5') }], s.setsMode, v => s.setsMode = v);
    chips($('t-speed'), [{ value: false, label: t('menu.setup.speedNormal') }, { value: true, ...ruleLabel('menu.setup.speedTurbo') }], s.turbo, v => s.turbo = v);
    chips($('t-format'), [{ value: 'single', label: t('menu.tsetup.single') }, { value: 'double', label: t('menu.tsetup.double') }], tour.format, v => tour.format = v);
    const box = $('t-players'); box.innerHTML = '';
    const rnd = tourRandomColors(tour.players, poolOf);
    tour.players.forEach((pl, i) => {
      const p = ctx.query.profileById(pl.profileId);
      if (!pl.device || pl.device === 'auto') pl.device = effectiveDevice(ctx.query.inputSelection(pl.profileId)[0], ctx.query.tiltDenied);
      const selected = effectiveDevice(pl.device, ctx.query.tiltDenied);
      const devOpts = tourDeviceOptions(ctx, selected);
      const pickDevice = (v: typeof selected) => { pl.device = v; ctx.actions.saveSettings(); renderTourSetup(); };
      const colors = rnd ? [{ value: pl.color, label: '', icon: { id: 'mark:dice' as const, registry: marks }, title: t('menu.tsetup.colorsRandom') }]
        : poolOf(pl).map(k => ({ value: k, label: '', color: COLORS[k][0], title: colorLabel(k), disabled: tour.players.some((o, j) => j !== i && o.color === k) }));
      box.appendChild(renderSlot({
        label: t('menu.playerN', { n: i + 1 }), profile: p,
        onEdit: p === s.profile ? () => ctx.actions.showProfile('tour') : null,
        onDetach: () => { tour.players[i] = { name: randomName(Math.random), color: pl.color, device: pl.device, stats: newPlayerStats(), profileId: null }; dedupeTourColors(tour.players, poolOf); ctx.actions.saveSettings(); renderTourSetup(); },
        name: pl.name, onName: v => { if (v) { pl.name = v; ctx.actions.saveSettings(); } }, onRnd: () => { pl.name = randomName(Math.random); ctx.actions.saveSettings(); renderTourSetup(); },
        colors, color: pl.color, onColor: v => { pl.color = v; },
        profiles: s.profiles.filter(q => !tour.players.some(o => o.profileId === q.id)),
        onAttach: v => { const q = ctx.query.profileById(v); if (!q) return; const pp = tourProfilePlayer(q); tour.players[i] = pp; dedupeTourColors(tour.players, poolOf); ctx.actions.saveSettings(); renderTourSetup(); },
        devOpts, device: selected, onDevice: pickDevice,
        renderDevices: picker => deviceSelectionChips(picker, ctx, devOpts, selected, pickDevice,
          () => !el.hidden && tour.players[i] === pl),
        onRemove: n > 2 ? () => { tour.players.splice(i, 1); dedupeTourColors(tour.players, poolOf); ctx.actions.saveSettings(); renderTourSetup(); } : null
      }));
    });
    const add = document.createElement('button'); add.className = 'slot add'; add.textContent = t('menu.tsetup.addPlayer'); add.addEventListener('click', () => addTourPlayer()); box.appendChild(add);
    $<HTMLButtonElement>('t-start').disabled = n < 3;
    $('t-start').textContent = t(n < 3 ? 'menu.tsetup.minPlayers' : 'menu.tsetup.start');
  }

  $('t-back').addEventListener('click', () => { ctx.router.show('m-sub'); replay($('m-sub'), true); });
  $('t-start').addEventListener('click', () => {
    if (tour.players.length < 3) return;
    ctx.router.hide('m-tour'); ctx.actions.applyModeDefaults(); startRun(tour, mathRng); ctx.actions.showTournament();
  });

  applyI18n(el);
  const handle: TournamentSetupHandle = {
    el, def: TOURNAMENT_SETUP_DEF, render: renderTourSetup,
    addPlayer: addTourPlayer, syncProfiles: syncTourProfile, profilePlayer: tourProfilePlayer,
  };
  return handle;
}
