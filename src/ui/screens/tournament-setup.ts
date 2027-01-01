import '../../styles/screens/tournament-setup.css';
import { TOURNAMENT_SETUP_DEF } from './defs';
import { tournamentPlayers } from './tournament-setup-model';
import type { DevicePorts, SessionQuery, SessionView, UiActions } from '../context';
import type { HomeReturn, ScreenRouter } from '../router';
import type { Device, Profile } from '../../config/types';
import { effectiveDevice } from '../../profile/player-slots';
import type { TourFormat, TourPlayer } from '../../tournament/model';
import { newPlayerStats } from '../../tournament/model';
import { dedupeTourColors, tourRandomColors } from '../../tournament/bracket';
import { ownedColors } from '../../profile/colors';
import { startRun } from '../../tournament/run';
import { mathRng } from '../../sim/rng';
import { COLORS, colorLabel, fallbackColor } from '../../data/colors';
import { randomName } from '../../data/names';
import { $, esc } from '../dom';
import { keepControlFocus } from '../components/chips';
import { registry as marks } from '../../render/icons/mark-registry';
import { setsChoices } from '../components/rule-icons';
import { customRulePills, rulePills } from '../components/rule-pills';
import { rulesLine } from '../components/rules-line';
import { customRuleRowsHtml, renderCustomRuleControls, resetButtonHtml, ruleStrip, showCustomRules } from '../components/custom-rule-controls';
import { rulesChoices, speedChoices } from '../components/rule-controls';
import { cardRow, settingCard } from '../components/setting-card';
import { TOURNAMENT_PLAYERS_MIN } from '@wobble/shared/protocol';
import { PODIUM_MIN_WINS, PRIZE_MIN_POINTS, endsSetsEarly, podiumCanMiss, podiumCounts, type CustomRules } from '../../config/rules';
import { renderSlot } from '../components/slot';
import { mountPlayerTiles } from '../components/player-tiles';
import { foldHtml } from '../components/fold';
import { mountSummaryFold } from '../components/summary-fold';
import { deviceIcon } from '../components/device-icons';
import { icon } from '../components/icon';
import { DEV_LABEL } from '../labels';
import { defaultSkinRef } from '../../config/skin';
import { visibleFeatures } from '../../profile/features';
import { localCoopDeviceOptions } from '../components/device-options';
import { deviceSelectionChips } from '../components/input-selection';
import { dropdown } from '../components/dropdown';
import { closeButton } from '../components/close-button';
import { mountModalPopup } from '../components/modal-popup';
import { t } from '../../i18n';
import { applyI18n } from '../i18n-dom';
import { insertCard, setCardTitle, type ScreenHandle } from './types';

const RULE_ROWS = [['rules', 'menu.setup.rules'], ['sets', 'menu.setup.sets'], ['speed', 'menu.setup.speed'], ['format', 'menu.tsetup.format']] as const;

const HTML = `<div id="m-tour" class="cv menu-style" hidden>
    <p class="hint" id="t-head"></p>
    <div class="ptiles" id="t-players"></div>
    ${foldHtml('t-fold', 'menu.setup.rules', 'menu.setup.rules',
      `<div class="rule-set">${settingCard(...RULE_ROWS.map(([key, text]) => cardRow({ id: `t-${key}-row`, text, nameId: `t-${key}-label`, layout: 'wraps', control: `<span id="t-${key}"></span>` })))}</div>
      <div class="rule-pills" id="t-pills" hidden></div>
      <div class="t-rules-more" id="t-rules-more" hidden><button type="button" class="chip" id="t-rules-edit" aria-haspopup="dialog" aria-expanded="false" aria-controls="t-rules-pop" data-i18n="menu.tsetup.changeRules"></button></div>`)}
    <p class="hint" id="t-noprize" hidden></p>
    <p class="hint" id="t-award-hint" hidden></p>
    <div class="actions"><button class="btn primary" id="t-start"></button></div>
    ${closeButton('t-back', 'menu.back')}
    <div class="modal-pop rules-pop" id="t-rules-pop" role="dialog" aria-modal="true" aria-labelledby="t-rules-pop-title" hidden>
      <section class="board narrow">
        <div class="ptitle"><h1 id="t-rules-pop-title" data-i18n="menu.setup.rules"></h1></div>
        <div class="board-body"><div class="sect">${customRuleRowsHtml('tcu-')}</div></div>
        <div class="actions board-foot">${resetButtonHtml('tcu-')}</div>
        ${closeButton('t-rules-close', 'screens.common.close')}
      </section>
    </div>
    <div class="modal-pop player-pop" id="t-player-pop" role="dialog" aria-modal="true" aria-labelledby="t-player-title" hidden>
      <section class="board narrow">
        <div class="ptitle"><h1 id="t-player-title"></h1></div>
        <div class="board-body" id="t-player-body"></div>
        <div class="actions board-foot" id="t-player-foot"></div>
        ${closeButton('t-player-close', 'screens.common.close')}
      </section>
    </div>
  </div>`;

