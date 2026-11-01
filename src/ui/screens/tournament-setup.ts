import type { UiContext } from '../context';
import type { ScreenDef } from '../router';
import type { Device, Profile } from '../../storage/types';
import { resolveActiveRef, resolveAutoDevice } from '../../profile/player-slots';
import type { TourPlayer } from '../../tournament/model';
import { newPlayerStats } from '../../tournament/model';
import { buildBracket, dedupeTourColors, tourRandomColors } from '../../tournament/bracket';
import { mathRng } from '../../sim/rng';
import { COLORS, COLOR_NAMES } from '../../data/colors';
import { randomName } from '../../data/names';
import { $ } from '../dom';
import { chips } from '../components/chips';
import { ballOptions } from '../components/ball-options';
import { renderSlot } from '../components/slot';
import { insertScreen, type ScreenHandle } from './types';

const HTML = `<div id="m-tour" hidden>
    <button class="back btn" id="t-back">← Zurück</button>
    <div class="vs head fly" id="t-head"></div>
    <div class="setup fly d1">
      <div class="row"><span class="rl">Sätze</span><span class="chips" id="t-sets"></span></div>
      <div class="row"><span class="rl">Tempo</span><span class="chips" id="t-speed"></span></div>
      <div class="row"><span class="rl">Format</span><span class="chips" id="t-format"></span></div>
      <div class="row"><span class="rl">Ball</span><span class="chips sw balls" id="t-ball"></span></div>
      <div class="slots" id="t-players"></div>
    </div>
    <button class="go fly d2" id="t-start">TURNIER STARTEN</button>
  </div>`;

export const TOURNAMENT_SETUP_DEF: ScreenDef = { id: 'm-tour', group: 'menu', primary: 't-start' };

export interface TournamentSetupHandle extends ScreenHandle {
  addPlayer(): void;
  /** Syncs profile slots with the current profile data; deleted profiles are detached. */
  syncProfiles(): void;
  profilePlayer(p?: Profile): TourPlayer;
}

export const DEV_LABEL: Record<string, string> = { mouse: '🖱 Maus', wasd: '⌨ WASD', arrows: '⌨ ← ↑ →', touch: '👆 Touch' };
export function devListTour(ctx: Pick<UiContext, 'hasFine' | 'hasCoarse'>): Device[] {
  const o: Device[] = []; if (ctx.hasFine) o.push('mouse', 'wasd', 'arrows'); if (ctx.hasCoarse) o.push('touch'); return o.length ? o : ['touch'];
}

