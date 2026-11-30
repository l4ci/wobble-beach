import type { DevicePorts, SessionQuery, SessionView, UiActions } from '../context';
import type { HomeReturn, ScreenDef, ScreenRouter } from '../router';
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
import { $ } from '../dom';
import { chips } from '../components/chips';
import { registry as questIcons } from '../../render/icons/quest-registry';
import { registry as marks } from '../../render/icons/mark-registry';
import { ruleLabel } from '../components/rule-icons';
import { customRulePills, rulePills } from '../components/rule-pills';
import { customRuleRowsHtml, renderCustomRuleControls } from '../components/custom-rule-controls';
import { PRIZE_MIN_POINTS, podiumCounts, type CustomRules } from '../../config/rules';
import { renderSlot } from '../components/slot';
import { tourDeviceOptions } from '../tournament-devices';
import { deviceSelectionChips } from '../components/input-selection';
import { dropdown } from '../components/dropdown';
import { closeButton } from '../components/close-button';
import { t } from '../../i18n';
import { applyI18n } from '../i18n-dom';
import { insertCard, type ScreenHandle } from './types';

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
    <div class="actions"><button class="btn primary big" id="t-start"></button></div>
    ${closeButton('t-back', 'menu.back')}
    <div class="rules-pop" id="t-rules-pop" role="dialog" aria-modal="true" aria-labelledby="t-rules-pop-title" hidden>
      <section class="board narrow">
        <div class="ptitle"><h1 id="t-rules-pop-title" data-i18n="menu.setup.rules"></h1></div>
        <div class="board-body"><div class="sect">${customRuleRowsHtml('tcu-', '')}</div></div>
        ${closeButton('t-rules-close', 'screens.common.close')}
      </section>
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
  home: Pick<HomeReturn, 'to'>;
  actions: Pick<UiActions, 'applyModeDefaults' | 'requestTilt' | 'saveSettings' | 'showProfile' | 'showTournament'>;
  query: Pick<SessionQuery, 'inputSelection' | 'profileById' | 'tiltDenied'>;
  session: SessionView;
}

/** The setup's hint that a run pays no tournament prize (#1667 D2): shown exactly when `podiumCounts` says the podium does not count. */
export function noPrizeHint(custom: Pick<CustomRules, 'on' | 'points'>): string | null {
  return podiumCounts(custom) ? null : t('menu.tsetup.noPrize', { n: PRIZE_MIN_POINTS });
}