export { TOURNAMENT_SETUP_DEF } from './defs';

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

  const { poolOf, profilePlayer: tourProfilePlayer, syncProfiles: syncTourProfile } = tournamentPlayers(ctx);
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
  // The rules stand folded behind one line that names them (#3257); the screen opens closed again after it was left.
  const rulesFold = mountSummaryFold('t-fold', 'menu.setup.rules');
  // A tap on a tile opens the card of that player, by its place in the list.
  let picked = 0;
  const editor = mountModalPopup({ pop: $('t-player-pop'), host: el, opener: $('t-players'), closeButton: $('t-player-close'), heir: () => tiles.at(picked) });
  const tiles = mountPlayerTiles($('t-players'), {
    pick: (i, tile) => { picked = i; drawEditor(); editor.open(tile); },
    // The focus stays on the dashed tile, so that the next press adds the next player.
    add: () => { const held = document.activeElement?.id === 't-add'; addTourPlayer(); if (held) $('t-add').focus(); },
  });
  /** Picks and profile changes rebuild the controls; keep keyboard/pad focus on the same control. */
  function renderTourSetup(): void { keepControlFocus(el, drawTourSetup); }
  function drawTourSetup(): void {
    const n = tour.players.length;
    if (!el.hidden) setCardTitle(t('menu.tsetup.title'));
    $('t-head').textContent = t('menu.tsetup.sub', { n, format: tour.format === 'double' ? 'Double' : 'Single' });
    rulesFold.render(`${rulesLine({ turbo: s.turbo, setsMode: s.setsMode, custom: s.custom })} · ${t(tour.format === 'double' ? 'menu.tsetup.double' : 'menu.tsetup.single')}`);
    // Rules (#1667): the one Custom set of the solo setup; with Custom on, its pill line stands in for Sets and Tempo.
    const custom = s.custom;
    const pick = <const T>(key: string, options: readonly { value: T; label: string }[], value: T, set: (v: T) => void): void => { ruleStrip($('t-' + key), options, value, v => { set(v); saveAndRender(); }, `t-${key}-label`); };
    pick('rules', rulesChoices(), custom.on, v => { custom.on = v; });
    pick('sets', setsChoices(), s.setsMode, v => { s.setsMode = v; });
    pick('speed', speedChoices(), s.turbo, v => { s.turbo = v; });
    pick('format', [{ value: 'single', label: t('menu.tsetup.single') }, { value: 'double', label: t('menu.tsetup.double') }], tour.format, v => { tour.format = v; });
    $('t-sets-row').hidden = $('t-speed-row').hidden = custom.on;
    const pills = $('t-pills');
    pills.hidden = !custom.on;
    pills.innerHTML = custom.on ? rulePills(customRulePills(custom)) : '';
    // "Change rules" opens the popup with the shared custom-rule editor; below 15 points the setup says the run pays no prize.
    $('t-rules-more').hidden = !custom.on;
    $('t-rules-edit').textContent = t('menu.tsetup.changeRules');
    const hint = noPrizeHint(custom);
    $('t-noprize').hidden = hint === null;
    $('t-noprize').textContent = hint ?? '';
    showCustomRules('tcu-', custom.on);
    if (custom.on) renderCustomRuleControls('tcu-', custom, false, saveAndRender);
    else rules.close(false);
    drawPlayers();
    const award = awardHint(n, tour.format, custom);
    $('t-award-hint').hidden = award === null;
    $('t-award-hint').textContent = award ?? '';
    $<HTMLButtonElement>('t-start').disabled = n < TOURNAMENT_PLAYERS_MIN;
    $('t-start').textContent = t(n < TOURNAMENT_PLAYERS_MIN ? 'menu.tsetup.minPlayers' : 'menu.tsetup.start');
  }

  /** Device and colours of every player settle on the draw, as the start takes them. */
  function settle(pl: TourPlayer): Device {
    if (!pl.device || pl.device === 'auto') pl.device = effectiveDevice(ctx.query.inputSelection(pl.profileId)[0], ctx.query.tiltDenied);
    return effectiveDevice(pl.device, ctx.query.tiltDenied);
  }
  function drawPlayers(): void {
    const skinsOn = visibleFeatures(s).skins;
    tiles.draw(tour.players.map((pl, i) => {
      const device = settle(pl), mark = deviceIcon(device), p = ctx.query.profileById(pl.profileId);
      const own = !!p && p.id === s.profile?.id;
      const note = own ? esc(t('menu.you')) : `${mark ? `<span class="inline-icon">${icon(mark.id, mark.registry)}</span>` : ''}${esc(DEV_LABEL[device])}`;
      return {
        name: pl.name,
        note,
        figure: { skin: (skinsOn && p?.skin) || defaultSkinRef(), fill: COLORS[pl.color][0], face: 'neutral' as const, side: 0 as const, colorEffects: skinsOn },
        label: `${t('menu.playerN', { n: i + 1 })}: ${pl.name}, ${t('screens.slot.edit')}`,
      };
    }), t('menu.tsetup.addPlayer'));
    if (!$('t-player-pop').hidden) drawEditor();
  }
  /** The card of the picked player: profile or name, colour, input device and Remove. */
  function drawEditor(): void {
    const i = picked, pl = tour.players[i], n = tour.players.length;
    if (!pl) { editor.close(false); return; }
    const p = ctx.query.profileById(pl.profileId);
    const selected = settle(pl);
    const devOpts = localCoopDeviceOptions(ctx, selected);
    const pickDevice = (v: typeof selected) => { pl.device = v; saveAndRender(); };
    const rnd = tourRandomColors(tour.players, poolOf);
    const colors = rnd ? [{ value: pl.color, label: '', icon: { id: 'mark:dice' as const, registry: marks }, title: t('menu.tsetup.colorsRandom') }]
      : poolOf(pl).map(k => ({ value: k, label: '', color: COLORS[k][0], title: colorLabel(k), disabled: tour.players.some((o, j) => j !== i && o.color === k) }));
    const slot = renderSlot({
      label: t('menu.playerN', { n: i + 1 }), profile: p,
      onEdit: p === s.profile ? () => { editor.close(false); ctx.actions.showProfile('tour'); } : null,
      onDetach: () => { tour.players[i] = { name: randomName(Math.random), color: pl.color, device: pl.device, stats: newPlayerStats(), profileId: null }; dedupeTourColors(tour.players, poolOf); saveAndRender(); },
      name: pl.name, onName: v => { if (v) { pl.name = v; tiles.rename(i, v); ctx.actions.saveSettings(); } }, onRnd: () => { pl.name = randomName(Math.random); saveAndRender(); },
      colors, color: pl.color, onColor: v => { pl.color = v; saveAndRender(); },
      profiles: s.profiles.filter(q => !tour.players.some(o => o.profileId === q.id)),
      onAttach: v => { const q = ctx.query.profileById(v); if (!q) return; tour.players[i] = tourProfilePlayer(q); dedupeTourColors(tour.players, poolOf); saveAndRender(); },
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
      onRemove: n > 2 ? () => { editor.close(false); tour.players.splice(i, 1); dedupeTourColors(tour.players, poolOf); saveAndRender(); tiles.at(i).focus(); } : null,
    });
    const remove = slot.querySelector<HTMLElement>('.rm');
    const foot = $('t-player-foot');
    foot.replaceChildren(); foot.hidden = !remove;
    if (remove) { remove.textContent = t('screens.slot.removePlayer'); foot.appendChild(remove); }
    $('t-player-title').textContent = t('menu.playerN', { n: i + 1 });
    $('t-player-body').replaceChildren(slot);
  }

  $('t-back').addEventListener('click', () => { rulesFold.reset(); ctx.home.to('m-sub'); });
  $('t-start').addEventListener('click', () => {
    if (tour.players.length < TOURNAMENT_PLAYERS_MIN) return;
    rulesFold.reset(); ctx.router.hide('m-tour'); ctx.actions.applyModeDefaults(); startRun(tour, mathRng, s.custom); ctx.actions.showTournament();
  });

  applyI18n(el);
  const handle: TournamentSetupHandle = {
    el, def: TOURNAMENT_SETUP_DEF, render: renderTourSetup,
    addPlayer: addTourPlayer, syncProfiles: syncTourProfile, profilePlayer: tourProfilePlayer,
  };
  return handle;
}
