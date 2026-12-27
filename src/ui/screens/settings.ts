import { SETTINGS_DEF } from './defs';
import { zoomPercent, type ZoomBarHandle } from './zoom-bar';
import type { FullscreenUi } from '../contracts/fullscreen';
import type { PerfEntryUi } from '../contracts/perf';
import { effectiveInputs, type InputDevice } from '../../profile/input-selection';
import type { Device } from '../../config/types';
import { deviceSelectionChips, inputSelectionChips } from '../components/input-selection';
import { deviceOptions } from '../components/device-options';
import { canAssignInput } from '../../profile/player-slots';
import { padClaimRow } from '../components/pad-claim';
import { mountTiltSensitivity } from '../components/tilt-sensitivity';
import { mountRangeNumber } from '../components/range-number';
import type { AdminUi } from '../contracts/admin';
import type { DevicePorts, ProfileActions, SessionQuery, SessionView, UiActions, UiContext } from '../context';
import type { SettingsReturnTarget } from '../settings-return';
import type { ScreenRouter } from '../router';
import { gameSounds } from '../../audio/game-sounds';
import type { PointSoundStyle, TouchJump } from '../../config/types';
import { audio, setAmbienceVolume, setMusicVolume, setMuted, setUiVolume, setVolume } from '../../audio/context';
import { crowdSample } from '../../audio/crowd';
import { uiSound } from '../../audio/ui-sounds';
import { MAX_VOLUME } from '../../config/constants';
import { $ } from '../dom';
import { mountHelpTip } from '../components/help-tip';
import { chips, keepControlFocus } from '../components/chips';
import { dropdown, type DropdownOption } from '../components/dropdown';
import { renderReactionHint } from '../components/reaction-hint';
import { visibleFeatures } from '../../profile/features';
import { toggleSwitch } from '../components/toggle-switch';
import { closeButton, closeLabel } from '../components/close-button';
import { tabRow } from '../components/tab-row';
import type { SettingsBindingsHandle } from './settings-bindings';
import { insertCard, setCardTitle, type LazyPart, type ScreenHandle } from './types';
import { applyI18n } from '../i18n-dom';
import { LANGS, getLang, isLang, langLabel, t, type TextKey } from '../../i18n';
import { FX_FLAG_ORDER, fxFlagKey } from '../text-keys';
import { legalLinksHost, renderLegalLinks } from '../legal/links';

const inputsOnly = (ds: readonly Device[]): InputDevice[] => ds.filter((d): d is InputDevice => d !== 'auto');

const TABS = ['general', 'input', 'display', 'sound'] as const;
type SettingsTab = typeof TABS[number];
const TAB_LABEL: Record<SettingsTab, TextKey> = {
  general: 'screens.settings.general', input: 'screens.settings.device', display: 'screens.settings.display', sound: 'screens.settings.sound',
};