export function mountTournamentSetup(root: HTMLElement, ctx: TournamentSetupPorts): TournamentSetupHandle {
  const el = insertCard(root, TOURNAMENT_SETUP_DEF.id, HTML);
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
  let renderVersion = 0;
  function renderTourSetup(): void {
    renderVersion++;
    const n = tour.players.length;
    if (!el.hidden) $('m-title').textContent = t('menu.tsetup.title');
    $('t-head').textContent = t('menu.tsetup.sub', { n, format: tour.format === 'double' ? 'Double' : 'Single' });
    // Rules (#1667): the one Custom set of the solo setup; with Custom on, its pill line stands in for Sets and Tempo.
    const custom = s.custom;
    chips($('t-rules'), [{ value: false, label: t('menu.setup.standard') }, { value: true, ...ruleLabel('menu.setup.custom') }], custom.on, v => custom.on = v);
    $('t-sets-row').style.display = custom.on ? 'none' : ''; $('t-speed-row').style.display = custom.on ? 'none' : '';
    const pills = $('t-pills');
    pills.hidden = !custom.on;
    pills.innerHTML = custom.on ? rulePills(customRulePills(custom)) : '';
    // "Change rules" opens the popup with the seven controls of the solo setup; below 15 points the setup says the run pays no prize.
    $('t-rules-more').hidden = !custom.on;
    $('t-rules-edit').textContent = t('menu.tsetup.changeRules');
    const hint = noPrizeHint(custom);
    $('t-noprize').hidden = hint === null;
    $('t-noprize').textContent = hint ?? '';
    if (custom.on) {
      const spot = focusSpot();
      renderCustomRuleControls('tcu-', custom, false);
      if (spot) document.getElementById(spot.host)?.querySelectorAll<HTMLElement>('button')[spot.index]?.focus();
    } else closeRules(false);
    dropdown($('t-sets'), ([{ value: 1, label: t('menu.setup.oneSet') }, { value: 3, label: t('menu.setup.bo3') }, { value: 5, label: t('menu.setup.bo5') }] as const).map(option => ({ ...option, icon: { id: 'quest:sets' as const, registry: questIcons } })), s.setsMode, v => s.setsMode = v, { labelledBy: 't-sets-label' });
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
      const slot = renderSlot({
        label: t('menu.playerN', { n: i + 1 }), profile: p,
        onEdit: p === s.profile ? () => ctx.actions.showProfile('tour') : null,
        onDetach: () => { tour.players[i] = { name: randomName(Math.random), color: pl.color, device: pl.device, stats: newPlayerStats(), profileId: null }; dedupeTourColors(tour.players, poolOf); ctx.actions.saveSettings(); renderTourSetup(); },
        name: pl.name, onName: v => { if (v) { pl.name = v; ctx.actions.saveSettings(); } }, onRnd: () => { pl.name = randomName(Math.random); ctx.actions.saveSettings(); renderTourSetup(); },
        colors, color: pl.color, onColor: v => { pl.color = v; },
        profiles: s.profiles.filter(q => !tour.players.some(o => o.profileId === q.id)),
        onAttach: v => { const q = ctx.query.profileById(v); if (!q) return; const pp = tourProfilePlayer(q); tour.players[i] = pp; dedupeTourColors(tour.players, poolOf); ctx.actions.saveSettings(); renderTourSetup(); },
        devOpts, device: selected, onDevice: pickDevice,
        renderDevices: picker => {
          picker.id = 't-slot-device-' + i;
          if (devOpts.length < 3) {
            deviceSelectionChips(picker, ctx, devOpts, selected, pickDevice, () => !el.hidden && tour.players[i] === pl);
            return;
          }
          dropdown(picker, devOpts, selected, value => {
            if (value !== 'tilt') { pickDevice(value); return; }
            // Request inside the gesture, then restore the committed value while permission is pending.
            try {
              const request = ctx.actions.requestTilt();
              renderTourSetup();
              const version = renderVersion;
              void Promise.resolve(request).then(ok => {
                if (ok && !el.hidden && renderVersion === version && tour.players[i] === pl) pickDevice(value);
              }).catch(() => {});
            } catch { renderTourSetup(); }
          }, { ariaLabel: t('menu.playerN', { n: i + 1 }) + ': ' + t('screens.common.input'), afterPick: false });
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
    $<HTMLButtonElement>('t-start').disabled = n < 3;
    $('t-start').textContent = t(n < 3 ? 'menu.tsetup.minPlayers' : 'menu.tsetup.start');
  }

  // The rules popup (#1667): everything else on the setup is inert while it is open, Tab wraps inside it, Escape and the X
  // close it and the focus goes back to "Change rules". Its own element owns the trap, never the document.
  const pop = $('t-rules-pop'), edit = $('t-rules-edit');
  const background = () => [...el.children].filter(child => child !== pop) as HTMLElement[];
  let rulesOpen = false;
  /** The focused rule control, so a redraw after a pick keeps the keyboard on it. */
  function focusSpot(): { host: string; index: number } | null {
    const active = document.activeElement;
    if (!(active instanceof HTMLButtonElement) || !pop.contains(active)) return null;
    const host = active.closest<HTMLElement>('.ddhost, .chips');
    return host?.id ? { host: host.id, index: [...host.querySelectorAll('button')].indexOf(active) } : null;
  }
  function openRules(): void {
    if (rulesOpen) return;
    rulesOpen = true;
    for (const child of background()) child.inert = true;
    pop.hidden = false; edit.setAttribute('aria-expanded', 'true');
    $('t-rules-close').focus();
  }
  /** `restoreFocus` is false when the setup is left or Custom goes off: nothing there should take the focus. */
  function closeRules(restoreFocus = true): void {
    if (!rulesOpen) return;
    rulesOpen = false; pop.hidden = true; for (const child of background()) child.inert = false;
    edit.setAttribute('aria-expanded', 'false'); if (restoreFocus) edit.focus();
  }
  edit.addEventListener('click', openRules);
  $('t-rules-close').addEventListener('click', () => closeRules());
  pop.addEventListener('click', e => { if (e.target === pop) closeRules(); });
  // Back (Escape, gamepad B) reaches an open dialog as this event (ui/menu-nav.ts).
  pop.addEventListener('dialog-close', () => closeRules());
  pop.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeRules(); return; }
    if (e.key !== 'Tab') return;
    const items = [...pop.querySelectorAll<HTMLButtonElement>('button')].filter(b => !b.disabled && b.offsetParent !== null && !b.closest('[role=listbox]'));
    const first = items[0], last = items[items.length - 1], active = document.activeElement;
    if (!first) return;
    if (e.shiftKey && (active === first || !pop.contains(active))) { e.preventDefault(); e.stopPropagation(); last.focus(); }
    else if (!e.shiftKey && (active === last || !pop.contains(active))) { e.preventDefault(); e.stopPropagation(); first.focus(); }
  });
  const leaving = typeof MutationObserver === 'undefined' ? null : new MutationObserver(() => { if (el.hidden) closeRules(false); });
  leaving?.observe(el, { attributes: true, attributeFilter: ['hidden'] });

  $('t-back').addEventListener('click', () => ctx.home.to('m-sub'));
  $('t-start').addEventListener('click', () => {
    if (tour.players.length < 3) return;
    ctx.router.hide('m-tour'); ctx.actions.applyModeDefaults(); startRun(tour, mathRng, s.custom); ctx.actions.showTournament();
  });

  applyI18n(el);
  const handle: TournamentSetupHandle = {
    el, def: TOURNAMENT_SETUP_DEF, render: renderTourSetup,
    addPlayer: addTourPlayer, syncProfiles: syncTourProfile, profilePlayer: tourProfilePlayer,
  };
  return handle;
}
