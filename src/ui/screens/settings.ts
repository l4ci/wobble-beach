import { effectiveInputs } from '../../profile/input-selection';
import { deviceSelectionChips, inputSelectionChips } from '../components/input-selection';
import { deviceOptions } from '../components/device-options';
import { canAssignInput } from '../../profile/player-slots';
import { mountTiltSensitivity } from '../components/tilt-sensitivity';
import type { DevicePorts, ProfileActions, SessionQuery, SessionView, UiActions, UiContext } from '../context';
import type { SettingsReturnTarget } from '../settings-return';
import type { ScreenDef, ScreenRouter } from '../router';
import { gameSounds } from '../../audio/game-sounds';
import type { FxFlags, PointSoundStyle, TouchJump } from '../../config/types';
import { audio } from '../../audio/context';
import { $ } from '../dom';
import { mountHelpTip } from '../components/help-tip';
import { menuHeader } from '../components/menu-header';
import { chips } from '../components/chips';
import { insertCard, type ScreenHandle } from './types';
import { applyI18n } from '../i18n-dom';
import { LANGS, getLang, langName, t } from '../../i18n';
import type { TextKey } from '../../i18n';

const HTML = `<div id="m-settings" class="cv" hidden>
      ${menuHeader({ backId: 'm-settings-back', titleId: 'm-settings-title', title: 'screens.title.settings' })}
      <div class="tabs" id="set-tabs"><button class="chip on" id="set-tab-general" data-tab="general" data-i18n="screens.settings.tabGeneral"></button><button class="chip" id="set-tab-about" data-tab="about" data-i18n="screens.settings.tabAbout"></button></div>
      <div id="set-general">
      <div class="sect" id="s-input">
        <div class="label" data-i18n="screens.common.input"></div>
        <div class="row" id="r-settings-device"><span class="rl" data-i18n="screens.settings.device"></span><span class="chips" id="c-devs"></span></div>
        <div id="settings-player-inputs" hidden>
          <div class="row"><span class="rl" id="l-settings-dev1"></span><span class="chips" id="c-settings-dev1" role="group" aria-labelledby="l-settings-dev1"></span></div>
          <div class="row"><span class="rl" id="l-settings-dev2"></span><span class="chips" id="c-settings-dev2" role="group" aria-labelledby="l-settings-dev2"></span></div>
        </div>
        <div class="row" id="r-tj"><span class="rl" data-i18n="screens.settings.touchJump"></span><span class="chips" id="c-tj"></span></div>
        <div id="settings-tilt"></div>
        <div id="settings-tilt-calibration" hidden>
          <div class="row"><button id="settings-tilt-calibrate" type="button" class="btn" aria-describedby="settings-tilt-help" data-i18n="screens.settings.tiltRecalibrate"></button></div>
          <div id="settings-tilt-help" data-i18n="screens.settings.tiltCalibrationHelp"></div>
          <div id="settings-tilt-permission" hidden data-i18n="screens.settings.tiltPermission"></div>
          <div id="settings-tilt-status" role="status"></div>
        </div>
      </div>
      <div class="sect">
        <div class="label" data-i18n="screens.settings.display"></div>
        <div class="row"><span class="rl" data-i18n="screens.settings.language"></span><span class="chips" id="c-lang"></span></div>
        <div class="row"><span class="rl" data-i18n="screens.settings.extras"></span><span class="chips" id="c-fx"></span></div>
        <div class="row tipped"><span class="rl" data-i18n="screens.settings.purist"></span><span id="h-purist"></span><span class="chips" id="c-purist"></span></div>
      </div>
      <div class="sect">
        <div class="label" data-i18n="screens.settings.sound"></div>
        <div class="row"><span class="rl" data-i18n="screens.settings.sound"></span><span class="chips" id="c-sound"></span></div>
        <div class="row"><span class="rl" data-i18n="screens.settings.pointSound"></span><span class="chips" id="c-point-sound"></span></div>
        <div class="row" id="r-vib"><span class="rl" data-i18n="screens.settings.haptics"></span><span class="chips" id="c-vib"></span></div>
        <div class="row" id="r-tf"><span class="rl" data-i18n="screens.settings.touchFixed"></span><span class="chips" id="c-tf"></span></div>
        <div class="row" id="r-ta"><span class="rl" data-i18n="screens.settings.touchAutoHide"></span><span class="chips" id="c-ta"></span></div>
      </div>
      </div>
      <div class="credits" id="set-about" hidden>
        <p class="big">Wobble Beach</p>
        <p data-i18n="screens.credits.tagline"></p>
        <h3 data-i18n="screens.credits.tributeTitle"></h3>
        <p data-i18n-html="screens.credits.tribute"></p>
        <h3 data-i18n="screens.credits.devTitle"></h3>
        <p data-i18n-html="screens.credits.dev"></p>
      </div>
    </div>`;