export function mountTournamentSetup(root: HTMLElement, ctx: UiContext): TournamentSetupHandle {
  const el = insertScreen(root, TOURNAMENT_SETUP_DEF.id, HTML);
  const s = ctx.session, tour = s.tour;

  function tourProfilePlayer(p?: Profile): TourPlayer {
    const q = p || s.profile!;
    return { name: q.name, color: q.color, device: resolveAutoDevice(q.device, 0, ctx.hasFine), stats: newPlayerStats(), profileId: q.id };
  }
  function syncTourProfile(): void {   // Profil-Slots mit den aktuellen Profildaten abgleichen; gelöschte Profile lösen
    for (const pl of tour.players) {
      pl.profileId = resolveActiveRef(pl.profileId, s.profile ? s.profile.id : null);
      if (!pl.profileId) continue;
      const p = s.profileById(pl.profileId);
      if (!p) { pl.profileId = null; continue; }
      pl.name = p.name; pl.color = p.color; if (!pl.device) pl.device = tourProfilePlayer(p).device;
    }
    dedupeTourColors(tour.players);
  }
  function addTourPlayer(): void {
    const n = tour.players.length, keys = COLOR_NAMES;
    const used = new Set(tour.players.map(p => p.color));
    const color = keys.find(k => !used.has(k)) || keys[Math.floor(Math.random() * keys.length)];
    const dl = devListTour(ctx), device = dl[n % dl.length];
    tour.players.push({ name: randomName(Math.random), color, device, stats: newPlayerStats(), profileId: null });
    ctx.actions.saveSettings(); renderTourSetup();
  }
  function renderTourSetup(): void {
    const n = tour.players.length;
    $('t-head').innerHTML = `Turnier<small>${n} Spieler · ${tour.format === 'double' ? 'Double' : 'Single'} Elimination</small>`;
    chips($('t-sets'), [{ value: 1, label: '1 Satz' }, { value: 3, label: 'Best of 3' }], s.setsMode, v => s.setSetsMode(v));
    chips($('t-speed'), [{ value: false, label: 'Normal · bis 15' }, { value: true, label: '⚡ Turbo · bis 10' }], s.turbo, v => s.setTurbo(v));
    chips($('t-format'), [{ value: 'single', label: 'Single Elimination' }, { value: 'double', label: 'Double Elimination' }], tour.format, v => tour.format = v);
    chips($('t-ball'), ballOptions(ctx), s.ballChoice, ctx.actions.applyBallChoice);
    const box = $('t-players'); box.innerHTML = '';
    const rnd = tourRandomColors(tour.players), devl = devListTour(ctx);
    tour.players.forEach((pl, i) => {
      const p = s.profileById(pl.profileId);
      const colors = rnd ? [{ value: pl.color, label: '🎲', title: 'Mehr Spieler als Farben – jeder bekommt pro Spiel eine Zufallsfarbe' }]
        : COLOR_NAMES.map(k => ({ value: k, label: '', color: COLORS[k][0], title: k, disabled: tour.players.some((o, j) => j !== i && o.color === k) }));
      box.appendChild(renderSlot(ctx, {
        label: 'Spieler ' + (i + 1), profile: p,
        onEdit: p === s.profile ? () => ctx.actions.showProfile('tour') : null,
        onDetach: () => { tour.players[i] = { name: randomName(Math.random), color: pl.color, device: pl.device, stats: newPlayerStats(), profileId: null }; ctx.actions.saveSettings(); renderTourSetup(); },
        name: pl.name, onName: v => { if (v) { pl.name = v; ctx.actions.saveSettings(); } }, onRnd: () => { pl.name = randomName(Math.random); ctx.actions.saveSettings(); renderTourSetup(); },
        colors, color: pl.color, onColor: v => { pl.color = v as TourPlayer['color']; },
        profiles: s.profiles.filter(q => !tour.players.some(o => o.profileId === q.id)),
        onAttach: v => { const q = s.profileById(v); if (!q) return; const pp = tourProfilePlayer(q); tour.players[i] = Object.assign(pp, { device: pl.device || pp.device }); dedupeTourColors(tour.players); },
        devOpts: devl.length > 1 ? devl.map(d => ({ value: d, label: DEV_LABEL[d] })) : undefined, device: pl.device, onDevice: v => { pl.device = v as Device; },
        onRemove: n > 2 ? () => { tour.players.splice(i, 1); dedupeTourColors(tour.players); ctx.actions.saveSettings(); renderTourSetup(); } : null
      }));
    });
    const add = document.createElement('button'); add.className = 'slot add'; add.textContent = '+ Spieler'; add.addEventListener('click', addTourPlayer); box.appendChild(add);
    ($('t-start') as HTMLButtonElement).disabled = n < 2;
    $('t-start').textContent = n < 2 ? 'MINDESTENS 2 SPIELER' : 'TURNIER STARTEN';
  }

  $('t-back').addEventListener('click', () => ctx.router.show('m-sub'));
  $('t-start').addEventListener('click', () => {
    if (tour.players.length < 2) return;
    ctx.router.hide('m-tour'); ctx.actions.applyModeDefaults(); buildBracket(tour, mathRng); ctx.actions.showTournament();
  });

  const handle: TournamentSetupHandle = {
    el, def: TOURNAMENT_SETUP_DEF, render: renderTourSetup,
    addPlayer: addTourPlayer, syncProfiles: syncTourProfile, profilePlayer: tourProfilePlayer,
  };
  ctx.screens.tournamentSetup = handle;
  return handle;
}
