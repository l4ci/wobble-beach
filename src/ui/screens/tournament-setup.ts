import { screenDef } from './defs';
import type { DevicePorts, SessionQuery, SessionView, UiActions } from '../context';
import type { HomeReturn, ScreenDef, ScreenRouter } from '../router';
import type { Profile } from '../../config/types';
import { effectiveDevice, resolveActiveRef } from '../../profile/player-slots';
import type { TourFormat, TourPlayer } from '../../tournament/model';
import { newPlayerStats } from '../../tournament/model';
import { dedupeTourColors, tourRandomColors, type ColorPoolOf } from '../../tournament/bracket';
import { ownedColors } from '../../profile/colors';
import { startRun } from '../../tournament/run';
import { mathRng } from '../../sim/rng';
import { COLORS, colorLabel, fallbackColor } from '../../data/colors';
import { randomName } from '../../data/names';
import { $ } from '../dom';
import { chips, keepControlFocus } from '../components/chips';
import { registry as questIcons } from '../../render/icons/quest-registry';
import { registry as marks } from '../../render/icons/mark-registry';
import { ruleLabel, setsChoices } from '../components/rule-icons';
import { customRulePills, rulePills } from '../components/rule-pills';
import { customRuleRowsHtml, renderCustomRuleControls } from '../components/custom-rule-controls';
import { TOURNAMENT_PLAYERS_MIN } from '@wobble/shared/protocol';
import { PODIUM_MIN_WINS, PRIZE_MIN_POINTS, endsSetsEarly, podiumCanMiss, podiumCounts, type CustomRules } from '../../config/rules';
import { renderSlot } from '../components/slot';
import { localCoopDeviceOptions } from '../components/device-options';
import { deviceSelectionChips } from '../components/input-selection';
import { dropdown } from '../components/dropdown';
import { closeButton } from '../components/close-button';
import { mountModalPopup } from '../components/modal-popup';
import { t } from '../../i18n';
import { applyI18n } from '../i18n-dom';
import { insertCard, setCardTitle, type ScreenHandle } from './types';

const HTML = `<div id="m-tour" class="cv" hidden>
    <p class="hint" id="t-head"></p>
    <div class="tour-rules">
      <div class="row" id="t-rules-row"><span class="rl" data-i18n="menu.setup.rules"></span><span class="chips" id="t-rules"></span></div>
      <div class="row" id="t-sets-row"><span class="rl" id="t-sets-label" data-i18n="menu.setup.sets"></span><span id="t-sets"></span></div>
      <div class="row" id="t-speed-row"><span class="rl" data-i18n="menu.setup.speed"></span><span class="chips" id="t-speed"></span></div>
      <div class="row" id="t-format-row"><span class="rl" data-i18n="menu.tsetup.format"></span><span class="chips" id="t-format"></span></div>
    </div>
    <div class="rule-pills" id="t-pills" hidden></div>
    <div class="t-rules-more" id="t-rules-more" hidden><button type="button" class="chip" id="t-rules-edit" aria-haspopup="dialog" aria-expanded="false" aria-controls="t-rules-pop" data-i18n="menu.tsetup.changeRules"></button><p class="hint" id="t-noprize" hidden></p></div>
    <div class="label" data-i18n="menu.setup.players"></div>
    <div class="slots" id="t-players"></div>
    <p class="hint" id="t-award-hint" hidden></p>
    <div class="actions"><button class="btn primary big" id="t-start"></button></div>
    ${closeButton('t-back', 'menu.back')}
    <div class="modal-pop rules-pop" id="t-rules-pop" role="dialog" aria-modal="true" aria-labelledby="t-rules-pop-title" hidden>
      <section class="board narrow">
        <div class="ptitle"><h1 id="t-rules-pop-title" data-i18n="menu.setup.rules"></h1></div>
        <div class="board-body"><div class="sect">${customRuleRowsHtml('tcu-', '')}</div></div>
        ${closeButton('t-rules-close', 'screens.common.close')}
      </section>
    </div>
  </div>`;

export const TOURNAMENT_SETUP_DEF: ScreenDef = screenDef('m-tour');

export interface TournamentSetupHandle extends ScreenHandle {
  addPlayer(persist?: boolean): void;
  /** Syncs profile slots with the current profile data; deleted profiles are detached. */
  syncProfiles(): void;
  profilePlayer(p?: Profile): TourPlayer;
}

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface TournamentSetupPorts extends DevicePorts {
  router: Pick<ScreenRouter, 'show' | 'hide'>;
  home: Pick<HomeReturn, 'to'>;
  actions: Pick<UiActions, 'applyModeDefaults' | 'requestTilt' | 'saveSettings' | 'showProfile' | 'showTournament'>;
  query: Pick<SessionQuery, 'inputSelection' | 'profileById' | 'tiltDenied'>;
  session: SessionView;
}