export const SETTINGS_DEF: ScreenDef = { id: 'm-settings', group: 'menu', primary: 'm-settings-back' };

export type SettingsTab = 'general' | 'about';

export interface SettingsHandle extends ScreenHandle {
  show(from: SettingsReturnTarget): void;
  setTab(tab: SettingsTab): void;
  tab(): SettingsTab;
  onTabChange?: (tab: SettingsTab) => void;
  target(): SettingsReturnTarget | null;
  retarget(from: SettingsReturnTarget): void;
  clear(): void;
}

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface SettingsPorts extends DevicePorts {
  router: Pick<ScreenRouter, 'show'>;
  actions: Pick<UiActions, 'recalibrateTilt' | 'requestTilt' | 'returnFromSettings' | 'saveSettings' | 'secret' | 'setLanguage' | 'setPurist'>;
  profileActions: Pick<ProfileActions, 'setInputs'>;
  query: Pick<SessionQuery, 'inputSelection' | 'matchOverview' | 'profileAt' | 'tiltDenied' | 'tiltReady' | 'twoHumans'>;
  session: SessionView;
}

export function mountSettings(root: HTMLElement, ctx: SettingsPorts): SettingsHandle {
  const el = insertCard(root, SETTINGS_DEF.id, HTML);
  const s = ctx.session, a = ctx.actions;
  let settingsFrom: SettingsReturnTarget | null = null;
  let focusOrigin: HTMLElement | null = null;
  let tab: SettingsTab = 'general';
  const sensitivity = mountTiltSensitivity($('settings-tilt'), ctx);
  const calibrate = $('settings-tilt-calibrate') as HTMLButtonElement;
  calibrate.addEventListener('click', () => {
    if (!ctx.hasTilt || !ctx.query.tiltReady) return;
    a.recalibrateTilt();
    $('settings-tilt-status').textContent = t('screens.settings.tiltCalibrated');
  });
  mountHelpTip($('h-purist'), { label: 'screens.settings.puristQuestion', text: 'screens.settings.puristHelp' });

  function renderSettings(): void {
    // Eigenbezeichnungen, nie übersetzt; gewählt ist die wirksame Sprache
    chips($('c-lang'), LANGS.map(l => ({ value: l, label: langName(l) })), getLang(), l => a.setLanguage(l));
    // During a paused two-human match, edit the active slots rather than the global profile.
    const participants = settingsFrom?.kind === 'pause' && ctx.query.twoHumans();
    $('s-input').style.display = '';
    $('r-settings-device').hidden = participants;
    $('settings-player-inputs').hidden = !participants;
    const inputs = participants ? s.devs : effectiveInputs(ctx.query.inputSelection(), ctx, ctx.query.tiltDenied);
    const tiltSelected = inputs.includes('tilt');
    sensitivity.render(tiltSelected);
    $('settings-tilt-calibration').hidden = !ctx.hasTilt || !tiltSelected;
    calibrate.disabled = !ctx.query.tiltReady;
    $('settings-tilt-permission').hidden = ctx.query.tiltReady;
    $('settings-tilt-status').textContent = '';
    if (participants) {
      const target = settingsFrom, mode = s.mode, match = s.tour.cur;
      const env = () => ({ ...ctx, gamepads: ctx.deviceEnv().gamepads, localCoop: mode === '2p' });
      for (const side of [0, 1] as const) {
        const profile = ctx.query.profileAt(side);
        $('l-settings-dev' + (side + 1)).textContent = ctx.query.matchOverview.participants[side].name;
        const options = deviceOptions(ctx, side).map(o => ({ ...o, disabled: o.disabled || !canAssignInput(o.value, s.devs[1 - side], env()) }));
        deviceSelectionChips($('c-settings-dev' + (side + 1)), ctx, options, s.devs[side], v => {
          if (v === 'auto' || !canAssignInput(v, s.devs[1 - side], env())) return;
          s.devs[side] = v;
          if (mode === 'tournament' && match) (side === 0 ? match.a : match.b).device = v;
          a.saveSettings(); renderSettings();
        }, () => !el.hidden && settingsFrom === target && s.mode === mode && ctx.query.profileAt(side) === profile
          && (mode !== 'tournament' || s.tour.cur === match));
      }
    } else {
      const profile = s.profile;
      inputSelectionChips($('c-devs'), ctx, ctx.query.inputSelection(), v => { ctx.profileActions.setInputs(v); renderSettings(); }, () => s.profile === profile && !el.hidden);
    }
    chips($('c-purist'), [{ value: false, label: t('screens.common.off') }, { value: true, label: t('screens.settings.purist.on') }], s.purist, v => a.setPurist(v));
    chips($('c-sound'), [{ value: false, label: t('screens.settings.sound.on') }, { value: true, label: t('screens.settings.sound.off') }], audio.muted, v => audio.muted = v);
    chips<PointSoundStyle>($('c-point-sound'), [
      { value: 'whistle', label: t('screens.settings.pointSound.whistle') },
      { value: 'bell', label: t('screens.settings.pointSound.bell') },
      { value: 'bubup', label: t('screens.settings.pointSound.bubup') },
    ], s.pointSound, v => { s.pointSound = v; a.saveSettings(); gameSounds.pointSound(v); });   // Tippen spielt die Vorschau einmal
    $('r-vib').style.display = (navigator as Partial<Navigator>).vibrate ? '' : 'none';   // nur wo der Browser Vibration kann
    chips($('c-vib'), [{ value: true, label: t('screens.settings.vib.on') }, { value: false, label: t('screens.common.off') }], s.vibration, v => s.vibration = v);
    $('r-tj').style.display = ctx.hasCoarse && inputs.includes('touch') ? '' : 'none';   // nur auf Geräten mit Touch und nur bei gewähltem Touch
    chips<TouchJump>($('c-tj'), [{ value: 'button', label: t('screens.settings.jump.button') }, { value: 'stick', label: t('screens.settings.jump.stick') }], s.touchJump, v => { s.touchJump = v; a.saveSettings(); });
    for (const row of ['r-tf', 'r-ta']) $(row).style.display = ctx.hasCoarse ? '' : 'none';   // wie r-tj: nur auf Geräten mit Touch
    chips<boolean>($('c-tf'), [{ value: true, label: t('screens.settings.touch.on') }, { value: false, label: t('screens.common.off') }], s.touchFixed, v => { s.touchFixed = v; a.saveSettings(); });
    chips<boolean>($('c-ta'), [{ value: false, label: t('screens.common.off') }, { value: true, label: t('screens.settings.touch.on') }], s.touchAutoHide, v => { s.touchAutoHide = v; a.saveSettings(); });
    // Mehrfach-Schalter: jeder Chip an/aus
    const fxEl = $('c-fx'); fxEl.innerHTML = '';
    const fx = s.fx;
    for (const k of ['gimmicks', 'clouds', 'sun', 'sea', 'shadows', 'particles', 'fps'] as (keyof FxFlags)[]) {
      const label = t(`screens.settings.fx.${k}` as TextKey);
      const b = document.createElement('button'); b.className = 'chip' + (fx[k] ? ' on' : ''); b.textContent = (fx[k] ? '✓ ' : '') + label;
      b.addEventListener('click', () => { fx[k] = !fx[k]; a.saveSettings(); renderSettings(); }); fxEl.appendChild(b);
    }
  }
  /** The About tab is the credits; the hidden counter for the credits screen counts once per profile. */
  function setTab(next: SettingsTab, notify = true): void {
    const changed = tab !== next;
    tab = next;
    el.querySelectorAll<HTMLElement>('#set-tabs .chip').forEach(b => b.classList.toggle('on', b.dataset.tab === next));
    $('set-general').hidden = next !== 'general';
    $('set-about').hidden = next !== 'about';
    const profile = s.profile;
    if (next === 'about' && profile && !((s.stats[profile.id] || {}).secret || {}).credits) a.secret('credits');
    if (changed && notify) handle.onTabChange?.(next);
  }
  function show(from: SettingsReturnTarget): void {
    settingsFrom = from;
    setTab('general', false);   // a fresh entry opens General; the route sets About afterwards
    focusOrigin = document.activeElement as HTMLElement | null;
    ctx.router.show('m-settings'); renderSettings();
    el.querySelector<HTMLElement>('button:not([disabled])')?.focus();
  }
  function settingsBack(): void {
    const target = settingsFrom, origin = focusOrigin;
    if (!target) return;
    a.returnFromSettings(target);
    if (target.kind === 'pause' && !$('m-pause').hidden) $('p-resume').focus();
    else if (origin?.isConnected && origin !== document.body && origin.getClientRects().length) origin.focus();
    else document.getElementById('settings-button')?.focus();
  }
  applyI18n(el);
  $('m-settings-back').addEventListener('click', settingsBack);
  el.querySelectorAll<HTMLElement>('#set-tabs .chip').forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab as SettingsTab)));
  const handle: SettingsHandle = { el, def: SETTINGS_DEF, render: renderSettings, show, setTab: next => setTab(next), tab: () => tab,
    target: () => settingsFrom,
    retarget: from => { settingsFrom = from; },
    clear: () => { settingsFrom = null; focusOrigin = null; },
  };
  return handle;
}