const HTML = `<div id="m-settings" class="cv" hidden>
      <div id="settings-tabs"></div>
      <div class="sect" id="s-general" role="tabpanel" aria-labelledby="settings-tab-general">
        <div class="row"><span class="rl" id="l-lang" data-i18n="screens.settings.language"></span><span class="ddhost" id="c-lang"></span></div>
        <div class="row tipped"><span class="rl" id="l-purist" data-i18n="screens.settings.purist"></span><span id="h-purist"></span><span class="swhost" id="c-purist"></span></div>
        <div class="label" data-i18n="screens.settings.about"></div>
        <div class="row"><span class="rl" data-i18n="screens.settings.version"></span><span id="settings-version"></span></div>
        <div class="row" id="r-credits"><button id="settings-credits" type="button" class="btn" data-i18n="menu.main.credits"></button></div>
        <div class="row" id="r-legal">${legalLinksHost('settings-legal')}</div>
        <div class="row" id="r-admin" hidden><button id="settings-admin" type="button" class="btn" data-i18n="admin.title"></button></div>
      </div>
      <div class="sect" id="s-input" role="tabpanel" aria-labelledby="settings-tab-input" hidden>
        <div class="row" id="r-settings-device"><span class="rl" data-i18n="screens.settings.device"></span><span class="chips" id="c-devs"></span></div>
        <div id="settings-player-inputs" hidden>
          <div class="row"><span class="rl" id="l-settings-dev1"></span><span class="chips" id="c-settings-dev1" role="group" aria-labelledby="l-settings-dev1"></span></div>
          <div class="row react-hint" id="r-react-hint1" hidden><span class="rl" data-i18n="screens.settings.reactions"></span><span class="hint" id="c-react-hint1"></span></div>
          <div class="row"><span class="rl" id="l-settings-dev2"></span><span class="chips" id="c-settings-dev2" role="group" aria-labelledby="l-settings-dev2"></span></div>
          <div class="row react-hint" id="r-react-hint2" hidden><span class="rl" data-i18n="screens.settings.reactions"></span><span class="hint" id="c-react-hint2"></span></div>
        </div>
        <div class="row react-hint" id="r-react-hint" hidden><span class="rl" data-i18n="screens.settings.reactions"></span><span class="hint" id="c-react-hint"></span></div>
        <div class="row" id="r-tj"><span class="rl" data-i18n="screens.settings.touchJump"></span><span class="chips" id="c-tj"></span></div>
        <div id="settings-tilt"></div>
        <div id="settings-tilt-calibration" hidden>
          <div class="row"><button id="settings-tilt-calibrate" type="button" class="btn" aria-describedby="settings-tilt-help" data-i18n="screens.settings.tiltRecalibrate"></button></div>
          <div id="settings-tilt-help" data-i18n="screens.settings.tiltCalibrationHelp"></div>
          <div id="settings-tilt-permission" hidden data-i18n="screens.settings.tiltPermission"></div>
          <div id="settings-tilt-status" role="status"></div>
        </div>
        <div class="row" id="r-vib"><span class="rl" id="l-vib" data-i18n="screens.settings.haptics"></span><span class="swhost" id="c-vib"></span></div>
        <div class="row" id="r-tf"><span class="rl" id="l-tf" data-i18n="screens.settings.touchFixed"></span><span class="swhost" id="c-tf"></span></div>
        <div class="row" id="r-ta"><span class="rl" id="l-ta" data-i18n="screens.settings.touchAutoHide"></span><span class="swhost" id="c-ta"></span></div>
        <div class="row" id="r-pad-claim" hidden></div>
        <div class="row" id="r-bindings"><button id="settings-bindings-toggle" type="button" class="btn" aria-expanded="false" aria-controls="settings-bindings" data-i18n="screens.settings.bindings.toggle"></button></div>
        <div class="bind-panel" id="settings-bindings-warn" hidden></div>
        <div id="settings-bindings" hidden></div>
      </div>
      <div class="sect" id="s-display" role="tabpanel" aria-labelledby="settings-tab-display" hidden>
        <div class="row" id="r-fullscreen" hidden><span class="rl" id="l-fullscreen" data-i18n="screens.settings.fullscreen"></span><span class="swhost" id="c-fullscreen"></span></div>
        <p id="fullscreen-home-hint" class="hint" data-i18n="screens.fullscreen.homeHint" hidden></p>
        <div id="fullscreen-status" class="hint" role="status" hidden></div>
        <div class="row"><span class="rl" id="l-graphics" data-i18n="screens.settings.graphics"></span><span class="chips" id="c-fx" role="group" aria-labelledby="l-graphics"></span></div>
        <div class="row"><span class="rl" id="l-gimmicks" data-i18n="screens.settings.fx.gimmicks"></span><span class="swhost" id="c-gimmicks"></span></div>
        <div class="row"><span class="rl" id="l-fps" data-i18n="screens.settings.fx.fps"></span><span class="swhost" id="c-fps"></span></div>
        <div id="settings-perf" hidden></div>
        <div class="row"><span class="rl" id="l-shake" data-i18n="screens.settings.fx.screenShake"></span><span class="swhost" id="c-shake"></span></div>
        <div class="row" id="r-zoom"><span class="rl" id="l-zoom" data-i18n="screens.settings.zoom"></span><output id="settings-zoom-value" for="settings-zoom"></output><button id="settings-zoom" type="button" class="btn" data-i18n="screens.settings.zoomSet" aria-haspopup="dialog" aria-describedby="settings-zoom-note"></button></div>
        <p id="settings-zoom-note" class="hint" data-i18n="screens.settings.zoomNone" hidden></p>
      </div>
      <div class="sect" id="s-sound" role="tabpanel" aria-labelledby="settings-tab-sound" hidden>
        <div class="row"><span class="rl" id="l-sound" data-i18n="screens.settings.sound"></span><span class="swhost" id="c-sound"></span></div>
        <div class="row volume-row" id="settings-volume-row"></div>
        <div class="row" id="settings-ambience-volume-row"></div>
        <div class="row" id="settings-music-volume-row"></div>
        <div class="row" id="settings-ui-volume-row"></div>
        <div class="row"><span class="rl" id="l-point-sound" data-i18n="screens.settings.pointSound"></span><span class="ddhost" id="c-point-sound"></span></div>
      </div>
      ${closeButton('m-settings-back', 'screens.common.close')}
    </div>`;