/** The setup's hint that a run pays no tournament prize (#1667 D2): shown exactly when `podiumCounts` says the podium does not count. */
export function noPrizeHint(custom: Pick<CustomRules, 'on' | 'points'> & Partial<Pick<CustomRules, 'golden' | 'time'>>): string | null {
  if (podiumCounts(custom)) return null;
  return endsSetsEarly(custom) ? t('menu.tsetup.noPrizeShort') : t('menu.tsetup.noPrize', { n: PRIZE_MIN_POINTS });
}
/**
 * The setup's hint that the champion of this bracket can end without the podium award (#2670): shown for a field that can start,
 * whose rules pay a podium at all (else `noPrizeHint` speaks) and whose shortest champion path is below the award's won matches
 * (`podiumCanMiss`, the award rule itself).
 */
export function awardHint(players: number, format: TourFormat, custom: Parameters<typeof podiumCounts>[0]): string | null {
  if (players < TOURNAMENT_PLAYERS_MIN || !podiumCounts(custom) || !podiumCanMiss(players, format)) return null;
  return t('menu.tsetup.awardWins', { n: PODIUM_MIN_WINS });
}

export function mountTournamentSetup(root: HTMLElement, ctx: TournamentSetupPorts): TournamentSetupHandle {
  const el = insertCard(root, TOURNAMENT_SETUP_DEF.id, HTML);
  const s = ctx.session, tour = s.tour;

  const poolOf: ColorPoolOf = pl => ownedColors((pl.profileId ? ctx.query.profileById(pl.profileId) : null) ?? s.profile);
  function tourProfilePlayer(p?: Profile): TourPlayer {
    const q = p || s.profile!;
    return { name: q.name, color: q.color, device: effectiveDevice(ctx.query.inputSelection(q.id)[0], ctx.query.tiltDenied), stats: newPlayerStats(), profileId: q.id };
  }
  function syncTourProfile(): void {   // sync profile slots with the current profile data; deleted profiles release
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
  // The rules popup (#1667) over the whole setup.
  const pop = $('t-rules-pop');
  const rules = mountModalPopup({ pop, host: el, opener: $('t-rules-edit'), closeButton: $('t-rules-close') });
  $('t-rules-edit').addEventListener('click', () => { rules.open(); });
  const saveAndRender = (): void => { ctx.actions.saveSettings(); renderTourSetup(); };
  /** Picks and profile changes rebuild the controls; keep keyboard/pad focus on the same control. */
  function renderTourSetup(): void { keepControlFocus(el, drawTourSetup); }
  function drawTourSetup(): void {
    const n = tour.players.length;
    if (!el.hidden) setCardTitle(t('menu.tsetup.title'));
    $('t-head').textContent = t('menu.tsetup.sub', { n, format: tour.format === 'double' ? 'Double' : 'Single' });
    // Rules (#1667): the one Custom set of the solo setup; with Custom on, its pill line stands in for Sets and Tempo.
    const custom = s.custom;
    chips($('t-rules'), [{ value: false, label: t('menu.setup.standard') }, { value: true, ...ruleLabel('menu.setup.custom') }], custom.on, v => { custom.on = v; saveAndRender(); });
    $('t-sets-row').style.display = custom.on ? 'none' : ''; $('t-speed-row').style.display = custom.on ? 'none' : '';
    const pills = $('t-pills');
    pills.hidden = !custom.on;
    pills.innerHTML = custom.on ? rulePills(customRulePills(custom)) : '';
    // "Change rules" opens the popup with the shared custom-rule editor; below 15 points the setup says the run pays no prize.
    $('t-rules-more').hidden = !custom.on;
    $('t-rules-edit').textContent = t('menu.tsetup.changeRules');
    const hint = noPrizeHint(custom);
    $('t-noprize').hidden = hint === null;
    $('t-noprize').textContent = hint ?? '';
    if (custom.on) renderCustomRuleControls('tcu-', custom, false, saveAndRender);
    else rules.close(false);
    dropdown($('t-sets'), setsChoices().map(option => ({ ...option, icon: { id: 'quest:sets' as const, registry: questIcons } })), s.setsMode, v => { s.setsMode = v; saveAndRender(); }, { labelledBy: 't-sets-label' });
    chips($('t-speed'), [{ value: false, label: t('menu.setup.speedNormal') }, { value: true, ...ruleLabel('menu.setup.speedTurbo') }], s.turbo, v => { s.turbo = v; saveAndRender(); });
    chips($('t-format'), [{ value: 'single', label: t('menu.tsetup.single') }, { value: 'double', label: t('menu.tsetup.double') }], tour.format, v => { tour.format = v; saveAndRender(); });
    const box = $('t-players'); box.innerHTML = '';
    const rnd = tourRandomColors(tour.players, poolOf);
    tour.players.forEach((pl, i) => {
      const p = ctx.query.profileById(pl.profileId);
      if (!pl.device || pl.device === 'auto') pl.device = effectiveDevice(ctx.query.inputSelection(pl.profileId)[0], ctx.query.tiltDenied);
      const selected = effectiveDevice(pl.device, ctx.query.tiltDenied);
      const devOpts = localCoopDeviceOptions(ctx, selected);
      const pickDevice = (v: typeof selected) => { pl.device = v; ctx.actions.saveSettings(); renderTourSetup(); };
      const colors = rnd ? [{ value: pl.color, label: '', icon: { id: 'mark:dice' as const, registry: marks }, title: t('menu.tsetup.colorsRandom') }]
        : poolOf(pl).map(k => ({ value: k, label: '', color: COLORS[k][0], title: colorLabel(k), disabled: tour.players.some((o, j) => j !== i && o.color === k) }));
      const slot = renderSlot({
        label: t('menu.playerN', { n: i + 1 }), profile: p,
        onEdit: p === s.profile ? () => ctx.actions.showProfile('tour') : null,
        onDetach: () => { tour.players[i] = { name: randomName(Math.random), color: pl.color, device: pl.device, stats: newPlayerStats(), profileId: null }; dedupeTourColors(tour.players, poolOf); ctx.actions.saveSettings(); renderTourSetup(); },
        name: pl.name, onName: v => { if (v) { pl.name = v; ctx.actions.saveSettings(); } }, onRnd: () => { pl.name = randomName(Math.random); ctx.actions.saveSettings(); renderTourSetup(); },
        colors, color: pl.color, onColor: v => { pl.color = v; saveAndRender(); },
        profiles: s.profiles.filter(q => !tour.players.some(o => o.profileId === q.id)),
        onAttach: v => { const q = ctx.query.profileById(v); if (!q) return; const pp = tourProfilePlayer(q); tour.players[i] = pp; dedupeTourColors(tour.players, poolOf); ctx.actions.saveSettings(); renderTourSetup(); },
        devOpts, device: selected, onDevice: pickDevice,
        renderDevices: picker => {
          picker.id = 't-slot-device-' + i;
          if (devOpts.length < 3) {
            deviceSelectionChips(picker, ctx, devOpts, selected, pickDevice, () => !el.hidden && tour.players[i] === pl);
            return;
          }
          dropdown(picker, devOpts, selected, pickDevice, { ariaLabel: t('menu.playerN', { n: i + 1 }) + ': ' + t('screens.common.input') });
          picker.querySelectorAll<HTMLElement>('[role=option]').forEach((row, index) => { if (devOpts[index].tip) row.title = devOpts[index].tip; });
        },
        onRemove: n > 2 ? () => { tour.players.splice(i, 1); dedupeTourColors(tour.players, poolOf); ctx.actions.saveSettings(); renderTourSetup(); } : null
      });
      const remove = slot.querySelector<HTMLElement>('.rm');
      if (remove) {
        remove.textContent = t('screens.slot.removePlayer');
        slot.querySelector('.sh')!.appendChild(remove);
      }
      box.appendChild(slot);
    });
    const add = document.createElement('button'); add.className = 'slot add'; add.textContent = t('menu.tsetup.addPlayer'); add.addEventListener('click', () => addTourPlayer()); box.appendChild(add);
    const award = awardHint(n, tour.format, custom);
    $('t-award-hint').hidden = award === null;
    $('t-award-hint').textContent = award ?? '';
    $<HTMLButtonElement>('t-start').disabled = n < TOURNAMENT_PLAYERS_MIN;
    $('t-start').textContent = t(n < TOURNAMENT_PLAYERS_MIN ? 'menu.tsetup.minPlayers' : 'menu.tsetup.start');
  }

  $('t-back').addEventListener('click', () => ctx.home.to('m-sub'));
  $('t-start').addEventListener('click', () => {
    if (tour.players.length < TOURNAMENT_PLAYERS_MIN) return;
    ctx.router.hide('m-tour'); ctx.actions.applyModeDefaults(); startRun(tour, mathRng, s.custom); ctx.actions.showTournament();
  });

  applyI18n(el);
  const handle: TournamentSetupHandle = {
    el, def: TOURNAMENT_SETUP_DEF, render: renderTourSetup,
    addPlayer: addTourPlayer, syncProfiles: syncTourProfile, profilePlayer: tourProfilePlayer,
  };
  return handle;
}