export { SETTINGS_DEF } from './defs';

export interface SettingsHandle extends ScreenHandle {
  show(from: SettingsReturnTarget): void;
  target(): SettingsReturnTarget | null;
  retarget(from: SettingsReturnTarget): void;
  clear(): void;
}

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface SettingsPorts extends DevicePorts, Pick<UiContext, 'bindingPad' | 'padClaim' | 'viewZoom'> {
  router: Pick<ScreenRouter, 'show'>;
  actions: Pick<UiActions, 'recalibrateTilt' | 'requestTilt' | 'openCredits' | 'returnFromSettings' | 'saveBindings' | 'saveSettings' | 'secret' | 'setLanguage' | 'setPurist'>;
  profileActions: Pick<ProfileActions, 'setInputs'>;
  query: Pick<SessionQuery, 'features' | 'inputSelection' | 'matchOverview' | 'profileAt' | 'tiltDenied' | 'tiltReady' | 'twoHumans'>;
  session: SessionView;
  /** The admin entry lives here since the Lobby home (#1126); absent or not allowed hides it. */
  cloud?: { admin: AdminUi } | null;
  fullscreen?: FullscreenUi;
  perf?: PerfEntryUi;
  /** Optional safe language-selection port for catalogues that preview future choices. */
  languageChoices?: { options: readonly DropdownOption<string>[]; value(): string; select(code: string): Promise<boolean> };
}

/** The Input tab's bindings panel, fetched when that tab first shows (#2089). */
export type SettingsBindingsModule = Pick<typeof import('./settings-bindings'), 'mountSettingsBindings'>;

/**
 * `zoomBar` opens the zoom bar over the court (#1559); without it the zoom entry stays disabled.
 * `bindings` supplies the Input tab's key and pad bindings panel on that tab's first show; without it the panel stays empty.
 */
export function mountSettings(root: HTMLElement, ctx: SettingsPorts, zoomBar?: Pick<ZoomBarHandle, 'open'>, bindings?: LazyPart<SettingsBindingsModule>): SettingsHandle {
  const el = insertCard(root, SETTINGS_DEF.id, HTML);
  const s = ctx.session, a = ctx.actions;
  let settingsFrom: SettingsReturnTarget | null = null;
  let focusOrigin: HTMLElement | null = null;
  let fullscreenFailed = false;
  let fullscreenPending = false;
  let tab: SettingsTab = 'general';
  /** The bindings panel (#2589): closed whenever Settings opens or is left; the button opens it in place. */
  let bindingsOpen = false;
  /**
   * Pad side claim (#2571) on the Input tab: the saved model name per side and the control that claims again. Hidden over
   * a match, where a pad keeps its side to the end. `claiming` turns false when the claim ends, also silently once the tab is gone.
   */
  let claiming = false, stopClaim: () => void = () => {};
  function endClaim(): void { claiming = false; stopClaim(); }
  function startClaim(): void {
    endClaim();
    editor?.cancel();   // one pad capture slot: a binding capture that waits ends here, with its cancel
    claiming = true;
    stopClaim = ctx.padClaim.claim(0, ([left, right]) => {
      claiming = false;
      if (left && right && left !== right) { s.padClaims = [left, right]; a.saveSettings(); }
      renderSettingsKeepingPlace();
    }, () => { claiming = false; renderSettingsKeepingPlace(); }, () => { if (claiming && (el.hidden || tab !== 'input')) claiming = false; return claiming; });
    renderSettingsKeepingPlace();
  }
  function renderPadClaim(): void {
    const pads = ctx.hasGamepadApi ? ctx.deviceEnv().gamepads : 0, saved = s.padClaims;
    const shown = ctx.hasGamepadApi && settingsFrom?.kind !== 'pause' && (pads > 0 || !!saved);
    $('r-pad-claim').hidden = !shown;
    if (!shown || pads < 2) endClaim();
    if (!shown) return;
    padClaimRow($('r-pad-claim'), { phase: claiming ? 'capture' : pads >= 2 ? 'idle' : 'disabled', sides: saved ?? [null, null] }, startClaim);
  }
  const sensitivity = mountTiltSensitivity($('settings-tilt'), ctx);
  const calibrate = $<HTMLButtonElement>('settings-tilt-calibrate');
  calibrate.addEventListener('click', () => {
    if (!ctx.hasTilt || !ctx.query.tiltReady) return;
    a.recalibrateTilt();
    $('settings-tilt-status').textContent = t('screens.settings.tiltCalibrated');
  });
  const volume = mountRangeNumber($('settings-volume-row'), { sliderId: 'settings-volume', labelId: 'l-volume', min: 0, max: MAX_VOLUME,
    fallback: MAX_VOLUME,
    onInput(value) { setVolume(value); a.saveSettings(); },
    onChange() { gameSounds.pointSound(s.pointSound); }, // committing either control previews the new level
  });
  // Same range and feel as the effects volume (#2880, #2315, #2299). The background volume previews a small cheer, the UI volume a tap; music previews itself (it plays in the menus).
  const ambienceVolume = mountRangeNumber($('settings-ambience-volume-row'), { sliderId: 'settings-ambience-volume', labelId: 'l-ambience-volume', min: 0, max: MAX_VOLUME,
    fallback: MAX_VOLUME, onInput(value) { setAmbienceVolume(value); a.saveSettings(); }, onChange() { crowdSample(); } });
  const musicVolume = mountRangeNumber($('settings-music-volume-row'), { sliderId: 'settings-music-volume', labelId: 'l-music-volume', min: 0, max: MAX_VOLUME,
    fallback: MAX_VOLUME, onInput(value) { setMusicVolume(value); a.saveSettings(); } });
  const uiVolume = mountRangeNumber($('settings-ui-volume-row'), { sliderId: 'settings-ui-volume', labelId: 'l-ui-volume', min: 0, max: MAX_VOLUME,
    fallback: MAX_VOLUME, onInput(value) { setUiVolume(value); a.saveSettings(); }, onChange() { uiSound('tap'); } });
  mountHelpTip($('h-purist'), { label: 'screens.settings.puristQuestion', text: 'screens.settings.puristHelp' });
  // Mounted on the Input tab's first draw, not here: it reads the pad state, and the app wires the input layer after the screens.
  let editor: SettingsBindingsHandle | null = null;
  const editBindings = (m: SettingsBindingsModule): SettingsBindingsHandle => editor ??= m.mountSettingsBindings($('settings-bindings'),
    { session: ctx.session, actions: ctx.actions, bindingPad: ctx.bindingPad, onCapture: () => { if (claiming) { endClaim(); renderPadClaim(); } } },
    () => !el.hidden && tab === 'input' && bindingsOpen, () => renderSettingsKeepingPlace());
  /** Opens or closes the bindings panel; closing ends a step in progress (capture, conflict, reset question). */
  function setBindingsOpen(open: boolean): void {
    bindingsOpen = open;
    if (!open) editor?.cancel();
    renderSettingsKeepingPlace();
  }
  /**
   * Draws the button and, once open, the bindings panel. The panel code comes on its first opening (the Input tab and the other panels never wait).
   * A failed save shows below the button while the panel is closed, so "Not saved" never hides behind it.
   */
  function renderBindings(): void {
    const toggle = $('settings-bindings-toggle'), warn = $('settings-bindings-warn');
    toggle.setAttribute('aria-expanded', String(bindingsOpen));
    $('settings-bindings').hidden = !bindingsOpen;
    const unsaved = !bindingsOpen && !!editor?.notSaved();
    warn.hidden = !unsaved;
    warn.replaceChildren();
    if (unsaved) for (const [cls, key] of [['bind-warn', 'screens.settings.bindings.notSaved'], ['bind-hint', 'screens.settings.bindings.notSaved.hint']] as const) {
      const p = document.createElement('p'); p.className = cls; p.textContent = t(key); warn.append(p);
    }
    if (tab !== 'input' || !bindings || !bindingsOpen) return;
    const ready = bindings.ready();
    if (ready) editBindings(ready).render();
    else bindings.use(m => { if (tab === 'input' && bindingsOpen) { editBindings(m); renderSettingsKeepingPlace(); } });
  }
  // Leaving Settings, however it happens (Close, Escape, another screen), ends a capture.
  new MutationObserver(() => { if (el.hidden) editor?.cancel(); }).observe(el, { attributes: true, attributeFilter: ['hidden'] });

  /** #455 AC-3: stepping back to the pause list keeps "Back"; leaving the overlay says "Close". */
  function renderBackLabel(): void {
    const key = settingsFrom?.kind === 'pause' ? 'screens.common.back' : 'screens.common.close';
    const back = closeLabel($('m-settings-back'));
    back.setAttribute('data-i18n', key);
    back.textContent = t(key);
  }
  /** The nearest ancestor of the card (or the card) that scrolls. */
  function scroller(): HTMLElement {
    for (let n: HTMLElement | null = el; n; n = n.parentElement) if (n.scrollHeight > n.clientHeight && getComputedStyle(n).overflowY !== 'visible') return n;
    return el;
  }
  /** Redraws rebuild every control host: keep the scroll offset (also with nothing focused) and focus on the same control. */
  function renderSettingsKeepingPlace(): void {
    const box = scroller(), top = box.scrollTop;
    keepControlFocus(el, renderSettings);
    if (!el.hidden) box.scrollTop = top;
  }
  /** Shows the panel of the active tab and repaints the tab row; the controls keep their state across tab changes. */
  function renderTabs(): void {
    tabRow($('settings-tabs'), TABS.map(id => ({ id, label: t(TAB_LABEL[id]), controls: 's-' + id, elId: 'settings-tab-' + id })), tab, id => { tab = id as SettingsTab; editor?.cancel(); renderTabs(); renderBindings(); });
    for (const id of TABS) $('s-' + id).hidden = id !== tab;
  }
  function renderSettings(): void {
    renderBackLabel();
    renderTabs();
    $('r-fullscreen').hidden = !ctx.fullscreen?.supported;
    $('fullscreen-home-hint').hidden = !ctx.fullscreen || ctx.fullscreen.supported || ctx.fullscreen.standalone;
    $('fullscreen-status').hidden = !fullscreenFailed || !ctx.fullscreen?.supported;
    $('fullscreen-status').textContent = fullscreenFailed ? t('screens.fullscreen.failed') : '';
    if (ctx.fullscreen?.supported) toggleSwitch($('c-fullscreen'), ctx.fullscreen.active, value => {
      fullscreenFailed = false;
      fullscreenPending = true;
      $('c-fullscreen').querySelector<HTMLButtonElement>('button')!.disabled = true;
      const settle = (ok: boolean): void => { fullscreenFailed = !ok; fullscreenPending = false; renderSettingsKeepingPlace(); };
      // The request runs directly in the click handler, while browser user activation is live.
      void ctx.fullscreen!.setActive(value).then(settle, () => settle(false));
    }, { labelledBy: 'l-fullscreen', disabled: fullscreenPending });
    if (!el.hidden) setCardTitle(t('screens.title.settings'));
    // English and native name, never translated (#1233); the selected entry is the effective language
    const languages = ctx.languageChoices ?? {
      options: LANGS.map(value => ({ value, label: langLabel(value) })), value: getLang,
      select: (code: string) => isLang(code) ? a.setLanguage(code) : Promise.resolve(false),
    };
    dropdown($('c-lang'), languages.options, languages.value(), code => { void languages.select(code).then(changed => { if (changed) a.secret('polyglot'); }); }, { labelledBy: 'l-lang' });   // the onboarding choice calls setLanguage too, but never counts
    // During a paused two-human match, edit the active slots rather than the global profile.
    const participants = settingsFrom?.kind === 'pause' && ctx.query.twoHumans();
    $('r-settings-device').hidden = participants;
    $('settings-player-inputs').hidden = !participants;
    const inputs = participants ? s.devs : effectiveInputs(ctx.query.inputSelection(), ctx, ctx.query.tiltDenied);
    const tiltSelected = inputs.includes('tilt');
    const reactions = visibleFeatures(s).reactions;
    renderReactionHint($('r-react-hint'), $('c-react-hint'), participants ? [] : inputsOnly(inputs), reactions, s.bindings);
    sensitivity.render(tiltSelected);
    renderBindings();
    renderPadClaim();
    $('settings-tilt-calibration').hidden = !ctx.hasTilt || !tiltSelected;
    calibrate.disabled = !ctx.query.tiltReady;
    $('settings-tilt-permission').hidden = ctx.query.tiltReady;
    $('settings-tilt-status').textContent = '';
    if (participants) {
      const target = settingsFrom, mode = s.mode, match = s.tour.cur;
      const env = () => ({ ...ctx, gamepads: ctx.deviceEnv().gamepads, localCoop: true });   // participants: two people at this device
      for (const side of [0, 1] as const) {
        const profile = ctx.query.profileAt(side);
        renderReactionHint($('r-react-hint' + (side + 1)), $('c-react-hint' + (side + 1)), inputsOnly([s.devs[side]]), reactions, s.bindings);
        $('l-settings-dev' + (side + 1)).textContent = ctx.query.matchOverview.participants[side].name;
        const options = deviceOptions(ctx, side).map(o => ({ ...o, disabled: o.disabled || !canAssignInput(o.value, s.devs[1 - side], env()) }));
        deviceSelectionChips($('c-settings-dev' + (side + 1)), ctx, options, s.devs[side], v => {
          if (v === 'auto' || !canAssignInput(v, s.devs[1 - side], env())) return;
          s.devs[side] = v;
          if (mode === 'tournament' && match) (side === 0 ? match.a : match.b).device = v;
          a.saveSettings(); renderSettingsKeepingPlace();
        }, () => !el.hidden && settingsFrom === target && s.mode === mode && ctx.query.profileAt(side) === profile
          && (mode !== 'tournament' || s.tour.cur === match));
      }
    } else {
      const profile = s.profile;
      inputSelectionChips($('c-devs'), ctx, ctx.query.inputSelection(), v => { ctx.profileActions.setInputs(v); renderSettingsKeepingPlace(); }, () => s.profile === profile && !el.hidden);
    }
    $('settings-version').textContent = document.getElementById('version')?.textContent ?? '';
    $('r-admin').hidden = !ctx.cloud?.admin.view.allowed;
    renderLegalLinks($('settings-legal'));   // also over a match: the pages open in a new tab (#1378)
    $('r-credits').hidden = settingsFrom?.kind !== 'screen';   // over a match or tournament, leaving for the credits would abandon it
    toggleSwitch($('c-purist'), s.purist, v => { a.setPurist(v); renderSettingsKeepingPlace(); }, { labelledBy: 'l-purist' });   // the Gimmicks switch follows Purist
    toggleSwitch($('c-sound'), !audio.muted, v => { setMuted(!v); a.saveSettings(); renderSettingsKeepingPlace(); }, { labelledBy: 'l-sound' });   // on = not muted; mutes music and UI sounds too
    volume.render(audio.volume, t('screens.settings.volume'));
    ambienceVolume.render(audio.ambienceVolume, t('screens.settings.ambienceVolume'));
    musicVolume.render(audio.musicVolume, t('screens.settings.musicVolume'));
    uiVolume.render(audio.uiVolume, t('screens.settings.uiVolume'));
    dropdown<PointSoundStyle>($('c-point-sound'), [
      { value: 'whistle', label: t('screens.settings.pointSound.whistle') },
      { value: 'bell', label: t('screens.settings.pointSound.bell') },
      { value: 'bubup', label: t('screens.settings.pointSound.bubup') },
    ], s.pointSound, v => { s.pointSound = v; a.saveSettings(); gameSounds.pointSound(v); renderSettingsKeepingPlace(); }, { labelledBy: 'l-point-sound' });   // tapping plays the preview once
    $('r-vib').style.display = (navigator as Partial<Navigator>).vibrate ? '' : 'none';   // only where the browser can vibrate
    toggleSwitch($('c-vib'), s.vibration, v => { s.vibration = v; a.saveSettings(); renderSettingsKeepingPlace(); }, { labelledBy: 'l-vib' });
    $('r-tj').style.display = ctx.hasCoarse && inputs.includes('touch') ? '' : 'none';   // only on devices with touch and only when touch is chosen
    chips<TouchJump>($('c-tj'), [{ value: 'button', label: t('screens.settings.jump.button') }, { value: 'stick', label: t('screens.settings.jump.stick') }], s.touchJump, v => { s.touchJump = v; a.saveSettings(); renderSettingsKeepingPlace(); });
    for (const row of ['r-tf', 'r-ta']) $(row).style.display = ctx.hasCoarse ? '' : 'none';   // like r-tj: only on devices with touch
    toggleSwitch($('c-tf'), s.touchFixed, v => { s.touchFixed = v; a.saveSettings(); renderSettingsKeepingPlace(); }, { labelledBy: 'l-tf' });
    toggleSwitch($('c-ta'), s.touchAutoHide, v => { s.touchAutoHide = v; a.saveSettings(); renderSettingsKeepingPlace(); }, { labelledBy: 'l-ta' });
    // Multi-switch: each chip on/off
    const fxEl = $('c-fx'); fxEl.innerHTML = '';
    const fx = s.fx;
    for (const k of FX_FLAG_ORDER) {
      if (k === 'gimmicks' || k === 'fps' || k === 'screenShake') continue;
      const label = t(fxFlagKey(k));
      const on = fx[k];
      const b = document.createElement('button'); b.className = 'chip' + (on ? ' on' : ''); b.textContent = (on ? '✓ ' : '') + label;
      b.addEventListener('click', () => { fx[k] = !fx[k]; a.saveSettings(); renderSettingsKeepingPlace(); }); fxEl.appendChild(b);
    }
    // Purist masks the stored choice; unlocking restores it without rewriting settings.
    const gimmicksLocked = !ctx.query.features.gimmicks;
    toggleSwitch($('c-gimmicks'), fx.gimmicks && !gimmicksLocked, value => {
      fx.gimmicks = value; a.saveSettings(); renderSettingsKeepingPlace();
    }, { labelledBy: 'l-gimmicks', disabled: gimmicksLocked });
    toggleSwitch($('c-fps'), fx.fps, value => {
      fx.fps = value; a.saveSettings(); renderSettingsKeepingPlace();
    }, { labelledBy: 'l-fps' });
    ctx.perf?.entry($('settings-perf'));
    toggleSwitch($('c-shake'), fx.screenShake, value => {
      fx.screenShake = value; a.saveSettings(); renderSettingsKeepingPlace();
    }, { labelledBy: 'l-shake' });
    renderZoom();
  }
  /** Zoom row (#1559): the shown court size in percent; no range in this window disables the entry with a note. */
  function renderZoom(): void {
    const zoom = ctx.viewZoom, floor = zoom ? zoom.floor() : 1;
    const label = zoomPercent(Math.max(floor, zoom?.stored() ?? 1)), out = $('settings-zoom-value');
    if (out.textContent !== label) out.textContent = label;
    $<HTMLButtonElement>('settings-zoom').disabled = !zoomBar || floor >= 1;
    $('settings-zoom-note').hidden = floor < 1;
  }
  function show(from: SettingsReturnTarget): void {
    settingsFrom = from;
    bindingsOpen = false; editor?.cancel();   // every opening starts with the panel closed, over a match too
    tab = from.kind === 'pause' && ctx.query.twoHumans() ? 'input' : 'general';   // a paused two-human match opens on the per-player devices
    focusOrigin = document.activeElement as HTMLElement | null;
    ctx.router.show('m-settings'); renderSettingsKeepingPlace();
    $('settings-tab-' + tab).focus();   // the selected tab, which is Input for a paused two-human match
  }
  function settingsBack(): void {
    const target = settingsFrom, origin = focusOrigin;
    if (!target) return;
    a.returnFromSettings(target);
    if (target.kind === 'pause' && !$('m-pause').hidden) $('p-resume').focus();
    else if (origin?.isConnected && origin !== document.body && origin.getClientRects().length) origin.focus();
    else document.getElementById('settings-button')?.focus();
  }
  ctx.fullscreen?.subscribe(() => { if (!el.hidden) renderSettingsKeepingPlace(); });
  applyI18n(el);
  $('m-settings-back').addEventListener('click', settingsBack);
  $('settings-bindings-toggle').addEventListener('click', () => setBindingsOpen(!bindingsOpen));
  $('settings-credits').addEventListener('click', () => a.openCredits());
  // The settings card closes so the court is visible; Save or Cancel brings it back on the same tab.
  $('settings-zoom').addEventListener('click', () => zoomBar?.open(() => ctx.router.show('m-zoom'), () => {
    ctx.router.show('m-settings'); renderSettingsKeepingPlace(); $('settings-zoom').focus();
  }));
  $('settings-admin').addEventListener('click', () => { if (ctx.cloud?.admin.view.allowed) ctx.cloud?.admin.open(); });
  return { el, def: SETTINGS_DEF, render: renderSettingsKeepingPlace, show,
    target: () => settingsFrom,
    retarget: from => { settingsFrom = from; renderBackLabel(); },
    clear: () => { settingsFrom = null; focusOrigin = null; bindingsOpen = false; editor?.cancel(); renderBackLabel(); },
  };
}
